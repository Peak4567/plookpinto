// supabase/functions/auth-flow/index.ts
// Owner: BE-1
// verify_jwt = false (ตั้งใน supabase/config.toml) — ฟังก์ชันนี้ตรวจสอบ
// รหัสผ่าน/OTP/เซสชันเองตามแต่ action ไม่ได้พึ่ง Supabase gateway JWT guard
//
// Implement ทุก action ตาม DESIGN-V2.md E.1 (ดู B.4 สำหรับลำดับขั้นตอนแบบ
// บรรยาย) — error ทุกตัวใช้ AppError (code, status, ข้อความไทย) ตาม E.0
//
// หมายเหตุ/การตัดสินใจที่ต้อง VERIFY ก่อน go-live (ระบุไว้แต่ละจุดในโค้ด):
//   - amr claim shape ของ GoTrue (คาดว่าเป็น [{method:'otp', timestamp}])
//   - ใช้ JWT claim "iat" แทนการ query auth.sessions.created_at ตรง ๆ
//     (ตาราง auth.sessions ไม่ถูก expose ผ่าน PostgREST โดย default)
//   - verifyOtp({type:'email'}) สำหรับ signup confirm; ถ้า GoTrue ปฏิเสธ
//     ให้ลอง type:'signup' ฝั่ง client (ทำในแอป ไม่ใช่ในฟังก์ชันนี้)

import { handler, ok, readJson, clientIp } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { createClient } from "../_shared/deps.ts";
import { anonClient, serviceClient } from "../_shared/clients.ts";
import { assertLimit, hit } from "../_shared/ratelimit.ts";
import { audit } from "../_shared/audit.ts";
import { str, email as validateEmail, maskEmail } from "../_shared/validate.ts";
import { bearer, decodeJwtClaims } from "../_shared/auth.ts";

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
// V3 (BE-2): consent helpers — เอกสารกฎหมาย (ข้อกำหนด / นโยบายความเป็นส่วนตัว)
// ---------------------------------------------------------------------------
const CONSENT_REQUIRED_MSG = "กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ";
const CONSENT_OUTDATED_MSG = "เอกสารมีการอัปเดต กรุณาอ่านและยอมรับเวอร์ชันล่าสุด";

interface LegalVersions {
  terms: number;
  privacy: number;
  seller_mou: number;
}

// เวอร์ชันปัจจุบันจาก DB (ไม่เชื่อค่าที่ client ส่งมา)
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

// อ่านเวอร์ชันที่ผู้ใช้ยอมรับจาก body — ไม่ครบ/ไม่ใช่จำนวนเต็มบวก ⇒ CONSENT_REQUIRED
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

// เวอร์ชันที่ยอมรับต้องตรงกับเวอร์ชันปัจจุบันทั้งสองฉบับ ไม่เช่นนั้น ⇒ CONSENT_OUTDATED (409)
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

// ip ส่งเข้า inet ของ DB เฉพาะรูปแบบที่ถูกต้องเท่านั้น (ไม่ทำให้ signup พังเพราะ header แปลก ๆ)
function ipForDb(ip: string | null): string | null {
  return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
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

  // V3 (BE-2): ต้องยอมรับเอกสารเวอร์ชันปัจจุบัน — ขั้นนี้ยังไม่บันทึกอะไร (บันทึกตอน signup_complete)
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
    .ilike("username", username)
    .maybeSingle();
  if (existingUsername) {
    throw new AppError("USERNAME_TAKEN", 409, "ชื่อผู้ใช้นี้มีคนใช้แล้ว");
  }

  const { data: existingEmail } = await svc
    .from("users")
    .select("id")
    .ilike("email", emailInput)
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
    if (msg.includes("already registered") || msg.includes("already exists")) {
      // อีเมลสมัครไปแล้วแต่ยังไม่ยืนยัน (idempotent) — ส่ง OTP อีกครั้งแทน
      await anon.auth.resend({ type: "signup", email: emailInput });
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

  // V3 (BE-2): ตรวจการยอมรับเอกสารอีกครั้งก่อนผูกเซสชัน (client metadata ไม่ถูกเชื่อถือ)
  // ถ้าขั้นนี้ล้มเหลว จะไม่มีการผูกเซสชันเกิดขึ้น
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
    const msg = consentError.message ?? "";
    if (msg.includes("CONSENT_OUTDATED")) {
      throw new AppError("CONSENT_OUTDATED", 409, CONSENT_OUTDATED_MSG, {
        current: { terms: currentLegal.terms, privacy: currentLegal.privacy },
      });
    }
    if (msg.includes("CONSENT_REQUIRED")) {
      throw new AppError("CONSENT_REQUIRED", 400, CONSENT_REQUIRED_MSG);
    }
    console.error("signup_complete record consents error:", msg);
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
  // เพิกถอน session รหัสผ่านทันที — ไม่ให้ session นี้หลุดออกไปจากเซิร์ฟเวอร์เด็ดขาด
  await svc.auth.admin.signOut(signInData.session.access_token, "local");

  if (user.status === "suspended") {
    throw new AppError("ACCOUNT_SUSPENDED", 403, "บัญชีนี้ถูกระงับการใช้งาน");
  }

  if (user.level !== "admin") {
    const { data: settings } = await svc
      .from("system_settings")
      .select("is_maintenance_mode")
      .eq("id", 1)
      .maybeSingle();
    if (settings?.is_maintenance_mode) {
      throw new AppError("MAINTENANCE_MODE", 503, "ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่อีกครั้ง");
    }
  }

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
    .ilike("email", emailInput)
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
      id: string; email: string | null; status: string; expires_at: string;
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

    const { error: otpError } = await anon.auth.signInWithOtp({ email: ch.email, options: { shouldCreateUser: false } });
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

  await audit({
    actorUserId: userRow ? (userRow as { id: number }).id : null,
    actorKind: "user",
    action: "auth.login",
    entityType: "user",
    entityId: userRow ? String((userRow as { id: number }).id) : undefined,
    ip,
  });

  return { profile: await getMyProfileWithJwt(jwt) };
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

  await svc.rpc("svc_revoke_user_sessions", { p_auth_user_id: user.auth_user_id });

  await audit({ actorUserId: user.id, actorKind: "user", action: "auth.password_reset", entityType: "user", entityId: String(user.id), ip });

  return { reset: true };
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
    default:
      throw new AppError("VALIDATION_ERROR", 400, "ไม่รู้จัก action นี้");
  }
}));
