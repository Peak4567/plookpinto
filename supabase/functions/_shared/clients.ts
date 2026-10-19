// _shared/clients.ts
// Owner: BE-1
//
// สร้าง supabase-js client 3 แบบ:
//   - serviceClient(): service_role, bypass RLS (ใช้เขียนข้อมูล/เรียก svc_*)
//   - anonClient(): ไม่มี session ติดตัว ไม่ persist (ใช้เรียก GoTrue signUp/
//     signInWithPassword แบบไม่ผูกกับ cookie/session ใด ๆ)
//   - userClient(req): แนบ JWT ของผู้เรียก (Authorization header) ทำให้ RLS
//     มีผลตามสิทธิ์ผู้เรียกจริง ใช้ตอน "authorize" ก่อนเปลี่ยนไปใช้ serviceClient
//     ในการเขียน (ตาม pattern ของ Edge Function ใน A ข้อ 5)
//
// VERIFY (A.1): โปรเจกต์ใหม่บน Supabase อาจใช้ชื่อ env ระบบ API key ใหม่
// (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS) แทน
// SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY แบบเดิม — โค้ดนี้อ่านทั้งคู่
// โดย fallback ไปใช้ชื่อเดิมถ้าไม่พบชื่อใหม่

import { createClient, type SupabaseClient } from "./deps.ts";
import { AppError } from "./errors.ts";

function getSupabaseUrl(): string {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) {
    throw new Error("Missing env SUPABASE_URL");
  }
  return url;
}

function getAnonKey(): string {
  const key = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ??
    Deno.env.get("SUPABASE_ANON_KEY");
  if (!key) {
    throw new Error("Missing env SUPABASE_ANON_KEY / SUPABASE_PUBLISHABLE_KEY");
  }
  return key;
}

function getServiceKey(): string {
  const key = Deno.env.get("SUPABASE_SECRET_KEY") ??
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) {
    throw new Error("Missing env SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY");
  }
  return key;
}

export function serviceClient(): SupabaseClient {
  return createClient(getSupabaseUrl(), getServiceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function anonClient(): SupabaseClient {
  return createClient(getSupabaseUrl(), getAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function userClient(req: Request): SupabaseClient {
  const authHeader = req.headers.get("Authorization") ?? req.headers.get("authorization");
  if (!authHeader) {
    throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  }

  return createClient(getSupabaseUrl(), getAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });
}
