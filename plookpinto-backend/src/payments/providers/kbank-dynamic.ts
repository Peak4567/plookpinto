import type { GatewayConfigRow } from '../gateway-config.js';
import type { CollectStatus } from '../types.js';
import { asRecord, getPath, httpRequest, isoBangkok, money2, str } from '../util.js';

export interface CreateQrResult {
  providerRef: string;
  qrPayload: string;
  raw: unknown;
}

export interface QrInquiryResult {
  status: CollectStatus;
  paidAmount?: number;
  raw: unknown;
}

export interface VerifyGatewayResult {
  ok: boolean;
  message: string;
}

function cred(cfg: GatewayConfigRow, key: string): string {
  return String(cfg.credentials?.[key] ?? '').trim();
}

function kbankMode(cfg: GatewayConfigRow): 'kpgw' | 'openapi' {
  const raw = cred(cfg, 'mode').toLowerCase();
  if (raw === 'openapi') return 'openapi';
  if (raw === 'kpgw') return 'kpgw';
  return cred(cfg, 'consumer_id') && cred(cfg, 'consumer_secret') ? 'openapi' : 'kpgw';
}

function kbankBaseUrl(cfg: GatewayConfigRow, mode: 'kpgw' | 'openapi'): string {
  const custom = cred(cfg, 'base_url');
  if (custom) return custom.replace(/\/+$/, '');
  if (mode === 'openapi') {
    return cfg.is_sandbox
      ? 'https://openapi-sandbox.kasikornbank.com'
      : 'https://openapi.kasikornbank.com';
  }
  return cfg.is_sandbox
    ? 'https://dev-kpaymentgateway-services.kasikornbank.com'
    : 'https://kpaymentgateway-services.kasikornbank.com';
}

const tokenCache = new Map<string, { value: string; expiresAt: number }>();

async function getOpenApiAccessToken(cfg: GatewayConfigRow, forceRefresh = false): Promise<string> {
  const consumerId = cred(cfg, 'consumer_id');
  const consumerSecret = cred(cfg, 'consumer_secret');
  if (!consumerId || !consumerSecret) {
    throw new Error('กรุณากรอก Consumer ID และ Consumer Secret ของธนาคารกสิกรไทยให้ครบ');
  }

  const cacheKey = `${cfg.is_sandbox}:${consumerId}`;
  const cached = tokenCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.value;
  }

  const base = kbankBaseUrl(cfg, 'openapi');
  const basic = Buffer.from(`${consumerId}:${consumerSecret}`).toString('base64');
  const headers: Record<string, string> = {
    authorization: `Basic ${basic}`,
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (cfg.is_sandbox) headers['x-test-mode'] = 'true';

  const res = await httpRequest(`${base}/v2/oauth/token`, {
    method: 'POST',
    headers,
    body: 'grant_type=client_credentials',
  });
  const j = asRecord(res.json);
  const access = str(j['access_token']);
  if (res.status !== 200 || !access) {
    const desc = str(j['error_description']) || str(j['message']) || `HTTP ${res.status}`;
    throw new Error(`ธนาคารกสิกรไทยปฏิเสธ Token (${desc})`);
  }
  const ttl = Number(j['expires_in']) || 1800;
  tokenCache.set(cacheKey, { value: access, expiresAt: Date.now() + ttl * 1000 });
  return access;
}

/**
 * Live-verifies the saved KBank Token/Credentials against Kasikornbank API.
 * Only returns ok=true when KBank actually accepts authentication.
 */
export async function verifyKBankToken(cfg: GatewayConfigRow): Promise<VerifyGatewayResult> {
  const mode = kbankMode(cfg);
  try {
    if (mode === 'openapi') {
      const missing = ['consumer_id', 'consumer_secret', 'partner_id', 'partner_secret', 'merchant_id'].filter(
        (k) => !cred(cfg, k),
      );
      if (missing.length > 0) {
        return { ok: false, message: `ข้อมูล KBank Open API ยังไม่ครบ: ${missing.join(', ')}` };
      }
      await getOpenApiAccessToken(cfg, true);
      return {
        ok: true,
        message: `เชื่อมต่อธนาคารกสิกรไทย (Open API ${cfg.is_sandbox ? 'Sandbox' : 'Production'}) สำเร็จ — พร้อมสร้าง QR Payment`,
      };
    }

    // K-Payment Gateway mode (static x-api-key Secret Token)
    const apiToken = cred(cfg, 'api_token');
    if (!apiToken) {
      return { ok: false, message: 'กรุณากรอก KBank Secret Key / API Token ก่อนตรวจสอบ' };
    }
    const base = kbankBaseUrl(cfg, 'kpgw');
    const res = await httpRequest(`${base}/qr/v2/order`, {
      method: 'POST',
      headers: {
        'x-api-key': apiToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        amount: '1.00',
        currency: 'THB',
        description: 'PlookPinto KBank credential check',
        source_type: 'qr',
        reference_order: `CHK-${Date.now()}`,
      }),
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: `KBank ปฏิเสธ API Token (HTTP ${res.status}) กรุณาตรวจสอบ Token อีกครั้ง` };
    }
    if (res.status >= 200 && res.status < 300) {
      return {
        ok: true,
        message: `เชื่อมต่อ K-Payment Gateway (${cfg.is_sandbox ? 'Sandbox' : 'Production'}) สำเร็จ — พร้อมสร้าง QR Payment`,
      };
    }
    const j = asRecord(res.json);
    const errText = str(j['message']) || str(j['error_description']) || `HTTP ${res.status}`;
    return { ok: false, message: `เชื่อมต่อ KBank ไม่สำเร็จ (${errText})` };
  } catch (err) {
    return {
      ok: false,
      message: `ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ KBank ได้: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function makeKBankTxnUid(topupId: number): string {
  const suffix = Math.floor(Date.now() / 1000).toString(36).slice(-6).toUpperCase().padStart(6, '0');
  return `TP${String(topupId).padStart(7, '0')}${suffix}`.slice(0, 15);
}

export async function createKBankTopupQr(
  cfg: GatewayConfigRow,
  params: { topupId: number; amount: number; reference: string },
): Promise<CreateQrResult> {
  const mode = kbankMode(cfg);
  const amt = money2(params.amount);

  if (mode === 'openapi') {
    const token = await getOpenApiAccessToken(cfg);
    const base = kbankBaseUrl(cfg, 'openapi');
    const partnerTxnUid = makeKBankTxnUid(params.topupId);
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    };
    if (cfg.is_sandbox) headers['x-test-mode'] = 'true';

    const res = await httpRequest(`${base}/v1/qrpayment/request`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        qrType: '3',
        txnCurrencyCode: 'THB',
        partnerTxnUid,
        partnerId: cred(cfg, 'partner_id'),
        partnerSecret: cred(cfg, 'partner_secret'),
        requestDt: isoBangkok(new Date()),
        merchantId: cred(cfg, 'merchant_id'),
        terminalId: cred(cfg, 'terminal_id'),
        txnAmount: amt,
        reference1: `TOPUP${params.topupId}`,
        reference2: params.reference.slice(0, 20),
        reference3: 'PLOOKPINTO',
        reference4: 'TOPUP',
        metadata: `wallet topup ${params.topupId}`,
      }),
    });
    const j = asRecord(res.json);
    const qrCode = str(j['qrCode']) || str(j['qr_code']);
    if (res.status !== 200 || !qrCode) {
      const code = str(j['statusCode']) || str(j['errorCode']) || `HTTP ${res.status}`;
      throw new Error(`สร้าง KBank QR ไม่สำเร็จ (${code})`);
    }
    return { providerRef: partnerTxnUid, qrPayload: qrCode, raw: res.json };
  }

  // K-Payment Gateway (x-api-key)
  const apiToken = cred(cfg, 'api_token');
  const base = kbankBaseUrl(cfg, 'kpgw');
  const headers = { 'x-api-key': apiToken, 'content-type': 'application/json' };

  const orderRes = await httpRequest(`${base}/qr/v2/order`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      amount: amt,
      currency: 'THB',
      description: `PlookPinto Wallet Top-Up #${params.topupId}`,
      source_type: 'qr',
      reference_order: params.reference,
    }),
  });
  const orderId = str(getPath(orderRes.json, 'id'));
  if (orderRes.status >= 300 || !orderId) {
    throw new Error(`สร้างคำสั่งซื้อ KBank QR ไม่สำเร็จ (HTTP ${orderRes.status})`);
  }

  const qrRes = await httpRequest(`${base}/qr/v2/qr`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      amount: amt,
      currency: 'THB',
      description: `PlookPinto Wallet Top-Up #${params.topupId}`,
      source_type: 'qr',
      order_id: orderId,
      reference_order: params.reference,
      ref_1: String(params.topupId),
    }),
  });
  const chargeId = str(getPath(qrRes.json, 'id'));
  const qrPayload = str(getPath(qrRes.json, 'qr_code')) || str(getPath(qrRes.json, 'qrCode'));
  if (qrRes.status >= 300 || !chargeId || !qrPayload) {
    throw new Error(`สร้าง QR Payment กสิกรไทยไม่สำเร็จ (HTTP ${qrRes.status})`);
  }
  return { providerRef: chargeId, qrPayload, raw: { order: orderRes.json, qr: qrRes.json } };
}

export async function inquireKBankTopup(
  cfg: GatewayConfigRow,
  providerRef: string,
): Promise<QrInquiryResult> {
  const mode = kbankMode(cfg);
  if (mode === 'openapi') {
    const token = await getOpenApiAccessToken(cfg);
    const base = kbankBaseUrl(cfg, 'openapi');
    const inquiryPath = cred(cfg, 'inquiry_path') || '/v1/qrpayment/v4/inquiry';
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    };
    if (cfg.is_sandbox) headers['x-test-mode'] = 'true';
    const res = await httpRequest(`${base}${inquiryPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        partnerTxnUid: providerRef,
        partnerId: cred(cfg, 'partner_id'),
        partnerSecret: cred(cfg, 'partner_secret'),
        requestDt: isoBangkok(new Date()),
        merchantId: cred(cfg, 'merchant_id'),
        terminalId: cred(cfg, 'terminal_id'),
      }),
    });
    const j = asRecord(res.json);
    const statusRaw = (str(j['txnStatus']) || str(j['status'])).toUpperCase();
    const paidAmount = Number(j['txnAmount'] ?? j['amount']);
    if (['PAID', 'SUCCESS', '00'].includes(statusRaw)) {
      return { status: 'paid', ...(Number.isFinite(paidAmount) ? { paidAmount } : {}), raw: res.json };
    }
    if (['EXPIRED'].includes(statusRaw)) return { status: 'expired', raw: res.json };
    if (['FAILED', 'FAIL', 'CANCELLED'].includes(statusRaw)) return { status: 'failed', raw: res.json };
    return { status: 'pending', raw: res.json };
  }

  const apiToken = cred(cfg, 'api_token');
  const base = kbankBaseUrl(cfg, 'kpgw');
  const res = await httpRequest(`${base}/qr/v2/qr/${encodeURIComponent(providerRef)}`, {
    method: 'GET',
    headers: { 'x-api-key': apiToken, 'content-type': 'application/json' },
  });
  const j = asRecord(res.json);
  const statusRaw = str(j['status']).toUpperCase();
  const paidAmount = Number(j['amount']);
  if (['SUCCESS', 'AUTHORIZED', 'PAID'].includes(statusRaw)) {
    return { status: 'paid', ...(Number.isFinite(paidAmount) ? { paidAmount } : {}), raw: res.json };
  }
  if (['EXPIRED'].includes(statusRaw)) return { status: 'expired', raw: res.json };
  if (['FAILED', 'CANCELLED', 'VOIDED'].includes(statusRaw)) return { status: 'failed', raw: res.json };
  return { status: 'pending', raw: res.json };
}
