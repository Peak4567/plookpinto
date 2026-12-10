import type { GatewayConfigRow } from '../gateway-config.js';
import type { CreateQrResult, QrInquiryResult, VerifyGatewayResult } from './kbank-dynamic.js';
import { asRecord, getPath, httpRequest, money2, str } from '../util.js';

function cred(cfg: GatewayConfigRow, key: string): string {
  return String(cfg.credentials?.[key] ?? '').trim();
}

function trueMoneyBaseUrl(cfg: GatewayConfigRow): string {
  const custom = cred(cfg, 'base_url');
  if (custom) return custom.replace(/\/+$/, '');
  return cfg.is_sandbox
    ? 'https://api-sandbox.truemoney.com'
    : 'https://api.truemoney.com';
}

function trueMoneyHeaders(cfg: GatewayConfigRow): Record<string, string> {
  const apiToken = cred(cfg, 'api_token');
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: apiToken.toLowerCase().startsWith('bearer ') ? apiToken : `Bearer ${apiToken}`,
  };
  const appId = cred(cfg, 'app_id');
  if (appId) headers['x-app-id'] = appId;
  return headers;
}

/**
 * Live-verifies the saved TrueMoney Partner Token against TrueMoney Open API.
 * Only marks ready when TrueMoney accepts the token.
 */
export async function verifyTrueMoneyToken(cfg: GatewayConfigRow): Promise<VerifyGatewayResult> {
  const apiToken = cred(cfg, 'api_token');
  const merchantId = cred(cfg, 'merchant_id');
  if (!apiToken) {
    return { ok: false, message: 'กรุณากรอก TrueMoney Token ก่อนตรวจสอบการเชื่อมต่อ' };
  }

  const base = trueMoneyBaseUrl(cfg);
  const qrPath = cred(cfg, 'qr_create_path') || '/v1/payments/qr';
  try {
    const res = await httpRequest(`${base}${qrPath}`, {
      method: 'POST',
      headers: trueMoneyHeaders(cfg),
      body: JSON.stringify({
        merchant_id: merchantId || undefined,
        amount: money2(1),
        currency: 'THB',
        reference_id: `CHK-${Date.now()}`,
        description: 'PlookPinto TrueMoney token check',
      }),
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: `TrueMoney ปฏิเสธ Token (HTTP ${res.status}) กรุณาตรวจสอบ Token อีกครั้ง` };
    }
    if (res.status >= 200 && res.status < 300) {
      return {
        ok: true,
        message: `เชื่อมต่อ TrueMoney (${cfg.is_sandbox ? 'Sandbox' : 'Production'}) สำเร็จ — พร้อมสร้าง TrueMoney QR`,
      };
    }
    const j = asRecord(res.json);
    const errText = str(j['message']) || str(j['error_description']) || str(j['code']) || `HTTP ${res.status}`;
    return { ok: false, message: `เชื่อมต่อ TrueMoney ไม่สำเร็จ (${errText})` };
  } catch (err) {
    return {
      ok: false,
      message: `ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ TrueMoney ได้: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function createTrueMoneyTopupQr(
  cfg: GatewayConfigRow,
  params: { topupId: number; amount: number; reference: string },
): Promise<CreateQrResult> {
  const base = trueMoneyBaseUrl(cfg);
  const qrPath = cred(cfg, 'qr_create_path') || '/v1/payments/qr';
  const merchantId = cred(cfg, 'merchant_id');

  const res = await httpRequest(`${base}${qrPath}`, {
    method: 'POST',
    headers: trueMoneyHeaders(cfg),
    body: JSON.stringify({
      merchant_id: merchantId || undefined,
      amount: money2(params.amount),
      currency: 'THB',
      reference_id: params.reference,
      ref1: String(params.topupId),
      description: `PlookPinto Wallet Top-Up #${params.topupId}`,
    }),
  });

  const providerRef =
    str(getPath(res.json, 'transaction_id')) ||
    str(getPath(res.json, 'id')) ||
    str(getPath(res.json, 'payment_id')) ||
    params.reference;
  const qrPayload =
    str(getPath(res.json, 'qr_code')) ||
    str(getPath(res.json, 'qrCode')) ||
    str(getPath(res.json, 'qr_string')) ||
    str(getPath(res.json, 'data.qr_code')) ||
    str(getPath(res.json, 'data.qr_string'));

  if (res.status >= 300 || !qrPayload) {
    const j = asRecord(res.json);
    const msg = str(j['message']) || `HTTP ${res.status}`;
    throw new Error(`สร้าง TrueMoney QR ไม่สำเร็จ (${msg})`);
  }

  return { providerRef, qrPayload, raw: res.json };
}

export async function inquireTrueMoneyTopup(
  cfg: GatewayConfigRow,
  providerRef: string,
): Promise<QrInquiryResult> {
  const base = trueMoneyBaseUrl(cfg);
  const rawPath = cred(cfg, 'inquiry_path') || `/v1/payments/qr/${encodeURIComponent(providerRef)}`;
  const path = rawPath.replace('{providerRef}', encodeURIComponent(providerRef));
  const res = await httpRequest(`${base}${path}`, {
    method: 'GET',
    headers: trueMoneyHeaders(cfg),
  });
  const j = asRecord(res.json);
  const dataObj = asRecord(j['data']);
  const statusRaw = (str(j['status']) || str(dataObj['status'])).toUpperCase();
  const paidAmount = Number(j['amount'] ?? dataObj['amount']);
  if (['PAID', 'SUCCESS', 'COMPLETED', 'SETTLED'].includes(statusRaw)) {
    return { status: 'paid', ...(Number.isFinite(paidAmount) ? { paidAmount } : {}), raw: res.json };
  }
  if (['EXPIRED'].includes(statusRaw)) return { status: 'expired', raw: res.json };
  if (['FAILED', 'CANCELLED', 'VOIDED'].includes(statusRaw)) return { status: 'failed', raw: res.json };
  return { status: 'pending', raw: res.json };
}
