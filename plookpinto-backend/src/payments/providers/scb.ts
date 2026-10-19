import { randomUUID } from 'node:crypto';
import type { CollectProvider } from '../types.js';
import { parseWebhookFields } from '../status-map.js';
import type { HttpOptions } from '../util.js';
import {
  asRecord, env, getPath, httpRequest, money2, num, requireEnv, str,
} from '../util.js';

const ID = 'scb';
const REQUIRED = ['SCB_API_KEY', 'SCB_API_SECRET', 'SCB_BILLER_ID'];

// UNCONFIRMED: SCB docs show inconsistent sandbox hosts across pages; production base unknown.
const baseUrl = (): string =>
  env('SCB_BASE_URL', 'https://api-sandbox.partners.scb/partners/sandbox').replace(/\/+$/, '');

let token: { value: string; expiresAt: number } | null = null;

const getToken = async (): Promise<string> => {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const e = requireEnv(ID, REQUIRED);
  const res = await httpRequest(`${baseUrl()}${env('SCB_TOKEN_PATH', '/v1/oauth/token')}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      resourceOwnerId: e['SCB_API_KEY'] as string,
      requestUId: randomUUID(),
      'accept-language': 'EN',
    },
    body: JSON.stringify({ applicationKey: e['SCB_API_KEY'], applicationSecret: e['SCB_API_SECRET'] }),
  });
  const access = str(getPath(res.json, 'data.accessToken'));
  if (res.status !== 200 || !access) throw new Error(`SCB token request failed (HTTP ${res.status})`);
  const ttl = num(getPath(res.json, 'data.expiresIn')) ?? 1800;
  token = { value: access, expiresAt: Date.now() + ttl * 1000 };
  return access;
};

const call = async (method: string, path: string, body?: unknown) => {
  const e = requireEnv(ID, REQUIRED);
  const t = await getToken();
  const opts: HttpOptions = {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${t}`,
      resourceOwnerId: e['SCB_API_KEY'] as string,
      requestUId: randomUUID(),
      'accept-language': 'EN',
    },
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  return httpRequest(`${baseUrl()}${path}`, opts);
};

const bkkDate = (): string => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

/** ref1: <=20 uppercase alnum. 'PP' + 7-digit payment id + yyMMdd (date is reused by the inquiry). */
const makeRef1 = (paymentId: number): string =>
  `PP${String(paymentId).padStart(7, '0')}${bkkDate().replace(/-/g, '').slice(2)}`;

const dateFromRef1 = (ref1: string): string => {
  const yymmdd = ref1.slice(-6);
  return /^\d{6}$/.test(yymmdd) ? `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}` : bkkDate();
};

export const scb: CollectProvider = {
  id: ID,

  async createPayment({ paymentId, amount }) {
    const e = requireEnv(ID, REQUIRED);
    const ref1 = makeRef1(paymentId);
    const body: Record<string, unknown> = {
      qrType: 'PP',
      ppType: 'BILLERID',
      ppId: e['SCB_BILLER_ID'],
      amount: money2(amount),
      ref1,
      ref2: env('SCB_REF2', 'PLOOKPINTO'), // UNCONFIRMED: ref2/ref3 rules depend on merchant onboarding
      ref3: `${env('SCB_REF3_PREFIX', 'PLK')}${paymentId}`,
    };
    const res = await call('POST', env('SCB_QR_CREATE_PATH', '/v1/payment/qrcode/create'), body);
    const qr = str(getPath(res.json, 'data.qrRawData'));
    if (res.status !== 200 || !qr) {
      throw new Error(`SCB QR create failed (HTTP ${res.status}, code ${str(getPath(res.json, 'status.code'))})`);
    }
    return { providerRef: ref1, qrPayload: qr, raw: res.json };
  },

  async getPaymentStatus(providerRef) {
    const e = requireEnv(ID, REQUIRED);
    const q = new URLSearchParams({
      eventCode: '00300100',
      transactionDate: dateFromRef1(providerRef),
      billerId: e['SCB_BILLER_ID'] as string,
      reference1: providerRef,
    });
    const res = await call('GET', `${env('SCB_INQUIRY_PATH', '/v1/payment/billpayment/inquiry')}?${q.toString()}`);
    if (res.status >= 500) throw new Error(`SCB inquiry failed (HTTP ${res.status})`);
    // UNCONFIRMED: success status code value; a found transaction carries data.transactionId.
    const ok = str(getPath(res.json, 'status.code')) === env('SCB_INQ_OK_CODE', '1000');
    const data = asRecord(getPath(res.json, 'data'));
    const first = Array.isArray(data['transactions']) ? asRecord((data['transactions'] as unknown[])[0]) : data;
    if (ok && str(first['transactionId'])) {
      const amt = num(first['amount']);
      return { status: 'paid' as const, ...(amt !== undefined ? { paidAmount: amt } : {}), raw: res.json };
    }
    return { status: 'pending' as const, raw: res.json };
  },

  parseWebhook(_headers, body) {
    return parseWebhookFields('SCB', body, { refPath: 'billPaymentRef1', paymentIdPath: 'none' });
  },
};
