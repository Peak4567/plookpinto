/**
 * Typed wrappers for coupons (คูปองส่วนลด) RPCs (supabase/DESIGN-V3.md C.5, FE-1A).
 * Coupons are separate from promo codes. Input keys are the SQL parameter names (`p_*`); output
 * types mirror the JSON keys exactly (snake_case). `status` is derived server-side:
 * used (used_order_id set) > void > expired (expires_at ≤ now) > active.
 */
import { callRpc } from './core';

export type CouponStatus = 'active' | 'used' | 'expired' | 'void';

/** `list_my_coupons()` row (newest first, limit 100). */
export interface Coupon {
  id: string;
  code: string;
  amount: number;
  expires_at: string;
  used_at: string | null;
  status: CouponStatus;
  note: string | null;
  created_at: string;
}
export type ListMyCouponsOutput = Coupon[];

export interface AdminIssueCouponInput {
  p_user_id: number;
  /** 1..100000. */
  p_amount: number;
  p_note: string;
  /** null = system default `coupon_valid_days`. */
  p_valid_days?: number | null;
}
export interface AdminIssueCouponOutput {
  coupon_id: string;
  code: string;
  amount: number;
  expires_at: string;
}

export interface AdminListCouponsInput {
  p_status?: CouponStatus | null;
  /** Matches code or username. */
  p_search?: string | null;
  p_limit?: number;
  p_offset?: number;
}
export interface AdminCouponRow {
  id: string;
  code: string;
  amount: number;
  expires_at: string;
  used_order_id: number | null;
  used_at: string | null;
  status: CouponStatus;
  owner: { id: number; username: string };
  issued_by_username: string | null;
  refund_request_id: string | null;
  note: string | null;
}
export type AdminListCouponsOutput = AdminCouponRow[];

export interface AdminVoidCouponInput {
  p_coupon_id: string;
  /** ≥ 3 chars. */
  p_reason: string;
}
export interface AdminVoidCouponOutput {
  status: 'void';
}

export function listMyCoupons(): Promise<ListMyCouponsOutput> {
  return callRpc<ListMyCouponsOutput>('list_my_coupons', {});
}

export function adminIssueCoupon(input: AdminIssueCouponInput): Promise<AdminIssueCouponOutput> {
  return callRpc<AdminIssueCouponOutput>('admin_issue_coupon', {
    p_user_id: input.p_user_id,
    p_amount: input.p_amount,
    p_note: input.p_note,
    p_valid_days: input.p_valid_days ?? null,
  });
}

export function adminListCoupons(input: AdminListCouponsInput = {}): Promise<AdminListCouponsOutput> {
  return callRpc<AdminListCouponsOutput>('admin_list_coupons', {
    p_status: input.p_status ?? null,
    p_search: input.p_search ?? null,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}

export function adminVoidCoupon(input: AdminVoidCouponInput): Promise<AdminVoidCouponOutput> {
  return callRpc<AdminVoidCouponOutput>('admin_void_coupon', { ...input });
}
