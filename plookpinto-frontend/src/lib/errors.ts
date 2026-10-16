/**
 * Thai translations for every error CODE defined in supabase/DESIGN-V2.md section E (shared by
 * RPC errors — `error.message` from supabase-js — and Edge Function envelopes —
 * `{ok:false,error:{code,message}}`). See `src/lib/api/core.ts` for how `ApiError.code` gets
 * populated from either transport.
 */

export const ERROR_MESSAGES_TH: Record<string, string> = {
  // E.0 common
  NOT_AUTHENTICATED: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
  FORBIDDEN: 'คุณไม่มีสิทธิ์ทำรายการนี้',
  NOT_FOUND: 'ไม่พบข้อมูลที่ต้องการ',
  VALIDATION_ERROR: 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
  RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
  ACCOUNT_SUSPENDED: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
  MAINTENANCE_MODE: 'ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่ในอีกสักครู่',
  INTERNAL: 'เกิดข้อผิดพลาดบางอย่าง กรุณาลองใหม่อีกครั้ง',
  UPSTREAM_ERROR: 'ไม่สามารถเชื่อมต่อบริการภายนอกได้ กรุณาลองใหม่อีกครั้ง',

  // E.1 auth-flow
  REGISTRATION_CLOSED: 'ขณะนี้ระบบปิดรับการลงทะเบียนใหม่ชั่วคราว',
  USERNAME_INVALID: 'ชื่อผู้ใช้ไม่ถูกต้อง (ใช้ตัวอักษร ตัวเลข . _ - ได้ 3-30 ตัวอักษร)',
  USERNAME_TAKEN: 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว',
  EMAIL_INVALID: 'รูปแบบอีเมลไม่ถูกต้อง',
  EMAIL_TAKEN: 'อีเมลนี้ถูกใช้งานแล้ว',
  WEAK_PASSWORD: 'รหัสผ่านไม่ปลอดภัยเพียงพอ (ต้องมีอย่างน้อย 8 ตัวอักษร ไม่มีเว้นวรรค)',
  SIGNUP_BIND_EXPIRED: 'เซสชันยืนยันการลงทะเบียนหมดอายุ กรุณาลงทะเบียนใหม่',
  ALREADY_BOUND: 'เซสชันนี้ได้ยืนยันตัวตนไปแล้ว',
  INVALID_CREDENTIALS: 'ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง',
  EMAIL_NOT_CONFIRMED: 'อีเมลยังไม่ได้รับการยืนยัน',
  TOO_MANY_ATTEMPTS: 'ลองผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
  CHALLENGE_INVALID: 'คำขอยืนยันตัวตนไม่ถูกต้องหรือถูกใช้ไปแล้ว',
  CHALLENGE_EXPIRED: 'คำขอยืนยันตัวตนหมดอายุ กรุณาเริ่มใหม่',
  SESSION_MISMATCH: 'เซสชันไม่ตรงกับคำขอยืนยันตัวตน กรุณาลองใหม่',
  OTP_INVALID: 'รหัสไม่ถูกต้องหรือหมดอายุ',
  RECOVERY_UNAVAILABLE: 'ไม่สามารถกู้คืนรหัสผ่านได้ กรุณาติดต่อผู้ดูแลระบบ',

  // E.2 profile / settings
  CANNOT_SUSPEND_SELF: 'ไม่สามารถระงับบัญชีของตนเองได้',
  CANNOT_DEMOTE_SELF: 'ไม่สามารถลดสิทธิ์บัญชีของตนเองได้',
  INSUFFICIENT_BALANCE: 'ยอดเงินในกระเป๋าไม่เพียงพอ',

  // E.3 catalog / shop / stock
  SHOP_EXISTS: 'คุณมีร้านค้าอยู่แล้ว หรือกำลังรอการอนุมัติ',
  DOCUMENT_REQUIRED: 'กรุณาอัปโหลดเอกสารยืนยันตัวตนให้ครบถ้วน',
  INVALID_PATH: 'ไฟล์ที่อัปโหลดไม่ถูกต้อง กรุณาลองใหม่',
  STOCK_NEGATIVE: 'จำนวนสต็อกต้องไม่ติดลบ',
  SHOP_NOT_APPROVED: 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ',

  // E.4 orders / wallet / refunds / sales
  ADDRESS_REQUIRED: 'กรุณาเพิ่มที่อยู่สำหรับจัดส่งก่อนสั่งซื้อ',
  CART_EMPTY: 'ไม่มีสินค้าในตะกร้า',
  PRODUCT_UNAVAILABLE: 'มีสินค้าบางรายการไม่พร้อมจำหน่ายแล้ว',
  OUT_OF_STOCK: 'สินค้าในสต็อกไม่เพียงพอ',
  PROMO_INVALID: 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุ',
  PROMO_MIN_NOT_MET: 'ยอดสั่งซื้อไม่ถึงขั้นต่ำสำหรับใช้โค้ดนี้',
  PROMPTPAY_DISABLED: 'ระบบชำระเงินผ่านพร้อมเพย์ปิดใช้งานอยู่',
  CANNOT_BUY_OWN_PRODUCT: 'ไม่สามารถซื้อสินค้าของร้านตนเองได้',
  INVALID_STATE: 'ไม่สามารถทำรายการนี้ได้ในสถานะปัจจุบัน',
  REFUND_PENDING_EXISTS: 'มีคำขอคืนเงินที่รอดำเนินการอยู่แล้ว',
  AMOUNT_INVALID: 'จำนวนเงินไม่ถูกต้อง',
  RESTOCK_INVALID: 'จำนวนที่จะคืนสต็อกไม่ถูกต้อง',
  MANUAL_REF_REQUIRED: 'กรุณาระบุเลขอ้างอิงการโอนเงินคืน',

  // E.5 payments
  PROMPTPAY_NOT_CONFIGURED: 'ระบบยังไม่ได้ตั้งค่าการรับเงินผ่านพร้อมเพย์',
  ORDER_NOT_PAYABLE: 'คำสั่งซื้อนี้ไม่สามารถชำระเงินได้แล้ว',
  VERIFY_IN_PROGRESS: 'กำลังตรวจสอบสลิปอยู่ กรุณารอสักครู่',
  SLIP_UNREADABLE: 'ไม่สามารถอ่านข้อมูลจากสลิปได้ กรุณาถ่ายภาพให้ชัดเจนแล้วลองใหม่',
  SLIP_REUSED: 'สลิปนี้ถูกใช้ยืนยันการชำระเงินไปแล้ว',
  AMOUNT_MISMATCH: 'จำนวนเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ',
  RECEIVER_MISMATCH: 'ผู้รับเงินในสลิปไม่ตรงกับบัญชีร้าน',
  SLIP_TOO_OLD: 'สลิปนี้เก่าเกินไป กรุณาชำระเงินใหม่',
  LATE_PAYMENT_REVIEW: 'ชำระเงินล่าช้ากว่ากำหนด กำลังส่งให้ผู้ดูแลระบบตรวจสอบ',

  // E.7 shipping
  CARRIER_DISABLED: 'ผู้ให้บริการขนส่งนี้ปิดใช้งานอยู่',
  TRACKING_INVALID: 'หมายเลขพัสดุไม่ถูกต้อง',
  TRACKING_IN_USE: 'หมายเลขพัสดุนี้ถูกใช้กับคำสั่งซื้ออื่นแล้ว',

  // E.8 AI chat
  AI_NOT_CONFIGURED: 'ผู้ช่วย AI ยังไม่ได้รับการตั้งค่า',
  AI_DISABLED: 'ผู้ช่วย AI ปิดใช้งานอยู่ในขณะนี้',

  // V3 (supabase/DESIGN-V3.md C.0)
  CONSENT_REQUIRED: 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ',
  CONSENT_OUTDATED: 'เอกสารมีการอัปเดต กรุณาอ่านและยอมรับเวอร์ชันล่าสุด',
  CONTENT_TOO_LARGE: 'ไฟล์ใหญ่เกิน 200 KB',
  DELETION_PENDING: 'มีคำขอลบบัญชีที่รอดำเนินการอยู่แล้ว',
  DELETION_BLOCKED: 'ยังลบบัญชีไม่ได้ เพราะมีรายการที่ยังไม่เสร็จสิ้น',
  WALLET_NOT_EMPTY: 'ผู้ใช้ยังมียอดเงินคงเหลือในกระเป๋า ต้องจัดการยอดก่อนลบบัญชี',
  SHOP_ACTIVE: 'ผู้ใช้ยังมีร้านค้าที่เปิดอยู่หรือรออนุมัติ',
  ORDERS_PAUSED: 'ขณะนี้ปิดรับออเดอร์ใหม่ชั่วคราว',
  FULFILLMENT_DISABLED: 'วิธีรับสินค้านี้ยังไม่เปิดให้บริการ',
  PICKUP_FULL: 'ขณะนี้ไม่มีรอบรับสินค้าว่างในช่วงที่เปิดให้จอง',
  WRONG_FULFILLMENT: 'ออเดอร์นี้ไม่ใช่วิธีรับสินค้าแบบนี้',
  NOT_PICKUP_DAY: 'ยังไม่ถึงวันรับสินค้าของออเดอร์นี้',
  CODE_MISMATCH: 'รหัสรับของไม่ถูกต้อง',
  HANDOVER_LOCKED: 'ใส่รหัสผิดเกินกำหนด กรุณารอ 15 นาทีหรือให้แอดมินตรวจสอบ',
  COUPON_INVALID: 'ไม่พบคูปองนี้',
  COUPON_EXPIRED: 'คูปองหมดอายุแล้ว',
  COUPON_USED: 'คูปองนี้ถูกใช้ไปแล้ว',
  QC_PHOTO_REQUIRED: 'ต้องแนบรูปหลักฐาน 1–5 รูปเมื่อตีกลับสินค้า',
  QC_REASON_REQUIRED: 'กรุณาเลือกเหตุผลที่ตีกลับ',
  QC_QTY_INVALID: 'จำนวนไม่ถูกต้อง',
  DATE_INVALID: 'วันที่ไม่ถูกต้อง',
  TOKEN_INVALID: 'โทเคนแจ้งเตือนไม่ถูกต้อง',

  // Reviews & ratings (supabase/DESIGN-REVIEWS.md C / E)
  REVIEWS_DISABLED: 'ระบบรีวิวปิดอยู่ชั่วคราว',
  REVIEW_NOT_ELIGIBLE: 'รีวิวได้เฉพาะสินค้าในคำสั่งซื้อที่ได้รับแล้ว',
  REVIEW_WINDOW_CLOSED: 'เลยกำหนดเวลารีวิวแล้ว',
  REVIEW_EDIT_EXPIRED: 'แก้ไขรีวิวได้ภายใน 7 วันหลังรีวิว',
  REVIEW_NOT_FOUND: 'ไม่พบรีวิว',
  RATING_INVALID: 'กรุณาให้คะแนน 1–5 ดาว',

  // In-app inbox & announcements (supabase/DESIGN-NOTIFICATIONS.md D)
  AUDIENCE_INVALID: 'กลุ่มผู้รับไม่ถูกต้อง',
  RECIPIENTS_REQUIRED: 'กรุณาเลือกผู้รับอย่างน้อย 1 คน',
  ROUTE_INVALID: 'ลิงก์ในแอปไม่ถูกต้อง',
};

const DEFAULT_MESSAGE_TH = 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';

/** Minimal shape both transports normalize into (see `src/lib/api/core.ts`). */
export interface ApiErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

/**
 * Resolves the best Thai message for an error: known CODE -> ERROR_MESSAGES_TH, else the
 * server-provided Thai `details`/`message` (RPCs put the Thai text in `error.details`), else a
 * generic fallback. Never throws.
 */
export function toThaiMessage(err: unknown): string {
  if (!err) return DEFAULT_MESSAGE_TH;

  const e = err as ApiErrorLike & { error?: ApiErrorLike };
  const code = e.code ?? e.error?.code ?? (typeof e.message === 'string' ? e.message : null);

  if (code && ERROR_MESSAGES_TH[code]) return ERROR_MESSAGES_TH[code];

  const fallbackText = e.details ?? e.error?.message ?? (typeof e.message === 'string' ? e.message : null);
  if (fallbackText && fallbackText.trim() !== '') return fallbackText;

  return DEFAULT_MESSAGE_TH;
}
