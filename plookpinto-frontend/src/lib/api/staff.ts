/**
 * Typed wrappers for on-site staff pickup operations (supabase/DESIGN-V3.md C.8, FE-1A).
 * All functions require `staff` or `admin` level on the server. Input keys are the SQL parameter
 * names (`p_*`); output types mirror the JSON keys exactly (snake_case). Staff see the buyer's
 * first/last name only (no phone, no address).
 */
import { ApiError, callRpc } from './core';
import { ERROR_MESSAGES_TH } from '../errors';

/** Pickup-only order statuses shown to staff. */
export type StaffPickupStatus = 'paid' | 'ready_for_pickup' | 'picked_up' | 'unclaimed';

// ---------------------------------------------------------------------------
// staff_list_pickup_orders
// ---------------------------------------------------------------------------

export interface StaffListPickupOrdersInput {
  /** default = Bangkok today. */
  p_date?: string | null;
  p_status?: StaffPickupStatus | null;
  /** ≤ 50 chars: exact pickup_code, order_no (ilike) or buyer first/last name (ilike). */
  p_search?: string | null;
  p_limit?: number;
  p_offset?: number;
}
export interface StaffPickupCounts {
  total: number;
  paid: number;
  ready_for_pickup: number;
  picked_up: number;
  unclaimed: number;
  arrived: number;
}
export interface StaffPickupItem {
  product_name: string;
  qty: number;
  shop_name: string | null;
}
export interface StaffPickupOrder {
  order_id: number;
  order_no: string;
  /** C2: `pickup_code` is intentionally NOT returned to staff (buyer shows it; staff types it in handover). */
  status: StaffPickupStatus;
  buyer_name: string;
  item_count: number;
  items: StaffPickupItem[];
  arrived_at: string | null;
  ready_at: string | null;
  picked_up_at: string | null;
  unclaimed_at: string | null;
  postponed_count: number;
  pickup_date: string;
  /** picked_up with `unclaimed_at` set. */
  is_late_pickup: boolean;
}
export interface StaffListPickupOrdersOutput {
  date: string;
  /** Ignores status/search filters. */
  counts: StaffPickupCounts;
  orders: StaffPickupOrder[];
}

// ---------------------------------------------------------------------------
// staff_pack_list
// ---------------------------------------------------------------------------

export interface StaffPackListInput {
  p_date?: string | null;
}
export interface StaffPackListByProduct {
  product_id: number;
  product_name: string;
  shop_id: number | null;
  shop_name: string | null;
  total_qty: number;
  order_count: number;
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
// staff_mark_ready
// ---------------------------------------------------------------------------

/** F3: every skip reason returned by `staff_mark_ready` / `staff_mark_unclaimed`. Thai labels: `STAFF_SKIP_REASON_LABEL` in `src/lib/labels.ts`. */
export type StaffSkipReason =
  | 'NOT_FOUND'
  | 'WRONG_FULFILLMENT'
  | 'NOT_PAID'
  | 'NOT_TODAY'
  | 'BUSY'
  | 'ERROR'
  | 'NOT_READY'
  | 'NOT_DUE';
export type StaffMarkReadySkipReason = StaffSkipReason;

export interface StaffMarkReadyInput {
  /** 1..100 ids. */
  p_order_ids: number[];
}
export interface StaffMarkReadyOutput {
  updated: number[];
  /** F3: `order_id` may be null when the skip is not tied to a single order. */
  skipped: { order_id: number | null; reason: StaffSkipReason }[];
}

// ---------------------------------------------------------------------------
// staff_handover_order
// ---------------------------------------------------------------------------

export interface StaffHandoverOrderInput {
  p_order_id: number;
  /** 4 digits typed by staff from the buyer's code. */
  p_code: string;
}
export interface StaffHandoverOrderOutput {
  order_id: number;
  picked_up_at: string;
  /** picked_up_at − arrived_at in seconds, or null when arrived_at is not set. */
  handover_seconds: number | null;
  was_unclaimed: boolean;
}
/** C1 raw RPC result: success carries `ok: true`; a wrong code returns `ok: false` (not raised). */
export type StaffHandoverOrderRpcResult =
  | (StaffHandoverOrderOutput & { ok: true })
  | { ok: false; error: 'CODE_MISMATCH'; attempts_left: number };

// ---------------------------------------------------------------------------
// staff_mark_unclaimed
// ---------------------------------------------------------------------------

export interface StaffMarkUnclaimedInput {
  /** 1..100 ids. */
  p_order_ids: number[];
}
export interface StaffMarkUnclaimedOutput {
  updated: number[];
  /** F3: `order_id` may be null; reasons use the same set as `StaffSkipReason`. */
  skipped: { order_id: number | null; reason: StaffSkipReason }[];
}

// ---------------------------------------------------------------------------
// staff_postpone_order
// ---------------------------------------------------------------------------

export interface StaffPostponeOrderInput {
  p_order_id: number;
  p_reason?: string | null;
}
export interface StaffPostponeOrderOutput {
  order_id: number;
  pickup_date: string;
  pickup_code: string;
}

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

export function staffPackList(input: StaffPackListInput = {}): Promise<StaffPackListOutput> {
  return callRpc<StaffPackListOutput>('staff_pack_list', { p_date: input.p_date ?? null });
}

export function staffMarkReady(input: StaffMarkReadyInput): Promise<StaffMarkReadyOutput> {
  return callRpc<StaffMarkReadyOutput>('staff_mark_ready', { p_order_ids: input.p_order_ids });
}

/**
 * C1: a wrong code is NOT raised by the RPC (it returns `{ok:false, error:'CODE_MISMATCH', attempts_left}`).
 * This wrapper converts it into `ApiError('CODE_MISMATCH', …, extra:{attempts_left})` so screens keep
 * catching CODE_MISMATCH and can show "เหลือ N ครั้ง". `HANDOVER_LOCKED` (5 failures / 15 min) is raised by the RPC.
 */
export async function staffHandoverOrder(input: StaffHandoverOrderInput): Promise<StaffHandoverOrderOutput> {
  const res = await callRpc<StaffHandoverOrderRpcResult>('staff_handover_order', { ...input });
  if (!res.ok) {
    throw new ApiError(
      'CODE_MISMATCH',
      ERROR_MESSAGES_TH.CODE_MISMATCH,
      null,
      { attempts_left: res.attempts_left }
    );
  }
  const { ok: _ok, ...output } = res;
  return output;
}

export function staffMarkUnclaimed(input: StaffMarkUnclaimedInput): Promise<StaffMarkUnclaimedOutput> {
  return callRpc<StaffMarkUnclaimedOutput>('staff_mark_unclaimed', { p_order_ids: input.p_order_ids });
}

export function staffPostponeOrder(input: StaffPostponeOrderInput): Promise<StaffPostponeOrderOutput> {
  return callRpc<StaffPostponeOrderOutput>('staff_postpone_order', {
    p_order_id: input.p_order_id,
    p_reason: input.p_reason ?? null,
  });
}
