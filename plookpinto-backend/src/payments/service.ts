import { getPool } from '../db.js';
import { getCollectProvider, getCollectProviderById } from './registry.js';
import type { CollectProvider } from './types.js';
import { env, safeError } from './util.js';

export interface PaymentRow {
  id: number;
  user_id: number | string;
  amount: number;
  status: string;
  provider: string | null;
  provider_ref: string | null;
  qr_payload: string | null;
  expires_at: Date | null;
}

export const SECRET_KEY_RE = /secret|token|password|api[-_]?key|authorization/i;

/** Strip credential-looking keys before persisting/logging raw bank responses. */
export const redact = (v: unknown, depth = 0): unknown => {
  if (depth > 6 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = SECRET_KEY_RE.test(k) ? '[redacted]' : redact(val, depth + 1);
  }
  return out;
};

export const loadPayment = async (paymentId: number): Promise<PaymentRow | null> => {
  const r = await getPool().query(
    `SELECT id, user_id, amount, status, provider, provider_ref, qr_payload, expires_at
       FROM payments WHERE id = $1`,
    [paymentId],
  );
  const row = r.rows[0] as (Omit<PaymentRow, 'amount'> & { amount: string }) | undefined;
  return row ? { ...row, amount: Number(row.amount) } : null;
};

export const providerFor = (p: PaymentRow): CollectProvider =>
  (p.provider ? getCollectProviderById(p.provider) : null) ?? getCollectProvider();

const inflight = new Map<string, Promise<unknown>>();
const withLock = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  const prev = inflight.get(key);
  if (prev) await prev.catch(() => undefined);
  const run = fn();
  inflight.set(key, run);
  try {
    return await run;
  } finally {
    if (inflight.get(key) === run) inflight.delete(key);
  }
};

const lastInquiry = new Map<number, number>();

export const canInquire = (paymentId: number, minGapMs: number): boolean => {
  const now = Date.now();
  const last = lastInquiry.get(paymentId) ?? 0;
  if (now - last < minGapMs) return false;
  lastInquiry.set(paymentId, now);
  if (lastInquiry.size > 5000) {
    for (const [k, t] of lastInquiry) if (now - t > 60_000) lastInquiry.delete(k);
  }
  return true;
};

export type CheckResult = 'paid' | 'pending' | 'failed' | 'expired' | 'error';

/**
 * Inquiry is the source of truth. Never uses amounts from webhooks: the amount handed to
 * confirm_payment is the one returned by the bank inquiry.
 */
export const inquireAndConfirm = (payment: PaymentRow): Promise<CheckResult> =>
  withLock(`confirm:${payment.id}`, async () => {
    if (!payment.provider_ref) return 'pending';
    const provider = providerFor(payment);
    try {
      const s = await provider.getPaymentStatus(payment.provider_ref);
      if (s.status === 'paid') {
        let paidAmount = s.paidAmount;
        if (paidAmount === undefined && env('PAYMENT_ASSUME_AMOUNT_IF_MISSING') === 'true') {
          paidAmount = payment.amount; // dynamic QR has a fixed amount; opt-in only (see .env.example)
        }
        if (paidAmount === undefined) {
          console.warn(`[payments] #${payment.id} bank says paid but no amount in inquiry; not confirming`);
          return 'pending';
        }
        try {
          await getPool().query('SELECT public.confirm_payment($1,$2,$3,$4::jsonb) AS r', [
            payment.id, paidAmount, payment.provider_ref, JSON.stringify(redact(s.raw) ?? null),
          ]);
          console.log(`[payments] #${payment.id} confirmed paid`);
          return 'paid';
        } catch (err) {
          console.error(`[payments] #${payment.id} confirm_payment rejected: ${safeError(err)}`);
          return 'failed';
        }
      }
      return s.status;
    } catch (err) {
      console.error(`[payments] #${payment.id} inquiry error: ${safeError(err)}`);
      return 'error';
    }
  });

export const expireNow = async (): Promise<void> => {
  await getPool().query('SELECT public.expire_payments() AS r');
};

export interface QrResult {
  qr_payload: string;
  amount: number;
  expires_at: Date | null;
  provider: string;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const getOrCreateQr = (paymentId: number, userId: string): Promise<QrResult> =>
  withLock(`qr:${paymentId}`, async () => {
    await expireNow();
    const p = await loadPayment(paymentId);
    if (!p) throw new HttpError(404, 'ไม่พบรายการชำระเงิน');
    if (String(p.user_id) !== userId) throw new HttpError(403, 'ไม่มีสิทธิ์เข้าถึงรายการนี้');
    if (p.status === 'paid') throw new HttpError(409, 'รายการนี้ชำระเงินแล้ว');
    if (p.status !== 'pending') throw new HttpError(410, 'รายการชำระเงินนี้ไม่สามารถใช้งานได้ (หมดอายุหรือถูกยกเลิก)');
    if (p.expires_at && p.expires_at.getTime() <= Date.now()) {
      throw new HttpError(410, 'รายการชำระเงินหมดอายุแล้ว');
    }
    const provider = getCollectProvider();
    if (p.qr_payload) {
      return { qr_payload: p.qr_payload, amount: p.amount, expires_at: p.expires_at, provider: p.provider ?? provider.id };
    }
    const created = await provider.createPayment({
      paymentId: p.id,
      amount: p.amount,
      reference: `PP${p.id}`,
      expiresAt: p.expires_at ?? new Date(Date.now() + 15 * 60_000),
    });
    await getPool().query('SELECT public.set_payment_qr($1,$2,$3,$4,$5::jsonb) AS r', [
      p.id, provider.id, created.providerRef, created.qrPayload, JSON.stringify(redact(created.raw) ?? null),
    ]);
    console.log(`[payments] #${p.id} QR created via ${provider.id}`);
    return { qr_payload: created.qrPayload, amount: p.amount, expires_at: p.expires_at, provider: provider.id };
  });
