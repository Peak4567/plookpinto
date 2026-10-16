// _shared/auth.ts
// Owner: BE-1 (escrow port: AUTH-MIGRATION-DESIGN WP-7a; consent fields removed)
//
// requireUser/requireAdmin/requireStaff: ยืนยันตัวตนผู้เรียก Edge Function โดยเรียก
// public.get_my_profile() ผ่าน userClient (แนบ JWT ของผู้เรียก) ซึ่งจะคืนค่า
// null/error ถ้าเซสชันยังไม่ผ่าน 2FA (เพราะ app.current_user_id() คืน null)
// — นี่คือจุดเดียวที่บังคับ 2FA สำหรับทุก Edge Function ที่ต้องใช้สิทธิ์ผู้ใช้
// profile.id คือ public.users.id (business key) ที่ฝั่ง server resolve จาก JWT เท่านั้น
// ห้ามเชื่อ user id/username ที่มากับ body

import { userClient } from "./clients.ts";
import { AppError } from "./errors.ts";

export interface Profile {
  id: number;
  username: string;
  level: "user" | "staff" | "admin";
  status: "active" | "suspended";
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  has_bank_account?: boolean;
  /** BE-8: true เมื่อยังไม่ยอมรับ terms/privacy เวอร์ชันปัจจุบัน (แอปต้องบังคับหน้ายอมรับ) */
  needs_consent?: boolean;
  pending_consents?: { doc_type: string; version: number; title: string }[];
  address: {
    house_number: string | null;
    village: string | null;
    soi: string | null;
    road: string | null;
    sub_district: string | null;
    district: string | null;
    province: string | null;
    postal_code: string | null;
  };
  shop: { id: number; status: "pending" | "approved" | "rejected"; shop_name: string } | null;
}

export interface RequireUserResult {
  authUser: { id: string; email: string | null };
  profile: Profile;
  jwt: string;
  sessionId: string;
}

export function bearer(req: Request): string | null {
  const header = req.headers.get("Authorization") ?? req.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const base64 = padded + pad;
  const binary = atob(base64);
  // decode UTF-8 bytes
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function decodeJwtClaims(jwt: string): Record<string, unknown> {
  try {
    const parts = jwt.split(".");
    if (parts.length < 2) return {};
    return JSON.parse(base64UrlDecode(parts[1]));
  } catch {
    return {};
  }
}

export async function requireUser(req: Request): Promise<RequireUserResult> {
  const jwt = bearer(req);
  if (!jwt) {
    throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  }

  const supabase = userClient(req);

  const { data: authData, error: authError } = await supabase.auth.getUser(jwt);
  if (authError || !authData?.user) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้องหรือหมดอายุ");
  }

  const { data: profileData, error: profileError } = await supabase.rpc("get_my_profile");
  if (profileError || !profileData) {
    throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ (เซสชันยังไม่ผ่านการยืนยันตัวตนสองขั้นตอน)");
  }

  const claims = decodeJwtClaims(jwt);
  const sessionId = typeof claims["session_id"] === "string" ? (claims["session_id"] as string) : "";

  return {
    authUser: { id: authData.user.id, email: authData.user.email ?? null },
    profile: profileData as Profile,
    jwt,
    sessionId,
  };
}

export async function requireAdmin(req: Request): Promise<RequireUserResult> {
  const result = await requireUser(req);
  if (result.profile.level !== "admin") {
    throw new AppError("FORBIDDEN", 403, "ต้องเป็นผู้ดูแลระบบ");
  }
  return result;
}

/** เจ้าหน้าที่หน้างาน (staff) หรือแอดมิน — ตรงกับ app.is_staff() / app.require_staff() ฝั่ง DB */
export async function requireStaff(req: Request): Promise<RequireUserResult> {
  const result = await requireUser(req);
  const level = result.profile.level;
  if (level !== "staff" && level !== "admin") {
    throw new AppError("FORBIDDEN", 403, "เฉพาะเจ้าหน้าที่หน้างาน");
  }
  return result;
}
