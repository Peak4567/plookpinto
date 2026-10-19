/**
 * Typed wrappers for school pickup (ประตู 7) buyer/admin RPCs and closed dates
 * (docs/PORT-V3-PLAN.md §3.2, BE-1 `supabase/migrations/20261018000200_pickup_core.sql`).
 * Argument names are the SQL parameter names (`p_*`); shared output types live in `types/api.ts`.
 * Dates are `'YYYY-MM-DD'` (Asia/Bangkok), times `'HH:MI'`.
 */
import { callRpc } from './core';
import type { MarkArrivedOutput, OrderPickup, PickupPreview } from '../../types/api';

// ---------------------------------------------------------------------------
// Buyer
// ---------------------------------------------------------------------------

/** `preview_pickup_date()` — ESTIMATE for the current cart (no lock, no write). */
export function previewPickupDate(): Promise<PickupPreview> {
  return callRpc<PickupPreview>('preview_pickup_date', {});
}

/** `get_order_pickup(p_order_id)` — buyer/admin see `pickup_code`; others get null. */
export function getOrderPickup(orderId: number): Promise<OrderPickup> {
  return callRpc<OrderPickup>('get_order_pickup', { p_order_id: orderId });
}

/** `mark_order_arrived(p_order_id)` — buyer says "ฉันถึงแล้ว" (idempotent on the server). */
export function markOrderArrived(orderId: number): Promise<MarkArrivedOutput> {
  return callRpc<MarkArrivedOutput>('mark_order_arrived', { p_order_id: orderId });
}

// ---------------------------------------------------------------------------
// Admin: pickup date of an order
// ---------------------------------------------------------------------------

export interface AdminSetPickupDateOutput {
  order_id: number;
  pickup_date: string;
  pickup_code: string;
  status: string;
}

/** `admin_set_pickup_date(p_order_id, p_date, p_reason)` — issues a new code; reason ≥ 3 chars. */
export function adminSetPickupDate(orderId: number, date: string, reason: string): Promise<AdminSetPickupDateOutput> {
  return callRpc<AdminSetPickupDateOutput>('admin_set_pickup_date', {
    p_order_id: orderId,
    p_date: date,
    p_reason: reason,
  });
}

export interface UnscheduledPickupRow {
  order_id: number;
  order_no: string;
  seller_username: string | null;
  status: string;
  total_amount: string | number;
  created_at: string;
  paid_at: string | null;
}

/** `admin_list_unscheduled_pickups()` — school orders with no pickup_date yet. */
export function adminListUnscheduledPickups(): Promise<UnscheduledPickupRow[]> {
  return callRpc<UnscheduledPickupRow[]>('admin_list_unscheduled_pickups', {});
}

// ---------------------------------------------------------------------------
// Closed dates (weekends are NOT rows; derive them from `fulfillment.weekends_closed`)
// ---------------------------------------------------------------------------

export interface ClosedDate {
  closed_date: string;
  reason: string;
}

/** `list_closed_dates(p_from, p_to)` — anon-callable. Null bounds = unbounded. */
export function listClosedDates(opts: { from?: string | null; to?: string | null } = {}): Promise<ClosedDate[]> {
  return callRpc<ClosedDate[]>('list_closed_dates', {
    p_from: opts.from ?? null,
    p_to: opts.to ?? null,
  });
}

export interface AdminSetClosedDateOutput extends ClosedDate {
  /** Orders already assigned to this date that were moved to the next open slot. */
  rescheduled_count: number;
  /** Orders that could not be moved (every later slot full) — admin must set their date manually. */
  failed_count: number;
}

/** `admin_set_closed_date(p_date, p_reason)`; reason 1..120 chars. */
export function adminSetClosedDate(date: string, reason: string): Promise<AdminSetClosedDateOutput> {
  return callRpc<AdminSetClosedDateOutput>('admin_set_closed_date', { p_date: date, p_reason: reason });
}

/** `admin_remove_closed_date(p_date)`. */
export function adminRemoveClosedDate(date: string): Promise<{ removed: boolean }> {
  return callRpc<{ removed: boolean }>('admin_remove_closed_date', { p_date: date });
}

// ---------------------------------------------------------------------------
// Admin: system settings writer (BE-7, being written by another agent)
// ---------------------------------------------------------------------------

/**
 * `admin_update_system_settings(p_settings jsonb)` — partial update of `system_settings`.
 * ASSUMPTION: the param is named `p_settings` and takes a JSON object of column → value.
 * Until BE-7 lands the RPC may not exist; callers must handle the rejection.
 */
export function adminUpdateSystemSettings(patch: Record<string, unknown>): Promise<unknown> {
  return callRpc<unknown>('admin_update_system_settings', { p_settings: patch });
}
