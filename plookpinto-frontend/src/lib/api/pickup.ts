/**
 * Typed wrappers for school pickup (ประตู 7) buyer/admin RPCs and closed dates
 * (supabase/DESIGN-V3.md C.3 / C.6, FE-1A). Input keys are the SQL parameter names (`p_*`);
 * output types mirror the JSON keys exactly (snake_case). Dates are `'YYYY-MM-DD'`, times `'HH:MI'`.
 */
import { callRpc } from './core';

// ---------------------------------------------------------------------------
// C.6 Pickup preview / arrival / admin date change
// ---------------------------------------------------------------------------

/** `preview_pickup_date()` — an ESTIMATE computed at call time (no lock, no write). */
export interface PreviewPickupDateOutput {
  enabled: boolean;
  pickup_date: string | null;
  is_after_cutoff: boolean;
  order_cutoff_time: string;
  pickup_start_time: string;
  pickup_deadline_time: string;
  location: string;
  cap_remaining: number | null;
  is_estimate: true;
}

export interface MarkOrderArrivedInput {
  p_order_id: number;
}
export interface MarkOrderArrivedOutput {
  order_id: number;
  arrived_at: string;
}

export interface AdminSetPickupDateInput {
  p_order_id: number;
  p_date: string;
  /** ≥ 3 chars. */
  p_reason: string;
}
export interface AdminSetPickupDateOutput {
  order_id: number;
  pickup_date: string;
  pickup_code: string;
}

// ---------------------------------------------------------------------------
// C.3 Closed dates (weekends are NOT rows — derive from `fulfillment.weekends_closed`)
// ---------------------------------------------------------------------------

export interface ClosedDate {
  closed_date: string;
  reason: string;
}

export interface ListClosedDatesInput {
  p_from?: string | null;
  p_to?: string | null;
}
export type ListClosedDatesOutput = ClosedDate[];

export interface AdminSetClosedDateInput {
  p_date: string;
  /** 1..120 chars. */
  p_reason: string;
}
export interface AdminSetClosedDateOutput extends ClosedDate {
  /** C4: pickup orders already assigned to this date that were moved to the next open slot. */
  rescheduled_count: number;
  /** C4: orders that could not be moved (e.g. every later slot is full) — admin must set their date manually. */
  failed_count?: number;
}

export interface AdminRemoveClosedDateInput {
  p_date: string;
}
export interface AdminRemoveClosedDateOutput {
  removed: boolean;
}

// ---------------------------------------------------------------------------
// Wrappers
// ---------------------------------------------------------------------------

export function previewPickupDate(): Promise<PreviewPickupDateOutput> {
  return callRpc<PreviewPickupDateOutput>('preview_pickup_date', {});
}

export function markOrderArrived(input: MarkOrderArrivedInput): Promise<MarkOrderArrivedOutput> {
  return callRpc<MarkOrderArrivedOutput>('mark_order_arrived', { ...input });
}

export function adminSetPickupDate(input: AdminSetPickupDateInput): Promise<AdminSetPickupDateOutput> {
  return callRpc<AdminSetPickupDateOutput>('admin_set_pickup_date', { ...input });
}

export function listClosedDates(input: ListClosedDatesInput = {}): Promise<ListClosedDatesOutput> {
  return callRpc<ListClosedDatesOutput>('list_closed_dates', {
    p_from: input.p_from ?? null,
    p_to: input.p_to ?? null,
  });
}

export function adminSetClosedDate(input: AdminSetClosedDateInput): Promise<AdminSetClosedDateOutput> {
  return callRpc<AdminSetClosedDateOutput>('admin_set_closed_date', { ...input });
}

// ---------------------------------------------------------------------------
// C3 Unscheduled pickup orders (paid/ready_for_pickup with no pickup_date)
// ---------------------------------------------------------------------------

export interface UnscheduledPickupRow {
  order_id: number;
  buyer_name: string;
  total_amount: number;
  paid_at: string | null;
  created_at: string;
}
export type AdminListUnscheduledPickupsOutput = UnscheduledPickupRow[];

export function adminListUnscheduledPickups(): Promise<AdminListUnscheduledPickupsOutput> {
  return callRpc<AdminListUnscheduledPickupsOutput>('admin_list_unscheduled_pickups', {});
}

export function adminRemoveClosedDate(input: AdminRemoveClosedDateInput): Promise<AdminRemoveClosedDateOutput> {
  return callRpc<AdminRemoveClosedDateOutput>('admin_remove_closed_date', { ...input });
}
