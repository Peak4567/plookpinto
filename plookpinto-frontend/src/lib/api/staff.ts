/**
 * Typed wrappers for on-site staff pickup operations at the school gate (PORT-V3-PLAN §3.2 / §8).
 * Source: `supabase/migrations/20261018000300_pickup_staff_ops.sql`.
 * All RPCs require `staff` or `admin` level on the server; the client never sends an identity.
 * Output keys are snake_case and mirror the SQL JSON exactly. Staff never receive the buyer's
 * phone, address or the 4-digit pickup code (the buyer shows it; staff types it at handover).
 */
import { ApiError, callRpc } from './core';
import { ERROR_MESSAGES_TH } from '../errors';
import type { OrderStatus } from '../shipping';

// ---------------------------------------------------------------------------
// staff_list_pickup_orders(p_date, p_status, p_search, p_limit, p_offset)
// ---------------------------------------------------------------------------

/** Statuses the server accepts as a single-status filter (`null` = all). */
export type StaffPickupFilterStatus = 'paid' | 'preparing' | 'to_school' | 'ready_for_pickup' | 'unclaimed' | 'completed';

export interface StaffListPickupOrdersInput {
  /** 'YYYY-MM-DD' (Asia/Bangkok). null = server's today. */
  p_date?: string | null;
  p_status?: StaffPickupFilterStatus | null;
  /** ≤ 50 chars: exact 4-digit code, order_no fragment or buyer name fragment. */
  p_search?: string | null;
  p_limit?: number;
  p_offset?: number;
}

export interface StaffPickupCounts {
  total: number;
  awaiting_goods: number;
  ready_for_pickup: number;
  completed: number;
  unclaimed: number;
  arrived: number;
  handed_over: number;
}

export interface StaffPickupItem {
  product_name: string;
  qty: number;
}

export interface StaffPickupOrder {
  order_id: number;
  order_no: string;
  status: OrderStatus;
  buyer_name: string;
  /** Buyer phone for calling the parent/buyer (§8 item 11); null when not on file. */
  buyer_phone: string | null;
  shop_name: string | null;
  item_count: number;
  items: StaffPickupItem[];
  /** 'YYYY-MM-DD' */
  pickup_date: string | null;
  /** Buyer pressed "ฉันถึงแล้ว" (ISO timestamp). */
  buyer_arrived_at: string | null;
  /** Physically handed over by staff; the buyer still confirms receipt. */
  handed_over_at: string | null;
  unclaimed_at: string | null;
  postponed_count: number;
  completed_at: string | null;
}

export interface StaffListPickupOrdersOutput {
  /** 'YYYY-MM-DD' actually used by the server. */
  date: string;
  /** Ignores status/search filters. */
  counts: StaffPickupCounts;
  orders: StaffPickupOrder[];
}

// ---------------------------------------------------------------------------
// staff_pack_list(p_date)
// ---------------------------------------------------------------------------

export interface StaffPackListByProduct {
  product_id: number;
  product_name: string;
  shop_id: number | null;
  shop_name: string | null;
  total_qty: number;
  order_count: number;
  /** Qty already received into the pickup point (ready_for_pickup). */
  received_qty: number;
}

export interface StaffPackListByShop {
  shop_id: number | null;
  shop_name: string | null;
  total_qty: number;
}

export interface StaffPackListOutput {
  date: string;
  total_orders: number;
  by_product: StaffPackListByProduct[];
  by_shop: StaffPackListByShop[];
}

// ---------------------------------------------------------------------------
// staff_handover_order(p_order_id, p_code)
// ---------------------------------------------------------------------------

export interface StaffHandoverOrderOutput {
  ok: true;
  order_id: number;
  status: OrderStatus;
  handed_over_at: string;
  was_unclaimed: boolean;
  /** true when the same code was submitted again after a handover (nothing re-recorded). */
  already_handed_over: boolean;
}

/** Raw RPC result: a wrong code is returned, not raised. */
type StaffHandoverRpcResult =
  | StaffHandoverOrderOutput
  | { ok: false; error: 'CODE_MISMATCH'; attempts_left: number };

// ---------------------------------------------------------------------------
// staff_mark_unclaimed(p_order_ids) / staff_postpone_order(p_order_id, p_reason)
// ---------------------------------------------------------------------------

export type StaffSkipReason = 'NOT_FOUND' | 'WRONG_FULFILLMENT' | 'NOT_READY' | 'HANDED_OVER' | 'NOT_DUE' | 'BUSY' | 'ERROR';

export interface StaffMarkUnclaimedOutput {
  updated: number[];
  skipped: { order_id: number | null; reason: StaffSkipReason }[];
}

export interface StaffPostponeOrderOutput {
  order_id: number;
  /** 'YYYY-MM-DD' */
  from_date: string;
  /** 'YYYY-MM-DD' — new pickup date. */
  pickup_date: string;
  postponed_count: number;
}

// ---------------------------------------------------------------------------
// Thai labels (server skip reasons / wrapper)
// ---------------------------------------------------------------------------

export const STAFF_SKIP_REASON_LABEL: Record<StaffSkipReason, string> = {
  NOT_FOUND: 'ไม่พบออเดอร์',
  WRONG_FULFILLMENT: 'ไม่ใช่ออเดอร์รับที่โรงเรียน',
  NOT_READY: 'ออเดอร์ยังไม่ได้รับเข้าจุดรับ',
  HANDED_OVER: 'ส่งมอบสินค้าไปแล้ว',
  NOT_DUE: 'ยังไม่ถึงเวลาปิดรับของของวันนี้',
  BUSY: 'ออเดอร์กำลังถูกแก้ไขโดยผู้อื่น ลองใหม่อีกครั้ง',
  ERROR: 'เกิดข้อผิดพลาดกับออเดอร์นี้',
};

// ---------------------------------------------------------------------------
// Wrappers
// ---------------------------------------------------------------------------

export function staffListPickupOrders(input: StaffListPickupOrdersInput = {}): Promise<StaffListPickupOrdersOutput> {
  return callRpc<StaffListPickupOrdersOutput>('staff_list_pickup_orders', {
    p_date: input.p_date ?? null,
    p_status: input.p_status ?? null,
    p_search: input.p_search ?? null,
    p_limit: input.p_limit ?? 200,
    p_offset: input.p_offset ?? 0,
  });
}

export function staffPackList(p_date: string | null = null): Promise<StaffPackListOutput> {
  return callRpc<StaffPackListOutput>('staff_pack_list', { p_date });
}

/**
 * A wrong code is NOT raised by the RPC; it returns `{ok:false, error:'CODE_MISMATCH', attempts_left}`.
 * This wrapper turns it into `ApiError('CODE_MISMATCH', …, extra:{attempts_left})` so screens can
 * catch one code path. `HANDOVER_LOCKED` (5 wrong codes in 15 min) and other failures are raised by the RPC.
 */
export async function staffHandoverOrder(p_order_id: number, p_code: string): Promise<StaffHandoverOrderOutput> {
  const res = await callRpc<StaffHandoverRpcResult>('staff_handover_order', { p_order_id, p_code });
  if (!res.ok) {
    throw new ApiError('CODE_MISMATCH', ERROR_MESSAGES_TH.CODE_MISMATCH, null, { attempts_left: res.attempts_left });
  }
  return res;
}

export function staffMarkUnclaimed(p_order_ids: number[]): Promise<StaffMarkUnclaimedOutput> {
  return callRpc<StaffMarkUnclaimedOutput>('staff_mark_unclaimed', { p_order_ids });
}

export function staffPostponeOrder(p_order_id: number, p_reason: string | null = null): Promise<StaffPostponeOrderOutput> {
  return callRpc<StaffPostponeOrderOutput>('staff_postpone_order', { p_order_id, p_reason });
}
