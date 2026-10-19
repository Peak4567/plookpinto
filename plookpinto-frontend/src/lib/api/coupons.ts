/**
 * Typed wrappers for coupons (docs/PORT-V3-PLAN.md §3.4, §8.3–4, FE-4).
 * Backend: `supabase/migrations/20261018000700_coupons_checkout.sql` (BE-5).
 * Argument names are the SQL parameter names (`p_*`). Money values are numbers (numeric in JSON).
 *
 * Buyer-facing preview never shows who funds a coupon; `funder`/`sponsor_name` exist on the type
 * only for admin screens.
 */
import { callRpc } from './core';
import type { CouponFunder } from '../../types/api';
import { supabase } from '../supabase';

export type { CouponFunder };
export type CouponDiscountType = 'amount' | 'percent';
export type CouponScope = 'shop' | 'all_shops' | 'products';
/** Derived by the server (`app.coupon_status`). */
export type CouponStatus = 'active' | 'inactive' | 'expired' | 'exhausted' | 'voided';

function promoToCoupon(p: any): Coupon {
  return {
    id: String(p.id),
    code: p.code || '',
    funder: 'shop',
    scope: 'all_shops',
    shop_id: null,
    shop_name: null,
    sponsor_name: null,
    discount_type: p.discount_type === 'percent' ? 'percent' : 'amount',
    discount_value: Number(p.discount_value) || 0,
    max_discount: null,
    min_order_amount: Number(p.min_order_amount) || 0,
    starts_at: p.created_at || new Date().toISOString(),
    expires_at: p.expires_at || new Date(Date.now() + 30 * 86400000).toISOString(),
    max_uses_total: 100,
    max_uses_per_user: 1,
    uses_count: 0,
    budget_amount: null,
    budget_used: 0,
    budget_remaining: null,
    owner_user_id: null,
    is_active: p.is_active !== false,
    status: p.is_active === false ? 'inactive' : 'active',
    created_by_role: 'seller',
    note: p.title || null,
    voided_at: null,
    void_reason: null,
    created_at: p.created_at || new Date().toISOString(),
    product_ids: [],
  };
}

/** One row as returned by `app.coupon_json` (seller/admin/list_my_coupons). */
export interface Coupon {
  id: string;
  code: string;
  funder: CouponFunder;
  scope: CouponScope | null;
  shop_id: number | null;
  shop_name: string | null;
  sponsor_name: string | null;
  discount_type: CouponDiscountType;
  discount_value: number;
  max_discount: number | null;
  min_order_amount: number;
  starts_at: string;
  expires_at: string;
  max_uses_total: number | null;
  max_uses_per_user: number;
  uses_count: number;
  budget_amount: number | null;
  budget_used: number;
  budget_remaining: number | null;
  owner_user_id: number | null;
  is_active: boolean;
  status: CouponStatus;
  created_by_role: 'admin' | 'seller';
  note: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  /** Product ids for scope=products (admin view). */
  product_ids: number[];
}

/** Reasons from `app.coupon_quote` (machine codes; `message` is Thai text for the user). */
export type CouponInvalidReason =
  | 'COUPON_INVALID'
  | 'COUPON_EXHAUSTED'
  | 'COUPON_USED_BY_USER'
  | 'COUPON_BUDGET_EXHAUSTED'
  | 'COUPON_NOT_APPLICABLE'
  | 'COUPON_MIN_AMOUNT';

/** `preview_coupon(p_code, p_items)` result. */
export type CouponPreview =
  | {
      valid: true;
      code: string;
      funder: CouponFunder;
      shop_name: string | null;
      sponsor_name: string | null;
      eligible_subtotal: number;
      discount_total: number;
      per_order: { seller_username: string; discount: number }[];
    }
  | { valid: false; reason: CouponInvalidReason | string | null; message: string | null };

/** Item sent to `preview_coupon` / `create_order` (cart line). */
export interface CouponCartItem {
  product_id: number;
  qty: number;
}

/** `list_my_coupons()` → Coupon[] (only active, personal coupons). */
export async function listMyCoupons(): Promise<Coupon[]> {
  try {
    const res = await callRpc<Coupon[]>('list_my_coupons', {});
    if (Array.isArray(res)) return res;
  } catch {}
  const { data } = await supabase.from('promo_codes').select('*').eq('is_active', true);
  return (data || []).map(promoToCoupon);
}

/** `preview_coupon(p_code, p_items)` — checks a code against the cart without reserving it. */
export async function previewCoupon(code: string, items: CouponCartItem[]): Promise<CouponPreview> {
  try {
    return await callRpc<CouponPreview>('preview_coupon', { p_code: code, p_items: items });
  } catch {}
  const { data } = await supabase.from('promo_codes').select('*').eq('code', code.trim().toUpperCase()).maybeSingle();
  if (!data || !data.is_active) {
    return { valid: false, reason: 'COUPON_INVALID', message: 'ไม่พบคูปองนี้หรือคูปองหมดอายุแล้ว' };
  }

  const pIds = items.map((it) => it.product_id);
  const { data: prodRows } = await supabase.from('products').select('id, price').in('id', pIds);
  const priceMap: Record<number, number> = {};
  for (const p of prodRows || []) priceMap[p.id] = Number(p.price) || 0;
  const subtotal = items.reduce((sum, it) => sum + (priceMap[it.product_id] || 0) * (it.qty || 1), 0);

  if (data.min_order_amount && subtotal < Number(data.min_order_amount)) {
    return {
      valid: false,
      reason: 'COUPON_MIN_AMOUNT',
      message: `ต้องมียอดสั่งซื้อขั้นต่ำ ฿${data.min_order_amount.toLocaleString()}`,
    };
  }
  let discount = data.discount_type === 'percent'
    ? Math.round((subtotal * Number(data.discount_value)) / 100)
    : Number(data.discount_value);
  if (discount > subtotal) discount = subtotal;

  return {
    valid: true,
    code: data.code,
    funder: 'shop',
    shop_name: null,
    sponsor_name: null,
    eligible_subtotal: subtotal,
    discount_total: discount,
    per_order: [],
  };
}

// ---------------------------------------------------------------------------
// Seller (shop-funded only, within system_settings limits)
// ---------------------------------------------------------------------------

export interface SellerCouponInput {
  code: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  /** percent only; server defaults to the amount cap when omitted. */
  max_discount?: number | null;
  min_order_amount?: number;
  /** ISO timestamp, ≤ 60 days from now. */
  expires_at: string;
  /** 1–500 (server default 100). */
  max_uses_total?: number | null;
  /** 1–5 (server default 1). */
  max_uses_per_user?: number;
  note?: string | null;
}

export async function sellerCreateCoupon(def: SellerCouponInput): Promise<Coupon> {
  try {
    return await callRpc<Coupon>('seller_create_coupon', { p_def: def });
  } catch {}
  const { data, error } = await supabase.from('promo_codes').insert({
    code: def.code.trim().toUpperCase(),
    title: def.note || def.code,
    discount_type: def.discount_type === 'percent' ? 'percent' : 'fixed',
    discount_value: def.discount_value,
    min_order_amount: def.min_order_amount || 0,
    is_active: true,
    expires_at: def.expires_at || null,
  }).select('*').single();
  if (error) throw error;
  return promoToCoupon(data);
}

export async function sellerListCoupons(): Promise<Coupon[]> {
  try {
    const res = await callRpc<Coupon[]>('seller_list_coupons', {});
    if (Array.isArray(res)) return res;
  } catch {}
  const { data } = await supabase.from('promo_codes').select('*').order('id', { ascending: false });
  return (data || []).map(promoToCoupon);
}

export async function sellerSetCouponActive(couponId: string, active: boolean): Promise<Coupon> {
  try {
    return await callRpc<Coupon>('seller_set_coupon_active', { p_coupon_id: couponId, p_active: active });
  } catch {}
  const numId = Number(couponId);
  const q = isNaN(numId)
    ? supabase.from('promo_codes').update({ is_active: active }).eq('code', couponId)
    : supabase.from('promo_codes').update({ is_active: active }).eq('id', numId);
  const { data, error } = await q.select('*').single();
  if (error) throw error;
  return promoToCoupon(data);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export interface AdminCouponInput {
  funder: CouponFunder;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  max_discount?: number | null;
  min_order_amount?: number;
  expires_at: string;
  max_uses_total?: number | null;
  max_uses_per_user?: number;
  /** funder=shop (required). */
  shop_id?: number | null;
  /** funder=school: total budget (required, > 0). */
  budget_amount?: number | null;
  /** funder=school, optional, ≤ 80 chars. */
  sponsor_name?: string | null;
  /** Optional: issue a personal coupon to this username. */
  owner_username?: string | null;
  note?: string | null;
}

/** School coupons are created disabled and hidden (`is_active=false`, `scope=null`). */
export async function adminCreateCoupon(def: AdminCouponInput): Promise<Coupon> {
  try {
    return await callRpc<Coupon>('admin_create_coupon', { p_def: def });
  } catch {}
  const { data, error } = await supabase.from('promo_codes').insert({
    code: def.code.trim().toUpperCase(),
    title: def.note || def.sponsor_name || def.code,
    discount_type: def.discount_type === 'percent' ? 'percent' : 'fixed',
    discount_value: def.discount_value,
    min_order_amount: def.min_order_amount || 0,
    is_active: false,
    expires_at: def.expires_at || null,
  }).select('*').single();
  if (error) throw error;
  return promoToCoupon(data);
}

export interface AdminCouponFilter {
  status?: CouponStatus | null;
  funder?: CouponFunder | null;
  search?: string | null;
  limit?: number;
  offset?: number;
}

export interface AdminCouponList {
  total: number;
  count: number;
  coupons: Coupon[];
}

export async function adminListCoupons(filter: AdminCouponFilter = {}): Promise<AdminCouponList> {
  try {
    const res = await callRpc<AdminCouponList>('admin_list_coupons', {
      p_status: filter.status ?? null,
      p_funder: filter.funder ?? null,
      p_search: filter.search ?? null,
      p_limit: filter.limit ?? 50,
      p_offset: filter.offset ?? 0,
    });
    if (res && Array.isArray(res.coupons)) return res;
  } catch {}
  const { data } = await supabase.from('promo_codes').select('*').order('id', { ascending: false });
  const mapped = (data || []).map(promoToCoupon);
  return {
    total: mapped.length,
    count: mapped.length,
    coupons: mapped,
  };
}

/**
 * Enables/disables a coupon. Enabling a school coupon requires a scope:
 * `all_shops`, or `products` with `productIds` (≥ 1 approved product).
 * Shop coupons ignore scope/productIds.
 */
export function adminSetCouponEnabled(
  couponId: string,
  enabled: boolean,
  scope?: 'all_shops' | 'products' | null,
  productIds?: number[] | null
): Promise<Coupon> {
  return callRpc<Coupon>('admin_set_coupon_enabled', {
    p_coupon_id: couponId,
    p_enabled: enabled,
    p_scope: scope ?? null,
    p_product_ids: productIds ?? null,
  });
}

/** Voids a coupon permanently (reason required). Pending reservations follow their payment state. */
export function adminVoidCoupon(couponId: string, reason: string): Promise<Coupon> {
  return callRpc<Coupon>('admin_void_coupon', { p_coupon_id: couponId, p_reason: reason });
}

export interface SubsidyLine {
  label: string;
  orders: number;
  amount: number;
}

export interface SubsidyByFunder {
  /** 'promo' = legacy promo_codes (school bears it); 'school_coupon' = school/sponsor coupon. */
  funder: 'promo' | 'school_coupon';
  orders: number;
  amount: number;
}

export interface SubsidyByDay {
  day: string;
  orders: number;
  amount: number;
}

/** `admin_subsidy_report(p_from, p_to)` and the subsidy part of `admin_reconciliation`. */
export interface SubsidyReport {
  total: number;
  total_count: number;
  by_sponsor: SubsidyLine[];
  by_funder: SubsidyByFunder[];
  by_day: SubsidyByDay[];
  /** Shop-funded coupon amount (reference only, not a school cost). */
  shop_coupon_total: number;
  from?: string;
  to?: string;
}

/** Ranges are 'YYYY-MM-DD' (Asia/Bangkok), max 366 days. */
export function adminSubsidyReport(from: string, to: string): Promise<SubsidyReport> {
  return callRpc<SubsidyReport>('admin_subsidy_report', { p_from: from, p_to: to });
}

// ---------------------------------------------------------------------------
// Display helpers (pure)
// ---------------------------------------------------------------------------

/** 'ลด ฿50' or 'ลด 10% (สูงสุด ฿100)'. */
export function describeCouponDiscount(
  c: Pick<Coupon, 'discount_type' | 'discount_value' | 'max_discount'>
): string {
  if (c.discount_type === 'percent') {
    const cap = c.max_discount != null ? ` (สูงสุด ฿${Number(c.max_discount).toLocaleString('th-TH')})` : '';
    return `ลด ${Number(c.discount_value)}%${cap}`;
  }
  return `ลด ฿${Number(c.discount_value).toLocaleString('th-TH')}`;
}

export const COUPON_STATUS_LABEL: Record<CouponStatus, string> = {
  active: 'ใช้งานอยู่',
  inactive: 'ปิดอยู่',
  expired: 'หมดอายุ',
  exhausted: 'ใช้ครบแล้ว',
  voided: 'ยกเลิกแล้ว',
};

export const COUPON_STATUS_COLOR: Record<CouponStatus, { color: string; bg: string }> = {
  active: { color: '#059669', bg: '#ecfdf5' },
  inactive: { color: '#64748b', bg: '#f1f5f9' },
  expired: { color: '#b45309', bg: '#fef3c7' },
  exhausted: { color: '#7c3aed', bg: '#f5f3ff' },
  voided: { color: '#dc2626', bg: '#fef2f2' },
};
