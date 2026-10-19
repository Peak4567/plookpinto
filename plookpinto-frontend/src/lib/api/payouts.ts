/**
 * Payout adjustments (migration `20261018000700_coupons_checkout.sql`, owner decision §8 item 9).
 * When an admin cancels a school order after the seller was already paid and chooses
 * `shop_clawback`, the amount becomes an adjustment that is deducted from the shop's next payouts.
 * RPCs read only the caller's rows (seller) or require admin (admin list).
 */
import { callRpc } from './core';

export type PayoutAdjustmentStatus = 'open' | 'settled';

export interface PayoutAdjustment {
  id: number;
  order_id: number;
  /** THB, full adjustment amount. */
  amount: number;
  /** THB still to be deducted from future payouts. */
  remaining: number;
  status: PayoutAdjustmentStatus;
  reason: string | null;
  created_at: string;
  settled_at: string | null;
}

/** Extra columns the admin list returns on top of the seller shape. */
export interface AdminPayoutAdjustment extends PayoutAdjustment {
  seller_user_id?: number | null;
  created_by?: number | null;
}

export interface AdminListPayoutAdjustmentsOutput {
  total: number;
  items: AdminPayoutAdjustment[];
}

/** `seller_list_payout_adjustments()` — array of the caller's own adjustments (newest first). */
export function sellerListPayoutAdjustments(): Promise<PayoutAdjustment[]> {
  return callRpc<PayoutAdjustment[]>('seller_list_payout_adjustments', {});
}

/** `admin_list_payout_adjustments(p_status, p_limit, p_offset)` — status null = all. */
export function adminListPayoutAdjustments(
  input: { p_status?: PayoutAdjustmentStatus | null; p_limit?: number; p_offset?: number } = {}
): Promise<AdminListPayoutAdjustmentsOutput> {
  return callRpc<AdminListPayoutAdjustmentsOutput>('admin_list_payout_adjustments', {
    p_status: input.p_status ?? null,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}
