// _shared/http.ts
// Owner: BE-1
//
// Envelope มาตรฐานตาม DESIGN-V2.md E.0:
//   success  200 {"ok":true,"data":{...}}
//   failure  4xx/5xx {"ok":false,"error":{"code":"<CODE>","message":"<Thai>"}}
// ทุกฟังก์ชันต้อง wrap ด้วย handler() เพื่อให้ได้ CORS + OPTIONS + JSON parse +
// error -> envelope แบบเดียวกันหมด

import { AppError, MESSAGES_TH } from "./errors.ts";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret, x-migration-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function ok(data: unknown, status = 200): Response {
  return jsonResponse({ ok: true, data }, status);
}

export function fail(
  code: string,
  message: string,
  status: number,
  extra?: Record<string, unknown>,
): Response {
  return jsonResponse(
    { ok: false, error: { code, message, ...(extra ? { extra } : {}) } },
    status,
  );
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    const text = await req.text();
    if (!text) {
      return {} as T;
    }
    return JSON.parse(text) as T;
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      "รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง (ต้องเป็น JSON)",
    );
  }
}

export function clientIp(req: Request): string | null {
  // VERIFY: the first hop of x-forwarded-for is whatever the CLIENT sends —
  // trivially spoofable, and must never be trusted for rate-limit bucket
  // keys (an attacker could set a fresh fake first hop per request to dodge
  // IP-based limits). Proxies APPEND their hop to the end of the header, so
  // prefer a platform-set client-IP header first (VERIFY against current
  // Supabase Edge Functions docs which exact header is injected — this
  // tries the commonly documented ones), and fall back to the LAST entry of
  // x-forwarded-for (the hop closest to our own edge/proxy) rather than the
  // first.
  const platformIp = req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("true-client-ip");
  if (platformIp) {
    return platformIp.trim();
  }
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map((h) => h.trim()).filter(Boolean);
    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }
  return null;
}

/**
 * เปรียบเทียบสตริงสองตัวแบบ constant-time (ใช้ digest แทนการเทียบไบต์ตรง ๆ
 * เพื่อไม่ให้ความยาวอินพุตเดิมรั่วไหลผ่านเวลาด้วย) สำหรับเทียบ secret ที่ส่ง
 * มาทาง header (x-migration-secret, x-cron-secret) กับค่าใน env — ป้องกัน
 * timing attack ที่เดา secret ได้ทีละตัวอักษรจากเวลาตอบสนองที่ต่างกัน
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const va = new Uint8Array(da);
  const vb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < va.length; i++) {
    diff |= va[i] ^ vb[i];
  }
  // ความยาวของ digest เท่ากันเสมอ (SHA-256 = 32 ไบต์) ดังนั้นการเปรียบเทียบนี้
  // คงที่ตามเวลาไม่ขึ้นกับความยาวของ a/b ดั้งเดิม; เช็คความยาวเดิมเพิ่มเพื่อ
  // ป้องกันกรณี a, b เป็นสตริงว่างทั้งคู่ (digest เท่ากันแต่ควรถือว่าไม่ match
  // เพราะ secret ไม่ควรเป็นค่าว่าง — ผู้เรียกต้อง guard ค่าว่างไว้ก่อนเรียก
  // ฟังก์ชันนี้อยู่แล้ว แต่กันพลาดซ้ำอีกชั้น)
  return diff === 0 && a.length > 0 && b.length > 0;
}

/**
 * ครอบ handler ของ Edge Function หนึ่งตัว: จัดการ OPTIONS (CORS preflight),
 * บังคับ POST เท่านั้น (ตาม E.0 "Requests are JSON POST only"), และแปลง error
 * ที่โยนออกมา (AppError หรือ error ทั่วไป) ให้เป็น envelope มาตรฐาน
 */
export function handler(
  fn: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return fail("VALIDATION_ERROR", "รองรับเฉพาะ POST เท่านั้น", 400);
    }

    try {
      return await fn(req);
    } catch (err) {
      if (err instanceof AppError) {
        return fail(err.code, err.messageTh, err.status, err.extra);
      }

      // แปลง error จาก PostgREST/RPC (error.message = CODE, error.details/hint = Thai)
      const maybePg = err as { message?: string; details?: string; hint?: string };
      if (maybePg && typeof maybePg.message === "string" && MESSAGES_TH[maybePg.message]) {
        const code = maybePg.message;
        return fail(code, maybePg.details || MESSAGES_TH[code], 422);
      }

      console.error("unhandled error:", err);
      return fail("INTERNAL", MESSAGES_TH.INTERNAL, 500);
    }
  };
}
