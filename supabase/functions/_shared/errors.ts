// _shared/errors.ts
// Owner: BE-1
//
// AppError: ข้อผิดพลาดที่ตั้งใจ (business/validation) ที่ handler() ใน http.ts
// จะแปลงเป็น envelope {ok:false, error:{code, message}} ตาม DESIGN-V2.md E.0
// MESSAGES_TH: ข้อความไทย default ต่อ error code (ใช้เมื่อผู้เรียกไม่ได้ส่ง
// message_th เอง)

export class AppError extends Error {
  code: string;
  status: number;
  messageTh: string;
  extra?: Record<string, unknown>;

  constructor(
    code: string,
    status: number,
    messageTh: string,
    extra?: Record<string, unknown>,
  ) {
    super(code);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.messageTh = messageTh;
    this.extra = extra;
  }
}

// ข้อความไทย default ต่อ error code ที่ใช้ร่วมกันหลายฟังก์ชัน (E.0)
export const MESSAGES_TH: Record<string, string> = {
  NOT_AUTHENTICATED: "กรุณาเข้าสู่ระบบ",
  FORBIDDEN: "คุณไม่มีสิทธิ์ทำรายการนี้",
  NOT_FOUND: "ไม่พบข้อมูลที่ต้องการ",
  VALIDATION_ERROR: "ข้อมูลไม่ถูกต้อง",
  RATE_LIMITED: "ทำรายการถี่เกินไป กรุณารอสักครู่",
  ACCOUNT_SUSPENDED: "บัญชีนี้ถูกระงับการใช้งาน",
  MAINTENANCE_MODE: "ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่อีกครั้ง",
  INTERNAL: "เกิดข้อผิดพลาดบางอย่าง กรุณาลองใหม่อีกครั้ง",
  UPSTREAM_ERROR: "ระบบภายนอกขัดข้อง กรุณาลองใหม่อีกครั้ง",
  REGISTRATION_CLOSED: "ขณะนี้ปิดรับสมัครสมาชิกใหม่",
  USERNAME_INVALID: "ชื่อผู้ใช้ไม่ถูกต้อง (ใช้ตัวอักษร a-z, A-Z, 0-9, _ . - ได้ 3-30 ตัว)",
  USERNAME_TAKEN: "ชื่อผู้ใช้นี้มีคนใช้แล้ว",
  EMAIL_INVALID: "รูปแบบอีเมลไม่ถูกต้อง",
  EMAIL_TAKEN: "อีเมลนี้มีคนใช้แล้ว",
  WEAK_PASSWORD: "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร และไม่มีเว้นวรรค",
  INVALID_CREDENTIALS: "ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง",
  TOO_MANY_ATTEMPTS: "พยายามเข้าสู่ระบบผิดหลายครั้ง กรุณารอสักครู่",
  EMAIL_NOT_CONFIRMED: "กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ",
  CHALLENGE_INVALID: "คำขอนี้ไม่ถูกต้องหรือถูกใช้ไปแล้ว",
  CHALLENGE_EXPIRED: "คำขอนี้หมดอายุแล้ว กรุณาเริ่มใหม่",
  SESSION_MISMATCH: "เซสชันไม่ตรงกัน กรุณาเข้าสู่ระบบใหม่",
  SIGNUP_BIND_EXPIRED: "ยืนยันการสมัครสมาชิกช้าเกินไป กรุณาสมัครใหม่",
  ALREADY_BOUND: "เซสชันนี้ยืนยันไปแล้ว",
  OTP_INVALID: "รหัสไม่ถูกต้องหรือหมดอายุ",
  RECOVERY_UNAVAILABLE: "กรุณาติดต่อผู้ดูแลระบบ",
  STEP_UP_REQUIRED: "กรุณายืนยันตัวตนด้วยรหัส OTP อีกครั้งก่อนทำรายการนี้",
};
