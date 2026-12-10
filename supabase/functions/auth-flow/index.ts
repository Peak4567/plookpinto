// supabase/functions/auth-flow/index.ts
// Owner: WP-7b (พอร์ตจาก V2 auth-flow; ส่วนของ V3 ถูกตัดออก — จุดต่อไว้ที่ CONSENT HOOK)
// verify_jwt = false (ตั้งใน supabase/config.toml) — ฟังก์ชันนี้ตรวจสอบ
// รหัสผ่าน/OTP/เซสชันเองตามแต่ action ไม่ได้พึ่ง Supabase gateway JWT guard
//
// Actions (AUTH-MIGRATION-DESIGN §K):
//   register, signup_complete, login_start (password | trusted device), legacy_set_email,
//   resend_otp, login_complete (คืน device_secret ครั้งเดียวเมื่อยังไม่มีอุปกรณ์ที่เชื่อถือ),
//   recover_start, recover_complete (เพิกถอนอุปกรณ์ที่เชื่อถือทั้งหมด),
//   step_up_start, step_up_complete, change_email_start, change_email_complete,
//   list_devices, revoke_device, sign_out_everywhere
//
// ต้องมี SQL จาก WP-1 (ดู docs/INTEGRATION-NOTES.md §7 และรายการ BLOCKER ใน report):
//   - svc_2fa_session_bind method 'trusted_device' (WP-1 เพิ่มใน check แล้ว)
//   - private.auth_challenges purpose: 'step_up_bank_account','step_up_email_change','step_up_phone_change','change_email'
//   - public.svc_step_up_consume(p_user_id int, p_purpose text, p_session_id uuid) returns boolean (service only)
//
// หมายเหตุ/การตัดสินใจที่ต้อง VERIFY ก่อน go-live (ระบุไว้แต่ละจุดในโค้ด):
//   - amr claim shape ของ GoTrue (คาดว่าเป็น [{method:'otp', timestamp}]); timestamp เป็นวินาทีแบบ unix
//   - ใช้ JWT claim "iat" แทนการ query auth.sessions.created_at ตรง ๆ
//     (ตาราง auth.sessions ไม่ถูก expose ผ่าน PostgREST โดย default)
//   - verifyOtp({type:'email'}) สำหรับ signup confirm; ถ้า GoTrue ปฏิเสธ
//     ให้ลอง type:'signup' ฝั่ง client (ทำในแอป ไม่ใช่ในฟังก์ชันนี้)
//   - change email: PUT /auth/v1/user ส่ง OTP ไปอีเมลใหม่ (Secure email change ช่วยแจ้งอีเมลเดิม) — VERIFY template

import { handler, ok, readJson, clientIp } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { createClient } from "../_shared/deps.ts";
import { anonClient, serviceClient } from "../_shared/clients.ts";
import { assertLimit, hit } from "../_shared/ratelimit.ts";
import { audit } from "../_shared/audit.ts";
import { str, email as validateEmail, maskEmail, uuid } from "../_shared/validate.ts";
import { bearer, decodeJwtClaims, requireUser } from "../_shared/auth.ts";

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const EMAIL_SIMPLE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// ป้องกัน filter injection + wildcard guessing (#1): ห้ามมีอักขระที่เคยถูก
// ใช้เป็น wildcard ของ PostgREST .ilike (%) หรือ syntax ของ .or() เอง
// (, ( ) ) หรือเว้นวรรค — NOTE: "_" ไม่ได้ถูกห้าม เพราะเป็นอักขระที่ถูกต้อง
// ในชื่อผู้ใช้ตาม USERNAME_RE และตอนนี้ resolveUser ทำ exact match ('=')
// ผ่าน public.svc_resolve_login_identifier แล้ว ไม่ใช่ ilike/or ที่ตีความ
// "_" เป็น wildcard อีกต่อไป — identifier ที่เหลือต้องตรงกับรูปแบบ username
// หรือ email แบบเคร่งครัดเท่านั้น
const FORBIDDEN_IDENTIFIER_RE = /[,()%*\\\s]/;

function validateIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 255) {
    throw new AppError("VALIDATION_ERROR", 400, "ข้อมูลไม่ถูกต้อง");
  }
  if (FORBIDDEN_IDENTIFIER_RE.test(trimmed)) {
    throw new AppError("VALIDATION_ERROR", 400, "ข้อมูลไม่ถูกต้อง");
  }
  const lowered = trimmed.toLowerCase();
  if (!USERNAME_RE.test(trimmed) && !EMAIL_SIMPLE_RE.test(lowered)) {
    throw new AppError("VALIDATION_ERROR", 400, "ข้อมูลไม่ถูกต้อง");
  }
  return lowered;
}

interface Body {
  action: string;
  [key: string]: unknown;
}

interface UserRow {
  id: number;
  auth_user_id: string | null;
  username: string;
  email: string | null;
  status: string;
  level: string;
  legacy_needs_email: boolean;
}

function isWeakPassword(password: string): boolean {
  return (
    typeof password !== "string" ||
    password.length < 8 ||
    /\s/.test(password)
  );
}

// SECURITY FIX (#1, Critical): เดิมฟังก์ชันนี้ใช้ `.or('username.ilike.<raw>,
// email.ilike.<raw>')` ซึ่ง (a) interpolate ค่าที่ผู้ใช้ส่งมาตรง ๆ เข้าไปใน
// ตัวกรองของ PostgREST (filter injection — ผู้ใช้ส่งคอมมา/วงเล็บเพื่อแทรก
// เงื่อนไขอื่นได้) และ (b) % กับ _ เป็น wildcard ของ ilike ทำให้ identifier
// ที่สะกดต่างกันหลายแบบจับคู่กับผู้ใช้เดิมคนเดียวได้ — ผู้โจมตีจึงหลีกเลี่ยง
// rate limit ที่ผูกกับสตริง identifier ดิบ แล้วลองรหัส/OTP ของเหยื่อคนเดียว
// ไม่จำกัดจำนวนครั้งได้ ตอนนี้เรียกผ่าน RPC service-only
// `svc_resolve_login_identifier` ที่ทำ exact (case-insensitive) match ด้วย
// `=` เท่านั้น ไม่มี wildcard/pattern ใด ๆ — และผู้เรียกทุกจุดต้องผ่าน
// validateIdentifier() ก่อนเสมอ
async function resolveUser(identifier: string): Promise<UserRow | null> {
  const supabase = serviceClient();
  const { data, error } = await supabase.rpc("svc_resolve_login_identifier", {
    p_identifier: identifier,
  });

  if (error) {
    console.error("resolveUser error:", error.message);
    return null;
  }
  const rows = (data as UserRow[] | null) ?? [];
  return rows.length > 0 ? rows[0] : null;
}

async function getMyProfileWithJwt(jwt: string): Promise<unknown> {
  // สร้าง client ที่แนบ JWT ของผู้เรียกไว้ใน header เอง (เทียบเท่า userClient()
  // ของ _shared/clients.ts แต่รับ jwt ตรง ๆ แทน Request เพราะบาง action เช่น
  // signup_complete/login_complete ยังไม่มี requireUser() ให้ใช้ตอนนี้)
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    },
  );
  const { data, error } = await supabase.rpc("get_my_profile");
  if (error || !data) {
    throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  }
  return data;
}

function amrHasOtp(claims: Record<string, unknown>): boolean {
  const amr = claims["amr"];
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (typeof entry === "string") return entry === "otp";
    if (entry && typeof entry === "object") {
      return (entry as { method?: string }).method === "otp";
    }
    return false;
  });
}

// ---------------------------------------------------------------------------
// Consent (BE-8): เอกสารกฎหมาย terms / privacy — ค่าปัจจุบันอ่านจาก DB เท่านั้น (ไม่เชื่อค่าที่ client ส่งมา)
// ---------------------------------------------------------------------------
const CONSENT_REQUIRED_MSG = "กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ";
const CONSENT_OUTDATED_MSG = "เอกสารมีการอัปเดต กรุณาอ่านและยอมรับเวอร์ชันล่าสุด";

interface LegalVersions {
  terms: number;
  privacy: number;
  seller_mou: number;
}

// เวอร์ชันปัจจุบันจาก DB (svc_get_current_legal_versions)
async function getCurrentLegalVersions(): Promise<LegalVersions> {
  const svc = serviceClient();
  const { data, error } = await svc.rpc("svc_get_current_legal_versions");
  const row = data as Partial<LegalVersions> | null;
  if (error || !row || typeof row.terms !== "number" || typeof row.privacy !== "number") {
    console.error("svc_get_current_legal_versions error:", error?.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  return {
    terms: row.terms,
    privacy: row.privacy,
    seller_mou: typeof row.seller_mou === "number" ? row.seller_mou : 0,
  };
}

// อ่านเวอร์ชันที่ผู้ใช้ยอมรับจาก body — ไม่ครบ/ไม่ใช่จำนวนเต็มบวก => CONSENT_REQUIRED
function readAcceptedVersions(body: Body): { terms: number; privacy: number } {
  const isVersion = (v: unknown): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999_999_999;
  const terms = body.accepted_terms_version;
  const privacy = body.accepted_privacy_version;
  if (!isVersion(terms) || !isVersion(privacy)) {
    throw new AppError("CONSENT_REQUIRED", 400, CONSENT_REQUIRED_MSG);
  }
  return { terms, privacy };
}

// เวอร์ชันที่ยอมรับต้องตรงกับเวอร์ชันปัจจุบันทั้งสองฉบับ ไม่เช่นนั้น => CONSENT_OUTDATED (409)
function assertAcceptedCurrent(
  accepted: { terms: number; privacy: number },
  current: LegalVersions,
): void {
  if (accepted.terms !== current.terms || accepted.privacy !== current.privacy) {
    throw new AppError("CONSENT_OUTDATED", 409, CONSENT_OUTDATED_MSG, {
      current: { terms: current.terms, privacy: current.privacy },
    });
  }
}

// ip ส่งเข้า inet ของ DB เฉพาะรูปแบบที่ถูกต้อง (header แปลก ๆ ไม่ทำให้ signup พัง)
function ipForDb(ip: string | null): string | null {
  return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

// ---------------------------------------------------------------------------
// Trusted device (K Q2) และ step-up (K Q6) helpers
// ---------------------------------------------------------------------------

// device secret ดิบ: สุ่ม 32 ไบต์ (base64url 43 ตัว) สร้างในฟังก์ชันนี้เท่านั้น
// ฐานข้อมูลเก็บเฉพาะ SHA-256 hex (svc_trusted_device_issue / verify)
const DEVICE_SECRET_RE = /^[A-Za-z0-9_-]{43,128}$/;

function newDeviceSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// รับ device_secret จาก body เฉพาะรูปแบบที่ถูกต้อง; อื่น ๆ ถือว่าไม่ได้ส่งมา (ไม่ error)
function parseDeviceSecret(v: unknown): string | null {
  return typeof v === "string" && DEVICE_SECRET_RE.test(v) ? v : null;
}

function parseDeviceLabel(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim().slice(0, 100);
  return trimmed.length > 0 ? trimmed : null;
}

// ออกอุปกรณ์ที่เชื่อถือใหม่ 1 เครื่อง (หมดอายุ 30 วันจากวันสร้างโดย DB)
async function issueTrustedDevice(
  svc: ReturnType<typeof serviceClient>,
  userId: number,
  label: string | null,
): Promise<{ device_secret: string; device_expires_at: string }> {
  const secret = newDeviceSecret();
  const { data, error } = await svc.rpc("svc_trusted_device_issue", {
    p_user_id: userId,
    p_device_hash: await sha256Hex(secret),
    p_label: label,
  });
  const row = data as { expires_at?: string } | null;
  if (error || !row?.expires_at) {
    console.error("svc_trusted_device_issue error:", error?.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  return { device_secret: secret, device_expires_at: row.expires_at };
}

// amr ของ JWT ต้องมี method ที่อนุญาต และ timestamp ต้องไม่เก่ากว่าเวลาที่สร้าง challenge
// (กันการใช้ session OTP เก่าที่ยังไม่หมดอายุมายืนยัน step-up/เปลี่ยนอีเมลแทน OTP ใหม่)
// ผ่อนผัน 5 วินาทีเรื่อง clock skew
function amrFreshOtp(claims: Record<string, unknown>, sinceIso: string, methods: string[]): boolean {
  const amr = claims["amr"];
  if (!Array.isArray(amr)) return false;
  const sinceSec = Date.parse(sinceIso) / 1000;
  if (!Number.isFinite(sinceSec)) return false;
  return amr.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const e = entry as { method?: unknown; timestamp?: unknown };
    return typeof e.method === "string" && methods.includes(e.method) &&
      typeof e.timestamp === "number" && e.timestamp >= sinceSec - 5;
  });
}

// escape อักขระ wildcard ของ LIKE/ILIKE (ใช้กับ ilike ที่รับค่าจากผู้ใช้ในโค้ดใหม่)
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => "\\" + m);
}

// step-up: purpose จาก client -> purpose ของ challenge (ดู SQL ข้อ BLOCKER) -> purpose ของ grant (K Q6)
const STEP_UP_PURPOSES = new Map<string, { challenge: string; grant: string }>([
  ["bank_account", { challenge: "step_up_bank_account", grant: "bank_account" }],
  ["change_email", { challenge: "step_up_email_change", grant: "email_change" }],
  ["change_phone", { challenge: "step_up_phone_change", grant: "phone_change" }],
]);
const STEP_UP_CHALLENGE_TO_GRANT = new Map<string, string>([
  ["step_up_bank_account", "bank_account"],
  ["step_up_email_change", "email_change"],
  ["step_up_phone_change", "phone_change"],
]);

// ผูก session (ที่เพิ่งยืนยัน OTP) เข้ากับ 2FA ผ่าน svc_2fa_session_bind
function sessionIdOf(jwt: string): string {
  const claims = decodeJwtClaims(jwt);
  if (typeof claims["session_id"] !== "string") {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้อง");
  }
  return claims["session_id"] as string;
}

// ---------------------------------------------------------------------------
// register
// ---------------------------------------------------------------------------
async function doRegister(body: Body, ip: string | null): Promise<unknown> {
  const username = str(body.username, { min: 3, max: 30 });
  const emailInput = validateEmail(body.email);
  const password = str(body.password, { min: 1, max: 200 });
  const firstName = typeof body.first_name === "string" ? body.first_name : null;
  const lastName = typeof body.last_name === "string" ? body.last_name : null;

  await assertLimit(`register:ip:${ip ?? "unknown"}`, 3600, 10, { failClosed: true });
  await assertLimit(`register:email:${emailInput}`, 3600, 3, { failClosed: true });

  // CONSENT HOOK: register — ตรวจการยอมรับเอกสารเวอร์ชันปัจจุบัน (ยังไม่บันทึกอะไร; บันทึกตอน signup_complete)
  const accepted = readAcceptedVersions(body);
  assertAcceptedCurrent(accepted, await getCurrentLegalVersions());

  const svc = serviceClient();

  const { data: settings } = await svc
    .from("system_settings")
    .select("allow_new_registrations")
    .eq("id", 1)
    .maybeSingle();
  if (settings && settings.allow_new_registrations === false) {
    throw new AppError("REGISTRATION_CLOSED", 403, "ขณะนี้ปิดรับสมัครสมาชิกใหม่");
  }

  if (!USERNAME_RE.test(username)) {
    throw new AppError("USERNAME_INVALID", 400, "ชื่อผู้ใช้ไม่ถูกต้อง (a-z, A-Z, 0-9, _ . - ยาว 3-30 ตัว)");
  }

  const { data: existingUsername } = await svc
    .from("users")
    .select("id")
    .ilike("username", escapeLike(username))
    .maybeSingle();
  if (existingUsername) {
    throw new AppError("USERNAME_TAKEN", 409, "ชื่อผู้ใช้นี้มีคนใช้แล้ว");
  }

  const { data: existingEmail } = await svc
    .from("users")
    .select("id")
    .ilike("email", escapeLike(emailInput))
    .maybeSingle();
  if (existingEmail) {
    throw new AppError("EMAIL_TAKEN", 409, "อีเมลนี้มีคนใช้แล้ว");
  }

  if (isWeakPassword(password)) {
    throw new AppError("WEAK_PASSWORD", 400, "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร และไม่มีเว้นวรรค");
  }

  const anon = anonClient();
  const { error: signUpError } = await anon.auth.signUp({
    email: emailInput,
    password,
    options: { data: { username, first_name: firstName, last_name: lastName } },
  });

  if (signUpError) {
    const msg = signUpError.message.toLowerCase();
    console.error("doRegister signUpError:", signUpError.status, signUpError.message);
    if (msg.includes("already registered") || msg.includes("already exists")) {
      // อีเมลสมัครไปแล้วแต่ยังไม่ยืนยัน (idempotent) — ส่ง OTP อีกครั้งแทน
      const { error: resendErr } = await anon.auth.resend({ type: "signup", email: emailInput });
      if (resendErr) {
        console.error("doRegister resend error:", resendErr.message);
        throw new AppError(
          "EMAIL_DELIVERY_FAILED",
          503,
          "ระบบส่งอีเมลยืนยัน OTP ขัดข้องชั่วคราว กรุณาตรวจสอบการตั้งค่า SMTP ใน Supabase หรือลองใหม่ภายหลัง",
        );
      }
    } else if (msg.includes("sending") && msg.includes("email") || msg.includes("rate limit") || signUpError.status === 500) {
      throw new AppError(
        "EMAIL_DELIVERY_FAILED",
        503,
        "ระบบส่งอีเมลยืนยัน OTP ขัดข้องหรือถึงขีดจำกัดชั่วคราว กรุณาตรวจสอบการตั้งค่า SMTP ใน Supabase Dashboard",
      );
    } else if (msg.includes("invalid") && msg.includes("email")) {
      throw new AppError("EMAIL_INVALID", 400, "รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง");
    } else {
      throw new AppError("VALIDATION_ERROR", 400, "ไม่สามารถสมัครสมาชิกได้ กรุณาลองใหม่");
    }
  }

  await audit({
    actorKind: "system",
    action: "auth.register",
    entityType: "user",
    entityId: emailInput,
    ip,
  });

  return { email: emailInput, masked_email: maskEmail(emailInput) };
}

// ---------------------------------------------------------------------------
// signup_complete
// ---------------------------------------------------------------------------
async function doSignupComplete(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const jwt = bearer(req);
  if (!jwt) throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");

  const anon = anonClient();
  const { data: userData, error: userError } = await anon.auth.getUser(jwt);
  if (userError || !userData?.user) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้องหรือหมดอายุ");
  }
  const authUser = userData.user;

  const svc = serviceClient();
  const { data: userRow } = await svc
    .from("users")
    .select("id, signup_bound_at")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();

  if (!userRow) {
    throw new AppError("NOT_AUTHENTICATED", 401, "ไม่พบผู้ใช้ที่เชื่อมกับเซสชันนี้");
  }

  const claims = decodeJwtClaims(jwt);
  const sessionId = typeof claims["session_id"] === "string" ? (claims["session_id"] as string) : null;

  if (userRow.signup_bound_at) {
    // Idempotent: ถ้าเซสชันนี้ผูกไปแล้ว ให้คืนโปรไฟล์เฉย ๆ
    const { data: existing2fa } = await svc.rpc("svc_2fa_session_exists", {
      p_session_id: sessionId,
    });
    if (existing2fa) {
      return { profile: await getMyProfileWithJwt(jwt) };
    }
    throw new AppError("ALREADY_BOUND", 409, "เซสชันนี้ยืนยันไปแล้ว");
  }

  // SECURITY FIX (#2, High): เดิมจุดนี้ไม่เช็ค amr เลย — เซสชันที่ได้มาจาก
  // signInWithPassword ล้วน ๆ (ไม่ผ่าน verifyOtp ใด ๆ) ก็ผ่านมาถึงนี่ได้ ถ้า
  // email_confirmed_at ไม่เป็น null (ผู้ใช้เก่าที่ migrate มาแบบ
  // email_confirm:true ล้วนมี signup_bound_at = null ตลอดไปเพราะไม่เคยสมัคร
  // ผ่าน flow นี้จริง) ผู้โจมตีที่รู้แค่รหัสผ่านจึงเรียก
  // signInWithPassword ตรงแล้วมา signup_complete เพื่อได้ 2FA session แบบ
  // ไม่ต้องมี OTP เลย ตอนนี้บังคับว่าเซสชันต้องผ่าน OTP จริง (amr มี 'otp')
  // เหมือน login_complete ทุกจุด
  if (!amrHasOtp(claims)) {
    throw new AppError("SESSION_MISMATCH", 403, "เซสชันไม่ได้ผ่านการยืนยัน OTP");
  }

  // SECURITY FIX (#2): signup_complete ต้องใช้ได้เฉพาะผู้ใช้ที่สมัครใหม่จริง
  // ผ่าน action "register" เท่านั้น ไม่ใช่ผู้ใช้เก่าที่ถูก migrate มา (ซึ่งถูก
  // สร้างด้วย auth.admin.createUser({app_metadata:{legacy_user_id}}) ตาม
  // DESIGN-V2.md B.6) — ผู้ใช้ที่ migrate มาต้องผ่าน login_start/login_complete
  // (ซึ่งตรวจ 2FA เหมือนกันแต่ไม่ยุ่งกับ signup_bound_at ก่อนมีการยืนยันจริง)
  const appMetadata = (authUser.app_metadata ?? {}) as Record<string, unknown>;
  if (appMetadata["legacy_user_id"] !== undefined && appMetadata["legacy_user_id"] !== null) {
    throw new AppError("FORBIDDEN", 403, "ไม่สามารถยืนยันการสมัครสมาชิกสำหรับบัญชีนี้ได้ กรุณาเข้าสู่ระบบแทน");
  }

  const emailConfirmedAt = authUser.email_confirmed_at ? new Date(authUser.email_confirmed_at) : null;
  if (!emailConfirmedAt) {
    throw new AppError("SIGNUP_BIND_EXPIRED", 409, "ยืนยันการสมัครสมาชิกช้าเกินไป กรุณาสมัครใหม่");
  }
  const ageMs = Date.now() - emailConfirmedAt.getTime();
  if (ageMs > 30 * 60 * 1000 || ageMs < -60 * 1000) {
    throw new AppError("SIGNUP_BIND_EXPIRED", 409, "ยืนยันการสมัครสมาชิกช้าเกินไป กรุณาสมัครใหม่");
  }

  if (!sessionId) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้อง");
  }

  // CONSENT HOOK: signup_complete — ตรวจซ้ำก่อนผูกเซสชัน แล้วบันทึกการยอมรับ (ล้มเหลว = ไม่ผูกเซสชัน)
  const accepted = readAcceptedVersions(body);
  const currentLegal = await getCurrentLegalVersions();
  assertAcceptedCurrent(accepted, currentLegal);

  const userAgentRaw = req.headers.get("user-agent");
  const { error: consentError } = await svc.rpc("svc_record_consents", {
    p_user_id: userRow.id,
    p_items: [
      { doc_type: "terms", version: accepted.terms },
      { doc_type: "privacy", version: accepted.privacy },
    ],
    p_source: "signup",
    p_ip: ipForDb(ip),
    p_user_agent: userAgentRaw ? userAgentRaw.slice(0, 200) : null,
  });
  if (consentError) {
    // SQL ใช้ DETAIL = รหัส (PostgREST ส่งเป็น error.details)
    const detail = (consentError as { details?: string }).details ?? "";
    if (detail === "CONSENT_OUTDATED") {
      throw new AppError("CONSENT_OUTDATED", 409, CONSENT_OUTDATED_MSG, {
        current: { terms: currentLegal.terms, privacy: currentLegal.privacy },
      });
    }
    if (detail === "CONSENT_REQUIRED") {
      throw new AppError("CONSENT_REQUIRED", 400, CONSENT_REQUIRED_MSG);
    }
    console.error("signup_complete record consents error:", consentError.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  // บันทึกว่าเซสชันนี้ผ่าน 2FA แล้ว ผ่าน RPC service-only (private schema ไม่
  // ถูก expose ผ่าน PostgREST ตรง ๆ แม้แต่ service_role ก็ต้องผ่าน RPC)
  const { error: insertError } = await svc.rpc("svc_2fa_session_bind", {
    p_session_id: sessionId,
    p_auth_user_id: authUser.id,
    p_method: "signup_otp",
    p_ip: ip,
    p_user_agent: null,
  });
  if (insertError) {
    console.error("signup_complete insert 2fa error:", insertError.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  await svc
    .from("users")
    .update({ signup_bound_at: new Date().toISOString(), email_verified_at: authUser.email_confirmed_at })
    .eq("id", userRow.id);

  await audit({
    actorUserId: userRow.id,
    actorKind: "user",
    action: "auth.signup",
    entityType: "user",
    entityId: String(userRow.id),
    ip,
  });

  return { profile: await getMyProfileWithJwt(jwt) };
}

// ---------------------------------------------------------------------------
// login_start
// ---------------------------------------------------------------------------
async function doLoginStart(body: Body, ip: string | null): Promise<unknown> {
  const identifier = validateIdentifier(str(body.identifier, { min: 1, max: 255 }));
  const password = str(body.password, { min: 1, max: 200 });
  const deviceSecret = parseDeviceSecret(body.device_secret);

  const user = await resolveUser(identifier);

  // SECURITY FIX (#1): rate-limit ต้องผูกกับ "ผู้ใช้ที่ resolve ได้จริง" (user
  // id เป็นเลข) ไม่ใช่สตริง identifier ดิบ — ไม่งั้นผู้โจมตีใช้ตัวพิมพ์ใหญ่/
  // เล็กหรือสะกดต่างกันแต่ resolve ไปหาเหยื่อคนเดิมเพื่อเลี่ยง bucket เดิมได้
  // (identifier ผ่าน validateIdentifier มาแล้วและ resolveUser ทำ exact-match
  // เท่านั้น จึงไม่มีช่องให้สะกดต่างกันแล้ว resolve เป็นคนเดิมอยู่แล้ว แต่ผูก
  // กับ user id ตรง ๆ ชัดเจนกว่าและตรงตามข้อกำหนด) ถ้า resolve ไม่เจอผู้ใช้
  // (อาจเป็นการเดา) ยังต้อง rate-limit อยู่ — ใช้ identifier ที่ normalize
  // แล้วเป็น fallback bucket fail-closed (opts.failClosed) เพราะเป็น auth
  // endpoint: ถ้า rate limiter เองพัง ต้องบล็อกไว้ก่อน ไม่ใช่ปล่อยผ่าน
  // #4a: identifier ที่ resolve ไม่เจอผู้ใช้ห้ามเป็น key ของ rate limit (ทุกชื่อที่
  // สุ่มมาจะสร้างแถวใหม่ใน private.rate_limits) จึงจำกัดตาม IP แทน
  if (user) {
    await assertLimit(`login:id:u${user.id}`, 900, 5, { failClosed: true });
  } else {
    await assertLimit(`login:anon:ip:${ip ?? "unknown"}`, 900, 5, { failClosed: true });
  }
  await assertLimit(`login:ip:${ip ?? "unknown"}`, 900, 30, { failClosed: true });

  const anon = anonClient();

  if (!user || !user.email) {
    // เรียก signInWithPassword ด้วยอีเมลปลอม เพื่อไม่ให้เวลาตอบสนองบอกว่า user มีจริงหรือไม่
    await anon.auth.signInWithPassword({ email: "no-such-user@users.plookpinto.invalid", password });
    await audit({ actorKind: "system", action: "auth.login_failed", entityType: "user", entityId: identifier, ip });
    throw new AppError("INVALID_CREDENTIALS", 401, "ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง");
  }

  const { data: signInData, error: signInError } = await anon.auth.signInWithPassword({
    email: user.email,
    password,
  });

  if (signInError || !signInData?.session) {
    await audit({ actorUserId: user.id, actorKind: "system", action: "auth.login_failed", entityType: "user", entityId: String(user.id), ip });

    // GoTrue แยก error "Email not confirmed" ออกจากรหัสผ่านผิด (VERIFY ข้อความ
    // error ที่แน่นอนกับเวอร์ชันโปรเจกต์จริง) — ตาม E.1 ต้องคืน EMAIL_NOT_CONFIRMED
    // พร้อม {email, masked_email} ใน extra เพื่อให้แอป resend ได้
    const msg = (signInError?.message ?? "").toLowerCase();
    if (msg.includes("email not confirmed") || msg.includes("not confirmed")) {
      throw new AppError("EMAIL_NOT_CONFIRMED", 403, "กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ", {
        email: user.email,
        masked_email: maskEmail(user.email),
      });
    }

    throw new AppError("INVALID_CREDENTIALS", 401, "ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง");
  }

  const svc = serviceClient();
  const passwordSession = signInData.session;
  // เพิกถอน session รหัสผ่านทันที (ค่าเริ่มต้น) — ไม่ให้ session นี้หลุดออกไปจากเซิร์ฟเวอร์
  // ยกเว้นกรณี trusted device ด้านล่างที่ส่ง session นี้ให้แอปหลังผูก 2FA แล้ว
  const discardPasswordSession = async (): Promise<void> => {
    await svc.auth.admin.signOut(passwordSession.access_token, "local");
  };

  if (user.status === "suspended") {
    await discardPasswordSession();
    throw new AppError("ACCOUNT_SUSPENDED", 403, "บัญชีนี้ถูกระงับการใช้งาน");
  }

  if (user.level !== "admin") {
    const { data: settings } = await svc
      .from("system_settings")
      .select("is_maintenance_mode")
      .eq("id", 1)
      .maybeSingle();
    if (settings?.is_maintenance_mode) {
      await discardPasswordSession();
      throw new AppError("MAINTENANCE_MODE", 503, "ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่อีกครั้ง");
    }
  }

  // K Q2: อุปกรณ์ที่เชื่อถือได้ (ยังไม่หมดอายุ/ไม่ถูกเพิกถอน/เป็นของผู้ใช้นี้) ข้ามขั้น OTP ได้
  // ไม่ผ่าน (ไม่มี/ผิด/หมดอายุ) => ดำเนินการ OTP ตามปกติ โดยไม่เปิดเผยเหตุผล
  if (deviceSecret && !user.legacy_needs_email) {
    const { data: deviceId, error: deviceErr } = await svc.rpc("svc_trusted_device_verify", {
      p_user_id: user.id,
      p_device_hash: await sha256Hex(deviceSecret),
    });
    if (deviceErr) {
      console.error("svc_trusted_device_verify error:", deviceErr.message);
    }
    if (deviceId) {
      return await completeTrustedLogin(svc, user, passwordSession, ip, discardPasswordSession);
    }
  }

  await discardPasswordSession();

  if (user.legacy_needs_email) {
    const { data: challenge, error: chErr } = await svc.rpc("svc_challenge_create", {
      p_auth_user_id: user.auth_user_id,
      p_purpose: "legacy_email",
      p_email: null,
      p_ip: ip,
    });
    if (chErr || !challenge) {
      throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
    }
    await audit({ actorUserId: user.id, actorKind: "user", action: "auth.login_password_ok", entityType: "user", entityId: String(user.id), ip, details: { step: "add_email" } });
    return { step: "add_email", challenge_id: (challenge as { id: string }).id };
  }

  const { data: challenge, error: chErr } = await svc.rpc("svc_challenge_create", {
    p_auth_user_id: user.auth_user_id,
    p_purpose: "login",
    p_email: user.email,
    p_ip: ip,
  });
  if (chErr || !challenge) {
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  const challengeId = (challenge as { id: string }).id;

  const { error: otpError } = await anon.auth.signInWithOtp({
    email: user.email,
    options: { shouldCreateUser: false },
  });
  if (otpError) {
    throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง");
  }

  await svc.rpc("svc_challenge_update", {
    p_id: challengeId,
    p_patch: { status: "otp_sent", last_otp_sent_at: new Date().toISOString(), otp_sends: 1 },
  });

  await audit({ actorUserId: user.id, actorKind: "user", action: "auth.login_password_ok", entityType: "user", entityId: String(user.id), ip });

  return {
    step: "otp",
    challenge_id: challengeId,
    email: user.email,
    masked_email: maskEmail(user.email),
  };
}

// ---------------------------------------------------------------------------
// login_start (trusted device) — ผูก 2FA ให้ session รหัสผ่านโดยไม่ใช้ OTP
// ผ่านการตรวจรหัสผ่าน + device secret แล้วเท่านั้น; ใช้ method 'trusted_device' ใน audit/2FA
// ---------------------------------------------------------------------------
async function completeTrustedLogin(
  svc: ReturnType<typeof serviceClient>,
  user: UserRow,
  session: { access_token: string; refresh_token: string; expires_at?: number },
  ip: string | null,
  discardPasswordSession: () => Promise<void>,
): Promise<unknown> {
  let sessionId: string;
  try {
    sessionId = sessionIdOf(session.access_token);
  } catch (err) {
    await discardPasswordSession();
    throw err;
  }

  const { error: bindError } = await svc.rpc("svc_2fa_session_bind", {
    p_session_id: sessionId,
    p_auth_user_id: user.auth_user_id,
    p_method: "trusted_device",
    p_ip: ip,
    p_user_agent: null,
  });
  if (bindError) {
    console.error("trusted login bind 2fa error:", bindError.message);
    await discardPasswordSession();
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  await svc
    .from("users")
    .update({ signup_bound_at: new Date().toISOString() })
    .eq("id", user.id)
    .is("signup_bound_at", null);

  await audit({
    actorUserId: user.id,
    actorKind: "user",
    action: "auth.login_trusted_device",
    entityType: "user",
    entityId: String(user.id),
    ip,
  });

  const profile = await getMyProfileWithJwt(session.access_token);
  return {
    step: "trusted",
    session: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at ?? 0,
    },
    profile,
  };
}

// ---------------------------------------------------------------------------
// legacy_set_email
// ---------------------------------------------------------------------------
async function doLegacySetEmail(body: Body, ip: string | null): Promise<unknown> {
  const challengeId = str(body.challenge_id, { min: 1, max: 200 });
  const emailInput = validateEmail(body.email);

  await assertLimit(`legacy_set_email:${challengeId}`, 3600, 10, { failClosed: true });

  const svc = serviceClient();
  const { data: challenge } = await svc.rpc("svc_challenge_get", { p_id: challengeId });

  const ch = challenge as { id: string; auth_user_id: string; purpose: string; status: string; expires_at: string } | null;
  if (!ch || ch.purpose !== "legacy_email" || ch.status !== "pending" || new Date(ch.expires_at) < new Date()) {
    throw new AppError("CHALLENGE_INVALID", 409, "คำขอนี้ไม่ถูกต้องหรือถูกใช้ไปแล้ว");
  }

  const { data: existingEmail } = await svc
    .from("users")
    .select("id, auth_user_id")
    .ilike("email", escapeLike(emailInput))
    .not("auth_user_id", "is", null)
    .maybeSingle();
  if (existingEmail && (existingEmail as { auth_user_id: string }).auth_user_id !== ch.auth_user_id) {
    throw new AppError("EMAIL_TAKEN", 409, "อีเมลนี้มีคนใช้แล้ว");
  }

  const { error: updateAuthErr } = await svc.auth.admin.updateUserById(ch.auth_user_id, {
    email: emailInput,
    email_confirm: true,
  });
  if (updateAuthErr) {
    throw new AppError("VALIDATION_ERROR", 400, "ไม่สามารถตั้งอีเมลนี้ได้ กรุณาลองอีเมลอื่น");
  }

  await svc.from("users").update({ email: emailInput }).eq("auth_user_id", ch.auth_user_id);

  await svc.rpc("svc_challenge_update", {
    p_id: ch.id,
    p_patch: { purpose: "login", status: "pending", email: emailInput },
  });

  const anon = anonClient();
  const { error: otpError } = await anon.auth.signInWithOtp({
    email: emailInput,
    options: { shouldCreateUser: false },
  });
  if (otpError) {
    throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง");
  }

  await svc.rpc("svc_challenge_update", {
    p_id: ch.id,
    p_patch: { status: "otp_sent", last_otp_sent_at: new Date().toISOString(), otp_sends: 1 },
  });

  await audit({ actorKind: "user", action: "auth.legacy_email_set", entityType: "auth_user", entityId: ch.auth_user_id, ip, details: { email: maskEmail(emailInput) } });

  return { step: "otp", challenge_id: ch.id, email: emailInput, masked_email: maskEmail(emailInput) };
}

// ---------------------------------------------------------------------------
// resend_otp
// ---------------------------------------------------------------------------
async function doResendOtp(body: Body): Promise<unknown> {
  const svc = serviceClient();
  const anon = anonClient();

  if (typeof body.challenge_id === "string") {
    const challengeId = str(body.challenge_id, { min: 1, max: 200 });
    const { data: challenge } = await svc.rpc("svc_challenge_get", { p_id: challengeId });

    const ch = challenge as {
      id: string; purpose: string; email: string | null; status: string; expires_at: string;
      otp_sends: number; last_otp_sent_at: string | null;
    } | null;

    if (!ch || ch.status !== "otp_sent" || !ch.email || new Date(ch.expires_at) < new Date()) {
      throw new AppError("CHALLENGE_INVALID", 409, "คำขอนี้ไม่ถูกต้องหรือหมดอายุแล้ว");
    }
    if (ch.otp_sends >= 5) {
      throw new AppError("RATE_LIMITED", 429, "ส่งรหัส OTP ซ้ำได้ไม่เกิน 5 ครั้งต่อคำขอ");
    }
    const lastSent = ch.last_otp_sent_at ? new Date(ch.last_otp_sent_at).getTime() : 0;
    const nextAllowed = lastSent + 60_000;
    if (Date.now() < nextAllowed) {
      throw new AppError("RATE_LIMITED", 429, "กรุณารออย่างน้อย 60 วินาทีก่อนขอรหัสใหม่", { next_allowed_at: new Date(nextAllowed).toISOString() });
    }

    // change_email: ch.email คืออีเมลใหม่ที่ยังไม่ผูกกับบัญชี -> ส่งซ้ำผ่าน resend(email_change) (VERIFY)
    const otpError = ch.purpose === "change_email"
      ? (await anon.auth.resend({ type: "email_change", email: ch.email })).error
      : (await anon.auth.signInWithOtp({ email: ch.email, options: { shouldCreateUser: false } })).error;
    if (otpError) {
      throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง");
    }

    await svc.rpc("svc_challenge_update", {
      p_id: ch.id,
      p_patch: { otp_sends: ch.otp_sends + 1, last_otp_sent_at: new Date().toISOString() },
    });

    return { masked_email: maskEmail(ch.email), next_allowed_at: new Date(Date.now() + 60_000).toISOString() };
  }

  if (typeof body.email === "string" && body.purpose === "signup") {
    const emailInput = validateEmail(body.email);
    const allowedOncePerMinute = await hit(`resend:signup:${emailInput}`, 60, 1, { failClosed: true });
    if (!allowedOncePerMinute) {
      throw new AppError("RATE_LIMITED", 429, "กรุณารออย่างน้อย 60 วินาทีก่อนขอรหัสใหม่", {
        next_allowed_at: new Date(Date.now() + 60_000).toISOString(),
      });
    }
    const allowedPerDay = await hit(`resend:signup:day:${emailInput}`, 86400, 5, { failClosed: true });
    if (!allowedPerDay) {
      throw new AppError("RATE_LIMITED", 429, "ส่งรหัส OTP ซ้ำได้ไม่เกิน 5 ครั้งต่อวัน");
    }

    const { error: resendError } = await anon.auth.resend({ type: "signup", email: emailInput });
    if (resendError) {
      throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง");
    }
    return { masked_email: maskEmail(emailInput), next_allowed_at: new Date(Date.now() + 60_000).toISOString() };
  }

  throw new AppError("VALIDATION_ERROR", 400, "ข้อมูลไม่ถูกต้อง");
}

// ---------------------------------------------------------------------------
// login_complete
// ---------------------------------------------------------------------------
async function doLoginComplete(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const jwt = bearer(req);
  if (!jwt) throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  const challengeId = str(body.challenge_id, { min: 1, max: 200 });

  const anon = anonClient();
  const { data: userData, error: userError } = await anon.auth.getUser(jwt);
  if (userError || !userData?.user) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้องหรือหมดอายุ");
  }
  const authUser = userData.user;

  const svc = serviceClient();
  const { data: challenge } = await svc.rpc("svc_challenge_get", { p_id: challengeId });

  const ch = challenge as { id: string; auth_user_id: string; status: string; expires_at: string } | null;
  if (!ch || ch.status !== "otp_sent") {
    throw new AppError("CHALLENGE_INVALID", 409, "คำขอนี้ไม่ถูกต้องหรือถูกใช้ไปแล้ว");
  }
  if (new Date(ch.expires_at) < new Date()) {
    throw new AppError("CHALLENGE_EXPIRED", 409, "คำขอนี้หมดอายุแล้ว กรุณาเริ่มใหม่");
  }
  if (ch.auth_user_id !== authUser.id) {
    throw new AppError("SESSION_MISMATCH", 403, "เซสชันไม่ตรงกัน กรุณาเข้าสู่ระบบใหม่");
  }

  const claims = decodeJwtClaims(jwt);
  if (!amrHasOtp(claims)) {
    throw new AppError("SESSION_MISMATCH", 403, "เซสชันไม่ได้ผ่านการยืนยัน OTP");
  }
  const sessionId = typeof claims["session_id"] === "string" ? (claims["session_id"] as string) : null;
  if (!sessionId) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้อง");
  }

  const { error: insertError } = await svc.rpc("svc_2fa_session_bind", {
    p_session_id: sessionId,
    p_auth_user_id: authUser.id,
    p_method: "login_otp",
    p_ip: ip,
    p_user_agent: null,
  });
  if (insertError) {
    console.error("login_complete insert 2fa error:", insertError.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  await svc.rpc("svc_challenge_update", {
    p_id: ch.id,
    p_patch: { status: "completed", completed_session_id: sessionId },
  });

  await svc.from("users").update({ legacy_needs_email: false }).eq("auth_user_id", authUser.id);

  // SECURITY FIX (#2): login_complete ก็ต้องตั้ง signup_bound_at ไว้ด้วย (ถ้า
  // ยังเป็น null) — ไม่ใช่แค่ signup_complete ตั้งเท่านั้น เพื่อไม่ให้มีช่อง
  // replay: ผู้ใช้ที่ผ่าน login_complete ไปแล้วครั้งหนึ่ง (ไม่ว่าจะเป็นผู้ใช้
  // เก่าที่ migrate มาหรือผู้ใช้ปรกติ) จะกลายเป็น "bound" แล้วเช่นเดียวกับ
  // สมัครสมาชิกใหม่สำเร็จ — เผื่อไว้เป็นชั้นป้องกันซ้ำเพิ่มจากการเช็ค
  // app_metadata.legacy_user_id ใน doSignupComplete ด้านบน
  await svc
    .from("users")
    .update({ signup_bound_at: new Date().toISOString() })
    .eq("auth_user_id", authUser.id)
    .is("signup_bound_at", null);

  const { data: userRow } = await svc.from("users").select("id").eq("auth_user_id", authUser.id).maybeSingle();
  const userId = userRow ? (userRow as { id: number }).id : null;
  if (userId === null) {
    throw new AppError("NOT_AUTHENTICATED", 401, "ไม่พบผู้ใช้ที่เชื่อมกับเซสชันนี้");
  }

  // K Q2: ออก device secret ใหม่ครั้งเดียวเมื่อ OTP สำเร็จ และยังไม่มี secret ที่ใช้ได้ส่งมา
  // (secret ดิบส่งกลับแอปครั้งเดียว; DB เก็บเฉพาะ hash)
  let deviceSecretIssued: { device_secret: string; device_expires_at: string } | null = null;
  const presentedSecret = parseDeviceSecret(body.device_secret);
  let presentedValid = false;
  if (presentedSecret) {
    const { data: deviceId } = await svc.rpc("svc_trusted_device_verify", {
      p_user_id: userId,
      p_device_hash: await sha256Hex(presentedSecret),
    });
    presentedValid = !!deviceId;
  }
  if (!presentedValid) {
    deviceSecretIssued = await issueTrustedDevice(svc, userId, parseDeviceLabel(body.device_label));
  }

  await audit({
    actorUserId: userId,
    actorKind: "user",
    action: "auth.login",
    entityType: "user",
    entityId: String(userId),
    ip,
    details: { new_device: deviceSecretIssued !== null },
  });

  // CONSENT HOOK: login_complete — ไม่บล็อก; โปรไฟล์ที่คืนมี needs_consent/pending_consents จาก get_my_profile (แอปบังคับหน้ายอมรับ)
  const profile = await getMyProfileWithJwt(jwt);
  return deviceSecretIssued ? { profile, ...deviceSecretIssued } : { profile };
}

// ---------------------------------------------------------------------------
// recover_start
// ---------------------------------------------------------------------------
// #4 (timing enumeration): ทุก response ของ recover_start ต้องใช้เวลาอย่างน้อยค่านี้
// ไม่ว่า identifier จะมีผู้ใช้จริงหรือไม่ (ดู padTo ด้านล่าง)
const RECOVER_START_MIN_MS = 800;

async function padTo(startedAt: number, minMs: number): Promise<void> {
  const remaining = minMs - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

// รันงานเบื้องหลังให้จบหลังตอบ response ถ้า runtime รองรับ EdgeRuntime.waitUntil
// คืน false ถ้าไม่รองรับ (ผู้เรียกต้อง await เอง)
function runInBackground(task: Promise<unknown>): boolean {
  const runtime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (typeof runtime !== "undefined" && typeof runtime?.waitUntil === "function") {
    runtime.waitUntil(task);
    return true;
  }
  return false;
}

async function doRecoverStart(body: Body, ip: string | null): Promise<unknown> {
  const startedAt = Date.now();
  try {
    await recoverStartWork(body, ip);
  } finally {
    // ตอบ body เดิมเสมอ และ pad เวลาให้เท่ากันทุกกรณี (มี/ไม่มีผู้ใช้, error ด้วย)
    await padTo(startedAt, RECOVER_START_MIN_MS);
  }
  // ไม่เปิดเผยว่ามี/ไม่มีผู้ใช้นี้อยู่จริง — ตอบ ok เสมอ
  return { sent: true };
}

async function recoverStartWork(body: Body, ip: string | null): Promise<void> {
  const identifier = validateIdentifier(str(body.identifier, { min: 1, max: 255 }));

  const user = await resolveUser(identifier);
  const ipKey = ip ?? "unknown";
  // SECURITY FIX (#1): bucket ผูกกับ resolved user id แทนสตริงดิบ
  // #4a: ถ้าไม่พบผู้ใช้ จำกัดตาม IP แทน (ไม่สร้างแถว rate limit ตาม identifier สุ่ม)
  if (user) {
    await assertLimit(`recover:id:u${user.id}`, 3600, 3, { failClosed: true });
  } else {
    await assertLimit(`recover:anon:ip:${ipKey}`, 3600, 3, { failClosed: true });
  }
  await assertLimit(`recover:ip:${ipKey}`, 3600, 10, { failClosed: true });

  if (user && user.email && !user.legacy_needs_email) {
    const anon = anonClient();
    const mail = anon.auth.resetPasswordForEmail(user.email).then(
      ({ error }) => {
        if (error) console.error("recover_start resetPasswordForEmail error:", error.message);
      },
      (err: unknown) => {
        console.error("recover_start resetPasswordForEmail threw:", err);
      },
    );
    // ไม่ await ก่อนตอบ เพื่อไม่ให้เวลาตอบต่างกันระหว่างมี/ไม่มีผู้ใช้
    if (!runInBackground(mail)) {
      await mail;
    }
  }
}

// ---------------------------------------------------------------------------
// recover_complete
// ---------------------------------------------------------------------------
async function doRecoverComplete(body: Body, ip: string | null): Promise<unknown> {
  const identifier = validateIdentifier(str(body.identifier, { min: 1, max: 255 }));
  const code = str(body.code, { min: 1, max: 20 });
  const newPassword = str(body.new_password, { min: 1, max: 200 });

  const user = await resolveUser(identifier);
  // SECURITY FIX (#1): bucket ผูกกับ resolved user id แทนสตริงดิบ
  // #4a: identifier ที่ไม่พบผู้ใช้จำกัดตาม IP แทน (ไม่ใช้ identifier ดิบเป็น key)
  if (user) {
    await assertLimit(`recover_complete:id:u${user.id}`, 3600, 5, { failClosed: true });
  } else {
    await assertLimit(`recover_complete:anon:ip:${ip ?? "unknown"}`, 3600, 5, { failClosed: true });
  }

  if (isWeakPassword(newPassword)) {
    throw new AppError("WEAK_PASSWORD", 400, "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร และไม่มีเว้นวรรค");
  }

  // #2: บัญชีเก่าที่ยังไม่มีอีเมล (legacy_needs_email) ต้องตอบ OTP_INVALID เหมือนผู้ใช้
  // ที่ไม่มีอยู่จริง (status/body เดียวกัน) เพื่อไม่ให้แยกได้ว่าเป็นบัญชีประเภทไหน
  if (!user || !user.email || user.legacy_needs_email) {
    throw new AppError("OTP_INVALID", 400, "รหัสไม่ถูกต้องหรือหมดอายุ");
  }

  const anon = anonClient();
  const { error: verifyError } = await anon.auth.verifyOtp({
    email: user.email,
    token: code,
    type: "recovery",
  });
  if (verifyError) {
    throw new AppError("OTP_INVALID", 400, "รหัสไม่ถูกต้องหรือหมดอายุ");
  }

  const svc = serviceClient();
  const { error: updateErr } = await svc.auth.admin.updateUserById(user.auth_user_id as string, {
    password: newPassword,
  });
  if (updateErr) {
    throw new AppError("WEAK_PASSWORD", 400, "ไม่สามารถตั้งรหัสผ่านนี้ได้ กรุณาลองรหัสผ่านอื่น");
  }

  // K Q2: รีเซ็ตรหัสผ่าน => เพิกถอนทุกเซสชันและอุปกรณ์ที่เชื่อถือ (ต้องใช้ OTP ใหม่ทุกเครื่อง)
  await svc.rpc("svc_revoke_user_sessions", { p_auth_user_id: user.auth_user_id });
  await svc.rpc("svc_trusted_device_revoke_all", { p_user_id: user.id });

  await audit({ actorUserId: user.id, actorKind: "user", action: "auth.password_reset", entityType: "user", entityId: String(user.id), ip });

  return { reset: true };
}

// ---------------------------------------------------------------------------
// ตัวช่วยของ step-up / เปลี่ยนอีเมล / อุปกรณ์ที่เชื่อถือ (K Q2, Q5, Q6)
// ---------------------------------------------------------------------------
interface ChallengeRow {
  id: string;
  auth_user_id: string;
  purpose: string;
  status: string;
  email: string | null;
  created_at: string;
  expires_at: string;
}

// โหลด challenge แล้วตรวจว่าเป็นของผู้ใช้นี้ purpose ถูกต้อง ยังเป็น otp_sent และยังไม่หมดอายุ
async function loadChallengeFor(
  svc: ReturnType<typeof serviceClient>,
  challengeId: string,
  authUserId: string,
  purposes: string[],
): Promise<ChallengeRow> {
  const { data } = await svc.rpc("svc_challenge_get", { p_id: challengeId });
  const ch = data as ChallengeRow | null;
  if (!ch || !purposes.includes(ch.purpose) || ch.status !== "otp_sent") {
    throw new AppError("CHALLENGE_INVALID", 409, "คำขอนี้ไม่ถูกต้องหรือถูกใช้ไปแล้ว");
  }
  if (new Date(ch.expires_at) < new Date()) {
    throw new AppError("CHALLENGE_EXPIRED", 409, "คำขอนี้หมดอายุแล้ว กรุณาเริ่มใหม่");
  }
  if (ch.auth_user_id !== authUserId) {
    throw new AppError("SESSION_MISMATCH", 403, "เซสชันไม่ตรงกัน กรุณาเข้าสู่ระบบใหม่");
  }
  return ch;
}

const STEP_UP_CHALLENGE_PURPOSES = ["step_up_bank_account", "step_up_email_change", "step_up_phone_change"];

// ---------------------------------------------------------------------------
// step_up_start (K Q6): ส่ง OTP ไปอีเมลปัจจุบัน เพื่อยืนยันก่อนทำรายการเสี่ยง
// ---------------------------------------------------------------------------
async function doStepUpStart(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const { profile, authUser } = await requireUser(req);
  const purposeKey = typeof body.purpose === "string" ? body.purpose : "";
  const purpose = STEP_UP_PURPOSES.get(purposeKey);
  if (!purpose) {
    throw new AppError("VALIDATION_ERROR", 400, "ข้อมูลไม่ถูกต้อง");
  }
  if (!profile.email) {
    throw new AppError("VALIDATION_ERROR", 400, "กรุณาเพิ่มอีเมลก่อนทำรายการนี้");
  }

  await assertLimit(`step_up:u${profile.id}`, 3600, 5, { failClosed: true });
  await assertLimit(`step_up:ip:${ip ?? "unknown"}`, 3600, 20, { failClosed: true });

  const svc = serviceClient();
  const { data: challenge, error: chErr } = await svc.rpc("svc_challenge_create", {
    p_auth_user_id: authUser.id,
    p_purpose: purpose.challenge,
    p_email: profile.email,
    p_ip: ip,
  });
  if (chErr || !challenge) {
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  const challengeId = (challenge as { id: string }).id;

  const anon = anonClient();
  const { error: otpError } = await anon.auth.signInWithOtp({
    email: profile.email,
    options: { shouldCreateUser: false },
  });
  if (otpError) {
    throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง");
  }

  await svc.rpc("svc_challenge_update", {
    p_id: challengeId,
    p_patch: { status: "otp_sent", last_otp_sent_at: new Date().toISOString(), otp_sends: 1 },
  });

  await audit({
    actorUserId: profile.id,
    actorKind: "user",
    action: "auth.step_up_start",
    entityType: "user",
    entityId: String(profile.id),
    ip,
    details: { purpose: purposeKey },
  });

  return { step: "otp", challenge_id: challengeId, masked_email: maskEmail(profile.email) };
}

// ---------------------------------------------------------------------------
// step_up_complete (K Q6): เรียกหลัง verifyOtp; ต้องมี amr otp ที่สร้างหลัง challenge
// ---------------------------------------------------------------------------
async function doStepUpComplete(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const jwt = bearer(req);
  if (!jwt) throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  const challengeId = uuid(body.challenge_id);

  const anon = anonClient();
  const { data: userData, error: userError } = await anon.auth.getUser(jwt);
  if (userError || !userData?.user) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้องหรือหมดอายุ");
  }
  const authUser = userData.user;

  const svc = serviceClient();
  const ch = await loadChallengeFor(svc, challengeId, authUser.id, STEP_UP_CHALLENGE_PURPOSES);
  if (!amrFreshOtp(decodeJwtClaims(jwt), ch.created_at, ["otp"])) {
    throw new AppError("SESSION_MISMATCH", 403, "เซสชันไม่ได้ผ่านการยืนยัน OTP ล่าสุด");
  }
  const sessionId = sessionIdOf(jwt);

  const { data: userRow } = await svc
    .from("users")
    .select("id, status")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();
  const row = userRow as { id: number; status: string } | null;
  if (!row || row.status !== "active") {
    throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  }

  // session ที่เพิ่งยืนยัน OTP ต้องผูก 2FA ด้วย ไม่เช่นนั้นแอปจะใช้ RPC ไม่ได้หลังเปลี่ยนเซสชัน
  const { error: bindError } = await svc.rpc("svc_2fa_session_bind", {
    p_session_id: sessionId,
    p_auth_user_id: authUser.id,
    p_method: "login_otp",
    p_ip: ip,
    p_user_agent: null,
  });
  if (bindError) {
    console.error("step_up_complete bind 2fa error:", bindError.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  const grantPurpose = STEP_UP_CHALLENGE_TO_GRANT.get(ch.purpose);
  if (!grantPurpose) {
    throw new AppError("CHALLENGE_INVALID", 409, "คำขอนี้ไม่ถูกต้องหรือถูกใช้ไปแล้ว");
  }
  const { data: expiresAt, error: grantError } = await svc.rpc("svc_step_up_grant", {
    p_user_id: row.id,
    p_purpose: grantPurpose,
    p_session_id: sessionId,
  });
  if (grantError || !expiresAt) {
    console.error("svc_step_up_grant error:", grantError?.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  await svc.rpc("svc_challenge_update", {
    p_id: ch.id,
    p_patch: { status: "completed", completed_session_id: sessionId },
  });

  await audit({
    actorUserId: row.id,
    actorKind: "user",
    action: "auth.step_up_granted",
    entityType: "user",
    entityId: String(row.id),
    ip,
    details: { purpose: grantPurpose },
  });

  return { granted: true, expires_at: expiresAt };
}

// ---------------------------------------------------------------------------
// change_email_start (K Q5): ต้องมี step-up (email_change) ที่ยังไม่ใช้
// ส่ง OTP ไปอีเมลใหม่ (GoTrue email change) และแจ้งอีเมลเดิมผ่านการตั้งค่า Secure email change (VERIFY)
// ---------------------------------------------------------------------------
async function gotrueChangeEmail(jwt: string, newEmail: string): Promise<Response> {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  return await fetch(`${url}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: newEmail }),
  });
}

async function doChangeEmailStart(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const { profile, authUser, jwt, sessionId } = await requireUser(req);
  const newEmail = validateEmail(body.new_email);
  if (profile.email && newEmail === profile.email.toLowerCase()) {
    throw new AppError("VALIDATION_ERROR", 400, "อีเมลนี้เป็นอีเมลปัจจุบันอยู่แล้ว");
  }

  await assertLimit(`change_email:u${profile.id}`, 3600, 3, { failClosed: true });
  await assertLimit(`change_email:ip:${ip ?? "unknown"}`, 3600, 10, { failClosed: true });

  const svc = serviceClient();
  const { data: taken } = await svc
    .from("users")
    .select("id")
    .ilike("email", escapeLike(newEmail))
    .maybeSingle();
  if (taken) {
    throw new AppError("EMAIL_TAKEN", 409, "อีเมลนี้มีคนใช้แล้ว");
  }

  // step-up ใช้ครั้งเดียว (K Q6) — consume ก่อนส่ง OTP เพื่อไม่ให้ใช้ step-up ซ้ำส่งอีเมลได้หลายรอบ
  const { data: consumed, error: consumeError } = await svc.rpc("svc_step_up_consume", {
    p_user_id: profile.id,
    p_purpose: "email_change",
    p_session_id: sessionId || null,
  });
  if (consumeError) {
    console.error("svc_step_up_consume error:", consumeError.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  if (consumed !== true) {
    throw new AppError("STEP_UP_REQUIRED", 403, "กรุณายืนยันตัวตนด้วยรหัส OTP อีกครั้งก่อนทำรายการนี้");
  }

  const upstream = await gotrueChangeEmail(jwt, newEmail);
  if (!upstream.ok) {
    const text = (await upstream.text()).toLowerCase();
    if (upstream.status === 422 || text.includes("already")) {
      throw new AppError("EMAIL_TAKEN", 409, "อีเมลนี้มีคนใช้แล้ว");
    }
    console.error("change_email_start gotrue status:", upstream.status);
    throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง");
  }

  const { data: challenge, error: chErr } = await svc.rpc("svc_challenge_create", {
    p_auth_user_id: authUser.id,
    p_purpose: "change_email",
    p_email: newEmail,
    p_ip: ip,
  });
  if (chErr || !challenge) {
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  const challengeId = (challenge as { id: string }).id;

  await svc.rpc("svc_challenge_update", {
    p_id: challengeId,
    p_patch: { status: "otp_sent", last_otp_sent_at: new Date().toISOString(), otp_sends: 1 },
  });

  await audit({
    actorUserId: profile.id,
    actorKind: "user",
    action: "auth.change_email_start",
    entityType: "user",
    entityId: String(profile.id),
    ip,
    details: { new_email: maskEmail(newEmail) },
  });

  return { step: "otp", challenge_id: challengeId, masked_email: maskEmail(newEmail) };
}

// ---------------------------------------------------------------------------
// change_email_complete (K Q5): เรียกหลัง verifyOtp ของอีเมลใหม่ (amr otp ใหม่กว่า challenge)
// ---------------------------------------------------------------------------
async function doChangeEmailComplete(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const jwt = bearer(req);
  if (!jwt) throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  const challengeId = uuid(body.challenge_id);

  const anon = anonClient();
  const { data: userData, error: userError } = await anon.auth.getUser(jwt);
  if (userError || !userData?.user) {
    throw new AppError("NOT_AUTHENTICATED", 401, "เซสชันไม่ถูกต้องหรือหมดอายุ");
  }
  const authUser = userData.user;

  const svc = serviceClient();
  const ch = await loadChallengeFor(svc, challengeId, authUser.id, ["change_email"]);
  if (!ch.email) {
    throw new AppError("CHALLENGE_INVALID", 409, "คำขอนี้ไม่ถูกต้องหรือถูกใช้ไปแล้ว");
  }
  // OTP ของอีเมลใหม่ต้องถูกยืนยันหลังเริ่มคำขอ (VERIFY: amr method ของ email_change verify)
  if (!amrFreshOtp(decodeJwtClaims(jwt), ch.created_at, ["otp", "email_change"])) {
    throw new AppError("SESSION_MISMATCH", 403, "เซสชันไม่ได้ผ่านการยืนยัน OTP ล่าสุด");
  }
  const sessionId = sessionIdOf(jwt);

  const { data: userRow } = await svc
    .from("users")
    .select("id, email, status")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();
  const row = userRow as { id: number; email: string | null; status: string } | null;
  if (!row || row.status !== "active") {
    throw new AppError("NOT_AUTHENTICATED", 401, "กรุณาเข้าสู่ระบบ");
  }

  const { data: taken } = await svc
    .from("users")
    .select("id")
    .ilike("email", escapeLike(ch.email))
    .neq("id", row.id)
    .maybeSingle();
  if (taken) {
    throw new AppError("EMAIL_TAKEN", 409, "อีเมลนี้มีคนใช้แล้ว");
  }

  // พิสูจน์การครอบครองอีเมลใหม่: GoTrue เปลี่ยนอีเมลของผู้ใช้เองหลัง verifyOtp(email_change)
  // เท่านั้น ฟังก์ชันนี้ไม่ตั้งอีเมลให้เอง — ถ้าอีเมลในเซสชันยังไม่ตรงกับคำขอ => ปฏิเสธ (ข้อความทั่วไป)
  if ((authUser.email ?? "").toLowerCase() !== ch.email) {
    throw new AppError("CHALLENGE_INVALID", 409, "ยืนยันอีเมลใหม่ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
  }

  const { error: bindError } = await svc.rpc("svc_2fa_session_bind", {
    p_session_id: sessionId,
    p_auth_user_id: authUser.id,
    p_method: "login_otp",
    p_ip: ip,
    p_user_agent: null,
  });
  if (bindError) {
    console.error("change_email_complete bind 2fa error:", bindError.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  // sync public.users ให้ตรงกับ auth.users (อีเมลจริงถูกเปลี่ยนโดย GoTrue แล้ว)
  const { error: updateErr } = await svc
    .from("users")
    .update({ email: ch.email, email_verified_at: new Date().toISOString(), legacy_needs_email: false })
    .eq("id", row.id);
  if (updateErr) {
    console.error("change_email_complete sync users error:", updateErr.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }

  await svc.rpc("svc_challenge_update", {
    p_id: ch.id,
    p_patch: { status: "completed", completed_session_id: sessionId },
  });

  // แจ้งอีเมลเดิม: ทำผ่าน GoTrue Secure email change (VERIFY ว่าเปิดในโปรเจกต์และ template แจ้งอีเมลเดิม)
  await audit({
    actorUserId: row.id,
    actorKind: "user",
    action: "auth.email_changed",
    entityType: "user",
    entityId: String(row.id),
    ip,
    details: { old_email: row.email ? maskEmail(row.email) : null, new_email: maskEmail(ch.email) },
  });

  return { email: ch.email };
}

// ---------------------------------------------------------------------------
// list_devices / revoke_device / sign_out_everywhere (K Q2)
// ---------------------------------------------------------------------------
async function doListDevices(req: Request): Promise<unknown> {
  const { profile } = await requireUser(req);
  const svc = serviceClient();
  const { data, error } = await svc.rpc("svc_trusted_device_list", { p_user_id: profile.id });
  if (error) {
    console.error("svc_trusted_device_list error:", error.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  const rows = (data as {
    device_id: string; label: string | null; created_at: string; last_used_at: string | null; expires_at: string;
  }[] | null) ?? [];
  return {
    devices: rows.map((r) => ({
      id: r.device_id,
      label: r.label,
      created_at: r.created_at,
      last_used_at: r.last_used_at,
      expires_at: r.expires_at,
    })),
  };
}

async function doRevokeDevice(req: Request, body: Body, ip: string | null): Promise<unknown> {
  const { profile } = await requireUser(req);
  const deviceId = uuid(body.device_id);
  const svc = serviceClient();
  const { data, error } = await svc.rpc("svc_trusted_device_revoke", {
    p_user_id: profile.id,
    p_device_id: deviceId,
  });
  if (error) {
    console.error("svc_trusted_device_revoke error:", error.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  if (data !== true) {
    throw new AppError("NOT_FOUND", 404, "ไม่พบอุปกรณ์นี้");
  }
  await audit({
    actorUserId: profile.id,
    actorKind: "user",
    action: "auth.device_revoked",
    entityType: "user",
    entityId: String(profile.id),
    ip,
  });
  return { revoked: true };
}

async function doSignOutEverywhere(req: Request, ip: string | null): Promise<unknown> {
  const { profile, authUser } = await requireUser(req);
  const svc = serviceClient();
  const { error: devErr } = await svc.rpc("svc_trusted_device_revoke_all", { p_user_id: profile.id });
  if (devErr) {
    console.error("svc_trusted_device_revoke_all error:", devErr.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  const { error: sessErr } = await svc.rpc("svc_revoke_user_sessions", { p_auth_user_id: authUser.id });
  if (sessErr) {
    console.error("svc_revoke_user_sessions error:", sessErr.message);
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  await audit({
    actorUserId: profile.id,
    actorKind: "user",
    action: "auth.sign_out_everywhere",
    entityType: "user",
    entityId: String(profile.id),
    ip,
  });
  return { signed_out: true };
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
Deno.serve(handler(async (req: Request): Promise<Response> => {
  const body = await readJson<Body>(req);
  const ip = clientIp(req);

  if (!body || typeof body.action !== "string") {
    throw new AppError("VALIDATION_ERROR", 400, "ต้องระบุ action");
  }

  switch (body.action) {
    case "register":
      return ok(await doRegister(body, ip));
    case "signup_complete":
      return ok(await doSignupComplete(req, body, ip));
    case "login_start":
      return ok(await doLoginStart(body, ip));
    case "legacy_set_email":
      return ok(await doLegacySetEmail(body, ip));
    case "resend_otp":
      return ok(await doResendOtp(body));
    case "login_complete":
      return ok(await doLoginComplete(req, body, ip));
    case "recover_start":
      return ok(await doRecoverStart(body, ip));
    case "recover_complete":
      return ok(await doRecoverComplete(body, ip));
    case "step_up_start":
      return ok(await doStepUpStart(req, body, ip));
    case "step_up_complete":
      return ok(await doStepUpComplete(req, body, ip));
    case "change_email_start":
      return ok(await doChangeEmailStart(req, body, ip));
    case "change_email_complete":
      return ok(await doChangeEmailComplete(req, body, ip));
    case "list_devices":
      return ok(await doListDevices(req));
    case "revoke_device":
      return ok(await doRevokeDevice(req, body, ip));
    case "sign_out_everywhere":
      return ok(await doSignOutEverywhere(req, ip));
    default:
      throw new AppError("VALIDATION_ERROR", 400, "ไม่รู้จัก action นี้");
  }
}));
