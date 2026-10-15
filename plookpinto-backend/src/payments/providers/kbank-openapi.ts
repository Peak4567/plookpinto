import type { CollectProvider } from '../types.js';
import { mapInquiry, parseWebhookFields } from '../status-map.js';
import type { HttpOptions } from '../util.js';
import {
  asRecord, env, getKbankAgent, httpRequest, isoBangkok, money2, requireEnv, str,
} from '../util.js';

const ID = 'kbank-openapi';
const REQUIRED = ['KBANK_CONSUMER_ID', 'KBANK_CONSUMER_SECRET', 'KBANK_PARTNER_ID', 'KBANK_PARTNER_SECRET', 'KBANK_MERCHANT_ID'];

const baseUrl = (): string => env('KBANK_BASE_URL', 'https://openapi-sandbox.kasikornbank.com').replace(/\/+$/, '');
const isSandbox = (): boolean => env('KBANK_SANDBOX') === 'true';

let token: { value: string; expiresAt: number } | null = null;

// UNCONFIRMED: token path. Research: /v2/oauth/token (portal) or /oauth/token (older sandbox blog).
const getToken = async (): Promise<string> => {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const e = requireEnv(ID, REQUIRED);
  const basic = Buffer.from(`${e['KBANK_CONSUMER_ID']}:${e['KBANK_CONSUMER_SECRET']}`).toString('base64');
  const headers: Record<string, string> = {
    authorization: `Basic ${basic}`,
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (isSandbox()) headers['x-test-mode'] = 'true';
  const res = await httpRequest(`${baseUrl()}${env('KBANK_TOKEN_PATH', '/v2/oauth/token')}`, {
    method: 'POST',
    headers,
    body: 'grant_type=client_credentials',
    agent: getKbankAgent(ID),
  });
  const j = asRecord(res.json);
  const access = str(j['access_token']);
  if (res.status !== 200 || !access) throw new Error(`KBank token request failed (HTTP ${res.status})`);
  const ttl = Number(j['expires_in']) || 1800;
  token = { value: access, expiresAt: Date.now() + ttl * 1000 };
  return access;
};

const authedJson = async (method: string, path: string, body?: unknown) => {
  const t = await getToken();
  const headers: Record<string, string> = {
    authorization: `Bearer ${t}`,
    'content-type': 'application/json',
  };
  if (isSandbox()) headers['x-test-mode'] = 'true';
  const opts: HttpOptions = { method, headers, agent: getKbankAgent(ID) };
  if (body !== undefined) opts.body = JSON.stringify(body);
  return httpRequest(`${baseUrl()}${path}`, opts);
};

/** partnerTxnUid must be <= 15 chars: 'PP' + 7-digit payment id + 6-char time suffix. */
const makeTxnUid = (paymentId: number): string => {
  const suffix = Math.floor(Date.now() / 1000).toString(36).slice(-6).toUpperCase().padStart(6, '0');
  return `PP${String(paymentId).padStart(7, '0')}${suffix}`.slice(0, 15);
};

export const kbankOpenApi: CollectProvider = {
  id: ID,

  async createPayment({ paymentId, amount, reference }) {
    const e = requireEnv(ID, REQUIRED);
    const partnerTxnUid = makeTxnUid(paymentId);
    const body = {
      qrType: '3',
      txnCurrencyCode: 'THB',
      partnerTxnUid,
      partnerId: e['KBANK_PARTNER_ID'],
      partnerSecret: e['KBANK_PARTNER_SECRET'],
      requestDt: isoBangkok(new Date()),
      merchantId: e['KBANK_MERCHANT_ID'],
      terminalId: env('KBANK_TERMINAL_ID'),
      txnAmount: money2(amount),
      reference1: String(paymentId),
      reference2: reference.slice(0, 20),
      reference3: 'PLOOKPINTO',
      reference4: 'PAY',
      metadata: `payment ${paymentId}`,
    };
    const res = await authedJson('POST', '/v1/qrpayment/request', body);
    const j = asRecord(res.json);
    const qrCode = str(j['qrCode']);
    if (res.status !== 200 || !qrCode) {
      const code = str(j['statusCode']) || str(j['errorCode']);
      throw new Error(`KBank QR request failed (HTTP ${res.status}${code ? `, code ${code}` : ''})`);
    }
    return { providerRef: partnerTxnUid, qrPayload: qrCode, raw: res.json };
  },

  async getPaymentStatus(providerRef) {
    // UNCONFIRMED: inquiry path/method/body. Set KBANK_QR_INQUIRY_PATH (may contain {partnerTxnUid}).
    const rawPath = env('KBANK_QR_INQUIRY_PATH');
    if (!rawPath) throw new Error(`provider not configured: ${ID} (missing env: KBANK_QR_INQUIRY_PATH)`);
    const e = requireEnv(ID, REQUIRED);
    const path = rawPath.replace('{partnerTxnUid}', encodeURIComponent(providerRef));
    const method = env('KBANK_QR_INQUIRY_METHOD', 'POST').toUpperCase();
    const body = method === 'GET' ? undefined : {
      partnerTxnUid: providerRef,
      partnerId: e['KBANK_PARTNER_ID'],
      partnerSecret: e['KBANK_PARTNER_SECRET'],
      requestDt: isoBangkok(new Date()),
      merchantId: e['KBANK_MERCHANT_ID'],
      terminalId: env('KBANK_TERMINAL_ID'),
    };
    const res = await authedJson(method, path, body);
    if (res.status >= 500) throw new Error(`KBank inquiry failed (HTTP ${res.status})`);
    const mapped = mapInquiry('KBANK', res.json, {
      statusPath: 'txnStatus',
      paidValues: 'PAID,SUCCESS,00',
      failedValues: 'FAILED,FAIL,CANCELLED',
      expiredValues: 'EXPIRED',
      amountPath: 'txnAmount',
    });
    return { ...mapped, raw: res.json };
  },

  // UNCONFIRMED: webhook payload field names; configure KBANK_WEBHOOK_REF_PATH / KBANK_WEBHOOK_PAYMENT_ID_PATH.
  parseWebhook(_headers, body) {
    return parseWebhookFields('KBANK', body, { refPath: 'partnerTxnUid', paymentIdPath: 'reference1' });
  },
};
