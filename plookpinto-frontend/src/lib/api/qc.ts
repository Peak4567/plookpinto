/**
 * Typed wrappers for goods receipt / QC (ตรวจรับสินค้า) RPCs (migration `20261018001000_qc.sql`, V3 C.9).
 * Input keys are the SQL parameter names (`p_*`); output types mirror the JSON keys exactly
 * (snake_case). Photo paths are private-docs objects under `<auth.uid()>/qc/`.
 */
import { callRpc } from './core';

/** Rejection reasons (`qc_records.reason` CHECK). */
export const QC_REASONS = [
  'bruised',
  'rotten',
  'wrong_spec',
  'short_weight',
  'bad_temperature',
  'packaging',
  'expired',
  'other',
] as const;
export type QcReason = (typeof QC_REASONS)[number];

export const QC_REASON_LABEL: Record<QcReason, string> = {
  bruised: 'ช้ำ',
  rotten: 'เน่าเสีย',
  wrong_spec: 'สเปกไม่ตรง',
  short_weight: 'ปริมาณไม่ครบ',
  bad_temperature: 'อุณหภูมิไม่ผ่าน',
  packaging: 'บรรจุภัณฑ์เสียหาย',
  expired: 'หมดอายุ',
  other: 'อื่น ๆ',
};

// ---------------------------------------------------------------------------
// staff_search_products
// ---------------------------------------------------------------------------

export interface StaffSearchProductsInput {
  p_query?: string | null;
  /** 1..50, default 20. */
  p_limit?: number;
}
export interface QcProductRow {
  id: number;
  name: string;
  stock: number;
  status: string | null;
  image_url: string | null;
  shop_id: number | null;
  shop_name: string | null;
}
export type StaffSearchProductsOutput = QcProductRow[];

// ---------------------------------------------------------------------------
// list_qc_criteria / admin_upsert_qc_criteria
// ---------------------------------------------------------------------------

export interface QcCriterion {
  id: number;
  category: string;
  title: string;
  description: string | null;
  example_image_url: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface ListQcCriteriaInput {
  /** Honoured for admin only. */
  p_include_inactive?: boolean;
}
export type ListQcCriteriaOutput = QcCriterion[];

export interface AdminUpsertQcCriteriaInput {
  /** null/omitted = create. */
  p_id?: number | null;
  p_category: string;
  p_title: string;
  p_description?: string | null;
  /** null or `https://…/storage/v1/object/public/public-media/…`. */
  p_example_image_url?: string | null;
  p_sort_order?: number;
  p_is_active?: boolean;
}
export interface AdminUpsertQcCriteriaOutput {
  id: number;
}

// ---------------------------------------------------------------------------
// staff_record_qc
// ---------------------------------------------------------------------------

export interface StaffRecordQcInput {
  p_product_id: number;
  /** 0..100000 each, sum > 0. */
  p_accepted_qty: number;
  p_rejected_qty: number;
  /** Required when rejected > 0. */
  p_reason?: QcReason | null;
  p_note?: string | null;
  /** 1–5 paths when rejected > 0; each must start with `<auth.uid()>/qc/`. */
  p_photo_paths?: string[];
  p_criteria_id?: number | null;
  /** C5: client-generated uuid per form. Replays with the same id return the original result
   * (`replayed: true`) and never touch stock again. */
  p_client_request_id?: string | null;
}
export interface StaffRecordQcOutput {
  /** bigint in the database, safe as a JS number here. */
  qc_id: number;
  product_id: number;
  shop_id: number | null;
  stock_before: number;
  stock_after: number;
  stock_deducted: number;
  shortfall_qty: number;
  warning: string | null;
  /** C5: true when this response is a replay of an earlier request with the same client_request_id. */
  replayed?: boolean;
}

// ---------------------------------------------------------------------------
// staff_list_qc_records / admin_list_qc_records
// ---------------------------------------------------------------------------

export interface StaffListQcRecordsInput {
  /** default = last 7 days. */
  p_from?: string | null;
  p_to?: string | null;
  p_limit?: number;
  p_offset?: number;
}
export interface QcRecordRow {
  id: number;
  product_id: number;
  product_name: string;
  shop_id: number | null;
  shop_name: string | null;
  accepted_qty: number;
  rejected_qty: number;
  reason: QcReason | null;
  note: string | null;
  photo_paths: string[];
  stock_deducted: number;
  shortfall_qty: number;
  recorded_by_name: string | null;
  recorded_at: string;
}
export type StaffListQcRecordsOutput = QcRecordRow[];

export interface AdminListQcRecordsInput {
  /** range ≤ 366 days. */
  p_from: string;
  p_to: string;
  p_shop_id?: number | null;
  p_only_shortfall?: boolean;
  p_limit?: number;
  p_offset?: number;
}
export interface AdminQcRecordRow extends QcRecordRow {
  shortfall_ack_at: string | null;
  shortfall_note: string | null;
  criteria_title: string | null;
}
export type AdminListQcRecordsOutput = AdminQcRecordRow[];

// ---------------------------------------------------------------------------
// admin_ack_qc_shortfall / admin_qc_shop_stats
// ---------------------------------------------------------------------------

export interface AdminAckQcShortfallInput {
  /** bigint in the database. */
  p_qc_id: number;
  /** ≥ 3 chars. */
  p_note: string;
}
export interface AdminAckQcShortfallOutput {
  qc_id: number;
  shortfall_ack_at: string;
}

export interface AdminQcShopStatsInput {
  p_from: string;
  p_to: string;
}
export interface AdminQcShopStatRow {
  shop_id: number;
  shop_name: string;
  records: number;
  accepted_qty: number;
  rejected_qty: number;
  /** rejected ÷ (accepted + rejected), 4 decimals; null when denominator is 0. */
  reject_rate: number | null;
  shortfall_qty: number;
  /** Most frequent reason code, or null. */
  top_reason: string | null;
}
export type AdminQcShopStatsOutput = AdminQcShopStatRow[];

// ---------------------------------------------------------------------------
// Wrappers
// ---------------------------------------------------------------------------

export function staffSearchProducts(input: StaffSearchProductsInput = {}): Promise<StaffSearchProductsOutput> {
  return callRpc<StaffSearchProductsOutput>('staff_search_products', {
    p_query: input.p_query ?? null,
    p_limit: input.p_limit ?? 20,
  });
}

export function listQcCriteria(input: ListQcCriteriaInput = {}): Promise<ListQcCriteriaOutput> {
  return callRpc<ListQcCriteriaOutput>('list_qc_criteria', {
    p_include_inactive: input.p_include_inactive ?? false,
  });
}

export function adminUpsertQcCriteria(input: AdminUpsertQcCriteriaInput): Promise<AdminUpsertQcCriteriaOutput> {
  return callRpc<AdminUpsertQcCriteriaOutput>('admin_upsert_qc_criteria', {
    p_id: input.p_id ?? null,
    p_category: input.p_category,
    p_title: input.p_title,
    p_description: input.p_description ?? null,
    p_example_image_url: input.p_example_image_url ?? null,
    p_sort_order: input.p_sort_order ?? 0,
    p_is_active: input.p_is_active ?? true,
  });
}

export function staffRecordQc(input: StaffRecordQcInput): Promise<StaffRecordQcOutput> {
  return callRpc<StaffRecordQcOutput>('staff_record_qc', {
    p_product_id: input.p_product_id,
    p_accepted_qty: input.p_accepted_qty,
    p_rejected_qty: input.p_rejected_qty,
    p_reason: input.p_reason ?? null,
    p_note: input.p_note ?? null,
    p_photo_paths: input.p_photo_paths ?? [],
    p_criteria_id: input.p_criteria_id ?? null,
    p_client_request_id: input.p_client_request_id ?? null,
  });
}

export function staffListQcRecords(input: StaffListQcRecordsInput = {}): Promise<StaffListQcRecordsOutput> {
  return callRpc<StaffListQcRecordsOutput>('staff_list_qc_records', {
    p_from: input.p_from ?? null,
    p_to: input.p_to ?? null,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}

export function adminListQcRecords(input: AdminListQcRecordsInput): Promise<AdminListQcRecordsOutput> {
  return callRpc<AdminListQcRecordsOutput>('admin_list_qc_records', {
    p_from: input.p_from,
    p_to: input.p_to,
    p_shop_id: input.p_shop_id ?? null,
    p_only_shortfall: input.p_only_shortfall ?? false,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}

export function adminAckQcShortfall(input: AdminAckQcShortfallInput): Promise<AdminAckQcShortfallOutput> {
  return callRpc<AdminAckQcShortfallOutput>('admin_ack_qc_shortfall', { ...input });
}

export function adminQcShopStats(input: AdminQcShopStatsInput): Promise<AdminQcShopStatsOutput> {
  return callRpc<AdminQcShopStatsOutput>('admin_qc_shop_stats', { ...input });
}
