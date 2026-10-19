import type { CollectProvider } from '../types.js';
import { mapInquiry, parseWebhookFields } from '../status-map.js';
import {
  asRecord, env, getPath, httpRequest, money2, requireEnv, str,
} from '../util.js';
import type { HttpOptions } from '../util.js';

const ID = 'kbank-kpgw';

// K-Payment Gateway (merchant acquiring). Auth = static x-api-key (secret key). No mTLS.
const baseUrl = (): string =>
  env('KPGW_BASE_URL', 'https://dev-kpaymentgateway-services.kasikornbank.com').replace(/\/+$/, '');

const call = async (method: string, path: string, body?: unknown) => {
  const e = requireEnv(ID, ['KPGW_SECRET_KEY']);
  const opts: HttpOptions = {
    method,
    headers: { 'x-api-key': e['KPGW_SECRET_KEY'] as string, 'content-type': 'application/json' },
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  return httpRequest(`${baseUrl()}${path}`, opts);
};

export const kbankKpgw: CollectProvider = {
  id: ID,

  // UNCONFIRMED: request body field names below follow the KPGW swagger as remembered/summarised
  // (Swagger UI is JS-rendered and was unreadable). Verify against the KPGW portal before production.
  async createPayment({ paymentId, amount, reference }) {
    requireEnv(ID, ['KPGW_SECRET_KEY']);
    const amt = money2(amount);

    const orderRes = await call('POST', '/qr/v2/order', {
      amount: amt,
      currency: 'THB',
      description: `PlookPinto payment ${paymentId}`,
      source_type: 'qr',
      reference_order: reference,
    });
    const orderId = str(getPath(orderRes.json, env('KPGW_ORDER_ID_PATH', 'id')));
    if (orderRes.status >= 300 || !orderId) throw new Error(`KPGW order create failed (HTTP ${orderRes.status})`);

    const qrRes = await call('POST', '/qr/v2/qr', {
      amount: amt,
      currency: 'THB',
      description: `PlookPinto payment ${paymentId}`,
      source_type: 'qr',
      order_id: orderId,
      reference_order: reference,
      ref_1: String(paymentId),
    });
    const chargeId = str(getPath(qrRes.json, env('KPGW_CHARGE_ID_PATH', 'id')));
    const qrPayload = str(getPath(qrRes.json, env('KPGW_QR_PAYLOAD_PATH', 'qr_code')));
    if (qrRes.status >= 300 || !chargeId || !qrPayload) throw new Error(`KPGW QR create failed (HTTP ${qrRes.status})`);
    return { providerRef: chargeId, qrPayload, raw: { order: orderRes.json, qr: qrRes.json } };
  },

  async getPaymentStatus(providerRef) {
    // UNCONFIRMED: inquiry path. Set KPGW_INQUIRY_PATH, e.g. "/qr/v2/qr/{chargeId}".
    const rawPath = env('KPGW_INQUIRY_PATH');
    if (!rawPath) throw new Error(`provider not configured: ${ID} (missing env: KPGW_INQUIRY_PATH)`);
    const path = rawPath.replace('{chargeId}', encodeURIComponent(providerRef));
    const res = await call(env('KPGW_INQUIRY_METHOD', 'GET').toUpperCase(), path);
    if (res.status >= 500) throw new Error(`KPGW inquiry failed (HTTP ${res.status})`);
    const mapped = mapInquiry('KPGW', res.json, {
      statusPath: 'status',
      paidValues: 'SUCCESS,AUTHORIZED,PAID',
      failedValues: 'FAILED,CANCELLED,VOIDED',
      expiredValues: 'EXPIRED',
      amountPath: 'amount',
    });
    return { ...mapped, raw: asRecord(res.json) };
  },

  // UNCONFIRMED: QR Notify payload. Configure KPGW_WEBHOOK_REF_PATH / KPGW_WEBHOOK_PAYMENT_ID_PATH.
  parseWebhook(_headers, body) {
    return parseWebhookFields('KPGW', body, { refPath: 'id', paymentIdPath: 'ref_1' });
  },
};
