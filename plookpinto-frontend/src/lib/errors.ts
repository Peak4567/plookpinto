/**
 * Thai messages for error CODEs (AUTH-MIGRATION-DESIGN §C.1/§D; V2 `src/lib/errors.ts` subset).
 * Covers the common codes plus the auth-flow, trusted-device, step-up and email-change codes.
 * Both transports (RPC and Edge) normalise into `ApiError.code`; see `src/lib/api/core.ts`.
 */

export const ERROR_MESSAGES_TH: Record<string, string> = {
  // common
  NOT_AUTHENTICATED: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
  FORBIDDEN: 'คุณไม่มีสิทธิ์ทำรายการนี้',
  NOT_FOUND: 'ไม่พบข้อมูลที่ต้องการ',
  VALIDATION_ERROR: 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
  RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
  ACCOUNT_SUSPENDED: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
  MAINTENANCE_MODE: 'ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่ในอีกสักครู่',
  INTERNAL: 'เกิดข้อผิดพลาดบางอย่าง กรุณาลองใหม่อีกครั้ง',
  UPSTREAM_ERROR: 'ไม่สามารถเชื่อมต่อบริการภายนอกได้ กรุณาลองใหม่อีกครั้ง',

  // auth-flow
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

  // trusted device, step-up, email change (§K)
  STEP_UP_REQUIRED: 'ต้องยืนยันตัวตนด้วยรหัส OTP อีกครั้งก่อนทำรายการนี้',
  DEVICE_NOT_FOUND: 'ไม่พบอุปกรณ์ที่เชื่อถือนี้ หรือถูกยกเลิกไปแล้ว',
  EMAIL_UNCHANGED: 'อีเมลใหม่ต้องไม่ซ้ำกับอีเมลเดิม',
};

const DEFAULT_MESSAGE_TH = 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';

/** Minimal shape both transports normalise into (`ApiError` in `src/lib/api/core.ts`). */
export interface ApiErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

/**
 * Best Thai message for an error: known CODE -> ERROR_MESSAGES_TH, else the server-provided Thai
 * text (`details`/`message`), else a generic fallback. Never throws.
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

/** True when a failed call says the action needs a fresh OTP step-up (§K Q6). The app then runs
 * `authStepUpStart` / `authStepUpComplete` and retries the original call once. */
export function isStepUpRequired(err: unknown): boolean {
  const e = err as ApiErrorLike | null;
  return !!e && e.code === 'STEP_UP_REQUIRED';
}
