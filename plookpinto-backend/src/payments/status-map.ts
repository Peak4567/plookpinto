import { env, getPath, num, str } from './util.js';
import type { CollectStatus } from './types.js';

interface MapDefaults {
  statusPath: string;
  paidValues: string;
  failedValues: string;
  expiredValues: string;
  amountPath: string;
}

const list = (v: string): string[] =>
  v.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);

/**
 * UNCONFIRMED: bank inquiry response field names and status codes are not public for most banks.
 * This single function maps an inquiry response to our status using env-configurable paths/values:
 *   <PREFIX>_INQ_STATUS_PATH, <PREFIX>_INQ_PAID_VALUES, <PREFIX>_INQ_FAILED_VALUES,
 *   <PREFIX>_INQ_EXPIRED_VALUES, <PREFIX>_INQ_AMOUNT_PATH
 * Verify against the bank's portal and set the env values; anything unmatched stays 'pending'
 * (never auto-marks paid on an unknown value).
 */
export const mapInquiry = (
  prefix: string,
  json: unknown,
  defaults: MapDefaults,
): { status: CollectStatus; paidAmount?: number } => {
  const statusPath = env(`${prefix}_INQ_STATUS_PATH`, defaults.statusPath);
  const paid = list(env(`${prefix}_INQ_PAID_VALUES`, defaults.paidValues));
  const failed = list(env(`${prefix}_INQ_FAILED_VALUES`, defaults.failedValues));
  const expired = list(env(`${prefix}_INQ_EXPIRED_VALUES`, defaults.expiredValues));
  const amountPath = env(`${prefix}_INQ_AMOUNT_PATH`, defaults.amountPath);

  const raw = str(getPath(json, statusPath)).toUpperCase();
  if (raw && paid.includes(raw)) {
    const amt = num(getPath(json, amountPath));
    return amt === undefined ? { status: 'paid' } : { status: 'paid', paidAmount: amt };
  }
  if (raw && failed.includes(raw)) return { status: 'failed' };
  if (raw && expired.includes(raw)) return { status: 'expired' };
  return { status: 'pending' };
};

/** Pull payment id / provider ref out of a webhook body using env-configurable paths (UNCONFIRMED payload). */
export const parseWebhookFields = (
  prefix: string,
  body: unknown,
  defaults: { refPath: string; paymentIdPath: string },
): { providerRef?: string; paymentId?: number } | null => {
  const ref = str(getPath(body, env(`${prefix}_WEBHOOK_REF_PATH`, defaults.refPath)));
  const pidRaw = num(getPath(body, env(`${prefix}_WEBHOOK_PAYMENT_ID_PATH`, defaults.paymentIdPath)));
  const out: { providerRef?: string; paymentId?: number } = {};
  if (ref) out.providerRef = ref;
  if (pidRaw !== undefined && Number.isInteger(pidRaw) && pidRaw > 0) out.paymentId = pidRaw;
  return out.providerRef || out.paymentId ? out : null;
};
