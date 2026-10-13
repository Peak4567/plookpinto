/**
 * Typed wrappers for admin finance and operations KPI RPCs (supabase/DESIGN-V3.md C.10, FE-1A).
 * All functions are admin-only. Input keys are the SQL parameter names (`p_*`); output types
 * mirror the JSON keys exactly (snake_case). Dates are `'YYYY-MM-DD'` (Asia/Bangkok).
 */
import { callRpc } from './core';

// ---------------------------------------------------------------------------
// admin_get_daily_payments
// ---------------------------------------------------------------------------

export interface AdminGetDailyPaymentsInput {
  /** Not in the future (`DATE_INVALID`). */
  p_date: string;
}

export interface DailyPaymentReconciliation {
  id: number;
  bank_total: number;
  system_total: number;
  system_count: number;
  diff: number;
  note: string | null;
  recorded_by_username: string | null;
  updated_at: string;
}

export interface DailyPaymentRow {
  id: string;
  purpose: 'order' | 'wallet_topup';
  order_id: number | null;
  order_no: string | null;
  user: { id: number; username: string };
  amount: number;
  paid_at: string;
  /** F6: who confirmed the payment. 'slip_api' = automatic slip verification, 'admin' = manual. Thai: CONFIRMED_BY_LABEL in labels.ts. */
  confirmed_by: 'slip_api' | 'admin' | null;
  slip_trans_ref: string | null;
}

export interface AdminGetDailyPaymentsOutput {
  date: string;
  system_total: number;
  system_count: number;
  by_purpose: {
    order: { total: number; count: number };
    wallet_topup: { total: number; count: number };
  };
  /** Information only: approved manual_transfer refunds decided that Bangkok day. */
  manual_refund_total: number;
  payments: DailyPaymentRow[];
  reconciliation: DailyPaymentReconciliation | null;
}

// ---------------------------------------------------------------------------
// admin_save_reconciliation / admin_list_reconciliations
// ---------------------------------------------------------------------------

export interface AdminSaveReconciliationInput {
  p_date: string;
  /** 0..100000000 — bank statement INFLOW total typed by admin. */
  p_bank_total: number;
  /** ≤ 1000 chars. */
  p_note?: string | null;
}
export interface AdminSaveReconciliationOutput {
  recon_date: string;
  system_total: number;
  system_count: number;
  bank_total: number;
  /** bank_total − system_total. */
  diff: number;
  /** true when diff = 0. */
  matched: boolean;
}

export interface AdminListReconciliationsInput {
  /** range ≤ 366 days. */
  p_from: string;
  p_to: string;
}
export interface ReconciliationRow {
  recon_date: string;
  system_total: number;
  system_count: number;
  bank_total: number;
  diff: number;
  note: string | null;
  recorded_by_username: string | null;
  updated_at: string;
}
export type AdminListReconciliationsOutput = ReconciliationRow[];

// ---------------------------------------------------------------------------
// admin_kri_dashboard
// ---------------------------------------------------------------------------

export type KriGroup = 'day' | 'week';

export interface AdminKriDashboardInput {
  p_from: string;
  p_to: string;
  /** default 'day'. */
  p_group?: KriGroup;
}
export interface KriHandover {
  /** null when there is no data. Seconds rounded to integers. */
  avg_seconds: number | null;
  median_seconds: number | null;
  samples: number;
  target_seconds: number;
  /** avg_seconds ≤ target; null when there is no data. */
  meets_target: boolean | null;
}
export interface KriUnclaimed {
  unclaimed: number;
  handled: number;
  /** Fraction 0..1, 4 decimals; null when there is no data. */
  rate: number | null;
  target_rate: number;
  /** rate < target; null when there is no data. */
  meets_target: boolean | null;
}
export interface KriQcShop {
  /** null when the record has no shop. */
  shop_id: number | null;
  shop_name: string;
  accepted_qty: number;
  rejected_qty: number;
  reject_rate: number | null;
  records: number;
}
export interface KriQc {
  accepted_qty: number;
  rejected_qty: number;
  reject_rate: number | null;
  by_shop: KriQcShop[];
}
export interface KriSeriesPoint {
  /** The day, or the Monday of the week for `group='week'`. */
  period: string;
  handover_avg_seconds: number | null;
  handover_samples: number;
  unclaimed: number;
  handled: number;
  unclaimed_rate: number | null;
  qc_accepted: number;
  qc_rejected: number;
  qc_reject_rate: number | null;
}
export interface AdminKriDashboardOutput {
  range: { from: string; to: string; group: KriGroup };
  handover: KriHandover;
  unclaimed: KriUnclaimed;
  qc: KriQc;
  series: KriSeriesPoint[];
}

// ---------------------------------------------------------------------------
// Wrappers
// ---------------------------------------------------------------------------

export function adminGetDailyPayments(input: AdminGetDailyPaymentsInput): Promise<AdminGetDailyPaymentsOutput> {
  return callRpc<AdminGetDailyPaymentsOutput>('admin_get_daily_payments', { ...input });
}

export function adminSaveReconciliation(input: AdminSaveReconciliationInput): Promise<AdminSaveReconciliationOutput> {
  return callRpc<AdminSaveReconciliationOutput>('admin_save_reconciliation', {
    p_date: input.p_date,
    p_bank_total: input.p_bank_total,
    p_note: input.p_note ?? null,
  });
}

export function adminListReconciliations(
  input: AdminListReconciliationsInput
): Promise<AdminListReconciliationsOutput> {
  return callRpc<AdminListReconciliationsOutput>('admin_list_reconciliations', { ...input });
}

export function adminKriDashboard(input: AdminKriDashboardInput): Promise<AdminKriDashboardOutput> {
  return callRpc<AdminKriDashboardOutput>('admin_kri_dashboard', {
    p_from: input.p_from,
    p_to: input.p_to,
    p_group: input.p_group ?? 'day',
  });
}
