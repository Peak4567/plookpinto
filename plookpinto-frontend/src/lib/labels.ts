/**
 * Shared Thai labels, colour classes and date/time formatters for V3 (supabase/DESIGN-V3.md E.2,
 * FE-1A). Pure module: no React, no native imports. Colour values are NativeWind text classes.
 */
import type { FulfillmentMethod, OrderStatus } from '../types/api';
import type { StaffSkipReason } from './api/staff';
import type { QcReason } from './api/qc';
import type { LegalDocType } from './api/legal';

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: 'รอชำระเงิน',
  paid: 'รอจัดส่ง',
  shipped: 'กำลังจัดส่ง',
  completed: 'สำเร็จ',
  cancelled: 'ยกเลิก',
  refunded: 'คืนเงินแล้ว',
  ready_for_pickup: 'พร้อมรับที่ประตู 7',
  picked_up: 'รับสินค้าแล้ว',
  unclaimed: 'ไม่ได้มารับ',
};

/**
 * F2: status label that depends on the fulfillment method. Pickup orders that are paid are being
 * prepared at the school (not "รอจัดส่ง"); ready_for_pickup reads as "พร้อมรับที่ประตู 7".
 * Pass `fulfillment_method` wherever it is available.
 */
export function orderStatusLabel(status: OrderStatus, fulfillment_method?: FulfillmentMethod | null): string {
  if (status === 'paid' && fulfillment_method === 'pickup') return 'กำลังเตรียมสินค้า';
  return ORDER_STATUS_LABEL[status];
}

export const ORDER_STATUS_COLOR: Record<OrderStatus, string> = {
  awaiting_payment: 'text-amber-600',
  paid: 'text-sky-600',
  shipped: 'text-sky-600',
  completed: 'text-[#5b8c4d]',
  cancelled: 'text-red-500',
  refunded: 'text-slate-500',
  ready_for_pickup: 'text-emerald-600',
  picked_up: 'text-[#5b8c4d]',
  unclaimed: 'text-orange-600',
};

/** F3: Thai text for every skip reason returned by `staff_mark_ready` / `staff_mark_unclaimed`. */
export const STAFF_SKIP_REASON_LABEL: Record<StaffSkipReason, string> = {
  NOT_FOUND: 'ไม่พบออเดอร์นี้',
  WRONG_FULFILLMENT: 'ไม่ใช่ออเดอร์รับที่โรงเรียน',
  NOT_PAID: 'ยังไม่ได้ชำระเงิน',
  NOT_TODAY: 'ไม่ใช่วันรับสินค้าของออเดอร์นี้',
  BUSY: 'ออเดอร์กำลังถูกอัปเดตโดยผู้ใช้อื่น กรุณาลองใหม่',
  ERROR: 'เกิดข้อผิดพลาดกับออเดอร์นี้',
  NOT_READY: 'ออเดอร์ยังไม่พร้อมรับ',
  NOT_DUE: 'ยังไม่ถึงกำหนดทำเครื่องหมายไม่มารับ',
};

/** F6: who confirmed a payment in the daily reconciliation view. */
export const CONFIRMED_BY_LABEL: Record<'slip_api' | 'admin', string> = {
  slip_api: 'ระบบตรวจสลิป',
  admin: 'แอดมิน',
};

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

export const LEGAL_DOC_LABEL: Record<LegalDocType, string> = {
  terms: 'ข้อกำหนดการใช้งาน',
  privacy: 'นโยบายความเป็นส่วนตัว',
  seller_mou: 'บันทึกข้อตกลง (MOU) ผู้ขาย',
};

// ---------------------------------------------------------------------------
// Date / time formatting (Asia/Bangkok, Buddhist era)
// ---------------------------------------------------------------------------
// Implemented by hand (no Intl / toLocaleString) because Hermes builds on Android may ship
// without full Thai locale data. All calendar fields are computed in Asia/Bangkok (UTC+7).

const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const TH_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];
const TH_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
const EMPTY = '—';

interface BkkParts {
  year: number; // Gregorian
  month: number; // 1..12
  day: number; // 1..31
  hour: number;
  minute: number;
}

/** Accepts `YYYY-MM-DD` (date only), `HH:MM[:SS]` (time only, returns date fields zero) or any
 * ISO-8601 timestamp (converted to Bangkok wall-clock time). Returns null when unparseable. */
function toBkkParts(value: string | null | undefined): BkkParts | null {
  if (!value) return null;
  const trimmed = value.trim();

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    return {
      year: Number(dateOnly[1]),
      month: Number(dateOnly[2]),
      day: Number(dateOnly[3]),
      hour: 0,
      minute: 0,
    };
  }

  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  const shifted = new Date(ms + BKK_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Long Thai date with Buddhist year, e.g. `พฤหัสบดีที่ 15 ตุลาคม 2569`. `—` when invalid. */
export function formatThaiDateLong(iso: string | null | undefined): string {
  const p = toBkkParts(iso);
  if (!p) return EMPTY;
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return `${TH_DAYS[dow]}ที่ ${p.day} ${TH_MONTHS[p.month - 1]} ${p.year + 543}`;
}

/** Short Thai date with 2-digit Buddhist year, e.g. `15 ต.ค. 69`. `—` when invalid. */
export function formatThaiDateShort(iso: string | null | undefined): string {
  const p = toBkkParts(iso);
  if (!p) return EMPTY;
  const beYear2 = (p.year + 543) % 100;
  return `${p.day} ${TH_MONTHS_SHORT[p.month - 1]} ${pad2(beYear2)}`;
}

/** `HH:MM` (24 h). Accepts `HH:MM[:SS]` as stored in system_settings, or an ISO timestamp
 * (shown in Bangkok time). `—` when invalid. */
export function formatTimeHM(value: string | null | undefined): string {
  if (!value) return EMPTY;
  const timeOnly = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
  if (timeOnly) return `${pad2(Number(timeOnly[1]))}:${timeOnly[2]}`;
  const p = toBkkParts(value);
  if (!p) return EMPTY;
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}
