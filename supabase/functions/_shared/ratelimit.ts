// _shared/ratelimit.ts
// Owner: BE-1
//
// Wrapper เรียก public.svc_rate_limit_hit (service role) จาก Edge Function
// ตาม DESIGN-V2.md C.1 / B.3

import { serviceClient } from "./clients.ts";
import { AppError } from "./errors.ts";

export async function hit(
  bucket: string,
  windowSeconds: number,
  max: number,
  opts: { failClosed?: boolean } = {},
): Promise<boolean> {
  const supabase = serviceClient();
  const { data, error } = await supabase.rpc("svc_rate_limit_hit", {
    p_bucket: bucket,
    p_window_seconds: windowSeconds,
    p_max: max,
  });

  if (error) {
    // ถ้าระบบ rate limit เองมีปัญหา: endpoint ทั่วไป fail-open (ไม่บล็อก
    // ผู้ใช้ทั้งหมดเพราะ bug ของ rate limiter เอง) แต่ endpoint ที่เกี่ยวกับ
    // auth (login/recover/OTP) ต้อง fail-closed (opts.failClosed = true)
    // เพราะถ้า rate limiter ล่มแล้วปล่อยผ่านหมด = เปิดช่องให้ brute-force/
    // OTP guessing ไม่จำกัดจำนวนครั้ง — ต้อง log ไว้เพื่อตรวจสอบทุกครั้ง
    console.error("ratelimit.hit error:", error.message);
    return opts.failClosed ? false : true;
  }

  return data === true;
}

export async function assertLimit(
  bucket: string,
  windowSeconds: number,
  max: number,
  opts: { failClosed?: boolean } = {},
): Promise<void> {
  const allowed = await hit(bucket, windowSeconds, max, opts);
  if (!allowed) {
    throw new AppError(
      "RATE_LIMITED",
      429,
      "ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่",
    );
  }
}
