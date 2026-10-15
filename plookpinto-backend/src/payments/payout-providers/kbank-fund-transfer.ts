import type { PayoutProvider, TransferStatus } from '../types.js';
import type { HttpOptions } from '../util.js';
import {
  asRecord, env, getKbankAgent, getPath, httpRequest, money2, requireEnv, safeError, str,
} from '../util.js';

const ID = 'kbank-fund-transfer';

/*
 * KBank "Corporate Fund Transfer" API — EVERYTHING below is UNCONFIRMED (portal docs are login-gated).
 * Nothing is hard-coded except sensible placeholders; set these env vars from the KBank portal docs:
 *   KBANK_FT_BASE_URL            (default: KBANK_BASE_URL or sandbox)
 *   KBANK_FT_CONSUMER_ID/SECRET  (default: KBANK_CONSUMER_ID/SECRET)
 *   KBANK_FT_TOKEN_PATH          (default: /v2/oauth/token)
 *   KBANK_FT_TRANSFER_PATH       REQUIRED  e.g. "/v1/fundtransfer/..."
 *   KBANK_FT_TRANSFER_BODY       REQUIRED  JSON template; placeholders:
 *        {refId} {payoutId} {bankCode} {bankCodeNum} {accountNo} {accountName} {amount} {reference}
 *   KBANK_FT_REF_PATH            response path of the bank transaction id (default: transactionId)
 *   KBANK_FT_STATUS_PATH         response path of status (default: status)
 *   KBANK_FT_SUCCESS_VALUES / KBANK_FT_PROCESSING_VALUES / KBANK_FT_FAILED_VALUES (comma lists)
 *   KBANK_FT_STATUS_URL_PATH     optional status inquiry path with {ref}; KBANK_FT_STATUS_METHOD (default GET)
 *   KBANK_FT_BANK_CODE_MAP       optional JSON overriding our code -> bank numeric code
 * mTLS cert/key are the same KBANK_CERT_PATH / KBANK_KEY_PATH as the QR Open API.
 */

const DEFAULT_BANK_NUM: Record<string, string> = {
  KBANK: '004', SCB: '014', BAY: '025', BBL: '002', KTB: '006', TTB: '011',
  GSB: '030', BAAC: '034', KKP: '069', UOB: '024', CIMB: '022', LHB: '073',
};

const bankNum = (code: string): string => {
  const custom = env('KBANK_FT_BANK_CODE_MAP');
  if (custom) {
    try {
      const m = asRecord(JSON.parse(custom));
      const v = str(m[code]);
      if (v) return v;
    } catch {
      /* ignore invalid map, fall back to defaults */
    }
  }
  return DEFAULT_BANK_NUM[code] ?? code;
};

const list = (v: string): string[] => v.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);

const mapStatus = (json: unknown): { status: TransferStatus; error?: string } => {
  const raw = str(getPath(json, env('KBANK_FT_STATUS_PATH', 'status'))).toUpperCase();
  if (list(env('KBANK_FT_SUCCESS_VALUES', 'SUCCESS,SUCCEEDED,COMPLETED')).includes(raw)) return { status: 'succeeded' };
  if (list(env('KBANK_FT_FAILED_VALUES', 'FAILED,REJECTED,ERROR')).includes(raw)) {
    return { status: 'failed', error: `bank status ${raw}` };
  }
  // Unknown/accepted/pending values are treated as still processing (never as success).
  return { status: 'processing' };
};

const jsonEscape = (v: string): string => JSON.stringify(v).slice(1, -1);

let token: { value: string; expiresAt: number } | null = null;

const baseUrl = (): string =>
  env('KBANK_FT_BASE_URL', env('KBANK_BASE_URL', 'https://openapi-sandbox.kasikornbank.com')).replace(/\/+$/, '');

const getToken = async (): Promise<string> => {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const id = env('KBANK_FT_CONSUMER_ID', env('KBANK_CONSUMER_ID'));
  const secret = env('KBANK_FT_CONSUMER_SECRET', env('KBANK_CONSUMER_SECRET'));
  if (!id || !secret) {
    requireEnv(ID, ['KBANK_FT_CONSUMER_ID', 'KBANK_FT_CONSUMER_SECRET']);
  }
  const headers: Record<string, string> = {
    authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (env('KBANK_SANDBOX') === 'true') headers['x-test-mode'] = 'true';
  const res = await httpRequest(`${baseUrl()}${env('KBANK_FT_TOKEN_PATH', '/v2/oauth/token')}`, {
    method: 'POST',
    headers,
    body: 'grant_type=client_credentials',
    agent: getKbankAgent(ID),
  });
  const access = str(getPath(res.json, 'access_token'));
  if (res.status !== 200 || !access) throw new Error(`KBank FT token request failed (HTTP ${res.status})`);
  token = { value: access, expiresAt: Date.now() + (Number(getPath(res.json, 'expires_in')) || 1800) * 1000 };
  return access;
};

const call = async (method: string, path: string, body?: string) => {
  const t = await getToken();
  const headers: Record<string, string> = { authorization: `Bearer ${t}`, 'content-type': 'application/json' };
  if (env('KBANK_SANDBOX') === 'true') headers['x-test-mode'] = 'true';
  const opts: HttpOptions = { method, headers, agent: getKbankAgent(ID) };
  if (body !== undefined) opts.body = body;
  return httpRequest(`${baseUrl()}${path}`, opts);
};

export const kbankFundTransfer: PayoutProvider = {
  id: ID,

  async transfer({ payoutId, bankCode, accountNo, accountName, amount, reference }) {
    const e = requireEnv(ID, ['KBANK_FT_TRANSFER_PATH', 'KBANK_FT_TRANSFER_BODY']);
    const refId = `PO${String(payoutId).padStart(10, '0')}`;
    const vars: Record<string, string> = {
      refId, payoutId: String(payoutId), bankCode, bankCodeNum: bankNum(bankCode),
      accountNo, accountName, amount: money2(amount), reference,
    };
    const body = (e['KBANK_FT_TRANSFER_BODY'] as string).replace(/\{(\w+)\}/g, (_m, k: string) => jsonEscape(vars[k] ?? ''));
    try {
      const res = await call('POST', e['KBANK_FT_TRANSFER_PATH'] as string, body);
      const providerRef = str(getPath(res.json, env('KBANK_FT_REF_PATH', 'transactionId'))) || refId;
      if (res.status >= 500) {
        // Ambiguous: the bank may have accepted it. Keep as processing; never blind re-send.
        return { providerRef, status: 'processing', raw: { http: res.status } };
      }
      if (res.status >= 400) {
        return { providerRef, status: 'failed', error: `HTTP ${res.status}`, raw: res.json };
      }
      const m = mapStatus(res.json);
      return { providerRef, status: m.status, ...(m.error ? { error: m.error } : {}), raw: res.json };
    } catch (err) {
      // Network error/timeout: outcome unknown -> processing (status polling or admin decides).
      return { providerRef: refId, status: 'processing', error: safeError(err), raw: { error: safeError(err) } };
    }
  },

  async getTransferStatus(providerRef) {
    const p = env('KBANK_FT_STATUS_URL_PATH');
    if (!p) throw new Error(`provider not configured: ${ID} (missing env: KBANK_FT_STATUS_URL_PATH)`);
    const res = await call(env('KBANK_FT_STATUS_METHOD', 'GET').toUpperCase(), p.replace('{ref}', encodeURIComponent(providerRef)));
    if (res.status >= 500) throw new Error(`KBank FT status failed (HTTP ${res.status})`);
    return mapStatus(res.json);
  },
};
