// _shared/fcm.ts
// Owner: BE-7 (ดัดแปลงจาก V3 BE-10)
//
// FCM HTTP v1 sender (DESIGN-V3.md D.2)
//   - service account JSON อยู่ใน Edge secret FCM_SERVICE_ACCOUNT (ทั้งไฟล์ JSON)
//   - สร้าง JWT (RS256 ด้วย WebCrypto) → แลก access token ที่ oauth2.googleapis.com
//   - ส่งที่ https://fcm.googleapis.com/v1/projects/{project_id}/messages:send
//
// กฎความปลอดภัย: ห้าม log private_key, access token, JWT, หรือ device token
// ข้อความ error ที่คืนออกไปเป็นรหัสสั้น ๆ เท่านั้น (เช่น FCM_UNREGISTERED)
//
// VERIFY: endpoint / scope / error codes ตรวจกับเอกสาร Google ก่อน deploy จริง (DESIGN-V3.md I.4)

export interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export type FcmResult =
  | { ok: true }
  | { ok: false; retry: boolean; invalidToken: boolean; error: string };

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const REQUEST_TIMEOUT_MS = 10_000;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

/**
 * อ่าน FCM_SERVICE_ACCOUNT จาก env แล้ว parse ดู field ที่จำเป็น
 * คืน null ถ้าไม่ได้ตั้งค่าหรือรูปแบบไม่ถูกต้อง (ไม่ log เนื้อหาใด ๆ)
 */
export function loadServiceAccount(): FcmServiceAccount | null {
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<FcmServiceAccount> | null;
    if (
      parsed && typeof parsed.project_id === "string" && parsed.project_id.length > 0 &&
      typeof parsed.client_email === "string" && parsed.client_email.length > 0 &&
      typeof parsed.private_key === "string" && parsed.private_key.length > 0
    ) {
      return {
        project_id: parsed.project_id,
        client_email: parsed.client_email,
        private_key: parsed.private_key,
      };
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Access token (cache ใน module scope จนกว่าจะเหลือน้อยกว่า 60 วินาที)
// ---------------------------------------------------------------------------

interface AccessTokenValue {
  token: string;
  expiresAt: number;
}

let cachedToken: { key: string; value: AccessTokenValue } | null = null;
let pendingToken: { key: string; promise: Promise<AccessTokenValue> } | null = null;

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const normalized = pem.replace(/\\n/g, "\n");
  const body = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function fetchAccessToken(sa: FcmServiceAccount): Promise<AccessTokenValue> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64UrlEncode(JSON.stringify({
    iss: sa.client_email,
    scope: FCM_SCOPE,
    aud: TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const signingInput = `${header}.${claims}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput),
  );
  const assertion = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    // ไม่ log body (อาจมีข้อมูลที่ไม่ควรออกนอกระบบ)
    throw new Error(`oauth_http_${res.status}`);
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new Error("oauth_no_access_token");
  }
  const lifetimeMs = (json.expires_in ?? 3600) * 1000;
  return { token: json.access_token, expiresAt: Date.now() + lifetimeMs };
}

/** ล้าง access token ที่ cache ไว้ (เรียกเมื่อ FCM ตอบ 401/403) */
export function invalidateAccessToken(): void {
  cachedToken = null;
}

/** คืน access token สำหรับ FCM; cache ตาม client_email จนกว่าจะใกล้หมดอายุ */
export async function getAccessToken(sa: FcmServiceAccount): Promise<string> {
  if (
    cachedToken && cachedToken.key === sa.client_email &&
    cachedToken.value.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()
  ) {
    return cachedToken.value.token;
  }

  if (!pendingToken || pendingToken.key !== sa.client_email) {
    const promise = fetchAccessToken(sa);
    pendingToken = { key: sa.client_email, promise };
    promise
      .then((value) => {
        cachedToken = { key: sa.client_email, value };
      }, () => {
        // error ถูกส่งต่อให้ผู้เรียกผ่าน await ด้านล่าง
      })
      .finally(() => {
        if (pendingToken && pendingToken.promise === promise) {
          pendingToken = null;
        }
      });
  }
  const current = pendingToken.promise;
  return (await current).token;
}

// ---------------------------------------------------------------------------
// Send
// ---------------------------------------------------------------------------

function invalid(error: string): FcmResult {
  return { ok: false, retry: false, invalidToken: true, error };
}

function retryable(error: string): FcmResult {
  return { ok: false, retry: true, invalidToken: false, error };
}

function permanent(error: string): FcmResult {
  return { ok: false, retry: false, invalidToken: false, error };
}

interface FcmErrorBody {
  error?: {
    status?: string;
    message?: string;
    details?: Array<{ errorCode?: string }>;
  };
}

/**
 * ส่งข้อความหนึ่งข้อความไปยัง device token หนึ่งตัว
 * mapping ตาม DESIGN-V3.md D.2:
 *   200 ⇒ ok
 *   404 / NOT_FOUND / UNREGISTERED / 400 INVALID_ARGUMENT ที่พูดถึง token ⇒ invalidToken
 *   401 / 403 ⇒ ล้าง cache access token, retry
 *   429 / 5xx / network / timeout ⇒ retry
 *   4xx อื่น ⇒ ไม่ retry
 */
export async function sendFcm(
  sa: FcmServiceAccount,
  token: string,
  msg: { title: string; body: string; data: Record<string, string> },
): Promise<FcmResult> {
  let accessToken: string;
  try {
    accessToken = await getAccessToken(sa);
  } catch {
    return retryable("OAUTH_FAILED");
  }

  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: msg.title, body: msg.body },
          data: msg.data,
          android: {
            priority: "HIGH",
            notification: { channel_id: "default" },
          },
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return retryable("FCM_NETWORK");
  }

  if (res.ok) {
    await res.body?.cancel();
    return { ok: true };
  }

  let body: FcmErrorBody | null = null;
  try {
    body = (await res.json()) as FcmErrorBody;
  } catch {
    body = null;
  }
  const fcmStatus = body?.error?.status ?? "";
  const message = body?.error?.message ?? "";
  const detailCodes = (body?.error?.details ?? []).map((d) => d.errorCode ?? "");
  const code = res.status;

  if (
    code === 404 || fcmStatus === "NOT_FOUND" || fcmStatus === "UNREGISTERED" ||
    detailCodes.includes("UNREGISTERED")
  ) {
    return invalid("FCM_UNREGISTERED");
  }
  if (code === 400 && fcmStatus === "INVALID_ARGUMENT" && /token/i.test(message)) {
    return invalid("FCM_INVALID_TOKEN");
  }
  if (code === 401 || code === 403) {
    invalidateAccessToken();
    return retryable(`FCM_HTTP_${code}`);
  }
  if (code === 429 || code >= 500) {
    return retryable(`FCM_HTTP_${code}`);
  }
  return permanent(`FCM_${fcmStatus || `HTTP_${code}`}`);
}
