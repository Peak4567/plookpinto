/**
 * Typed wrapper for the admin KRI dashboard RPC `admin_kri_dashboard(p_from, p_to, p_group)`
 * (supabase/migrations/20261018001300_kri_tracking.sql, PORT-V3-PLAN §3.10).
 * Dates are `'YYYY-MM-DD'` (Asia/Bangkok). Every rate / average may be `null` (no data, never 0-divided).
 */
import { callRpc } from './core';

export type KriGroup = 'day' | 'week';

export interface KriDashboardInput {
  p_from: string;
  p_to: string;
  p_group: KriGroup;
}

export interface KriHandover {
  /** Seconds between buyer "arrived" and staff handover (school orders). */
  avg_seconds: number | null;
  median_seconds: number | null;
  samples: number;
  target_seconds: number;
  meets_target: boolean | null;
}

export interface KriUnclaimed {
  unclaimed: number;
  handled: number;
  /** Fraction 0..1. */
  rate: number | null;
  /** Fraction 0..1 (0.05 = 5%). */
  target_rate: number;
  meets_target: boolean | null;
}

export interface KriQcShop {
  shop_id: number | null;
  shop_name: string | null;
  accepted_qty: number;
  rejected_qty: number;
  /** Fraction 0..1. */
  reject_rate: number | null;
  records: number;
}

export interface KriQc {
  accepted_qty: number;
  rejected_qty: number;
  /** Fraction 0..1. */
  reject_rate: number | null;
  by_shop: KriQcShop[];
}

export interface KriSeriesPoint {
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

export function adminKriDashboard(input: KriDashboardInput): Promise<AdminKriDashboardOutput> {
  return callRpc<AdminKriDashboardOutput>('admin_kri_dashboard', { ...input });
}
