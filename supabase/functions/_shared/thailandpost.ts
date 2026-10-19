// _shared/thailandpost.ts — BE-13 (คัดจาก V3 _shared/carriers/thailandpost.ts ขนาดเล็ก)
//
// ใช้โดย track-shipment เท่านั้น (แสดงผลอย่างเดียว: ไม่เขียนตาราง orders ไม่เปลี่ยนสถานะ ไม่ปล่อยเงิน)
// ไม่แก้ verify-shipment ซึ่งเป็นเส้นทางปล่อยเงิน — โค้ดซ้ำเล็กน้อยโดยตั้งใจ
//
// Secret: THAILANDPOST_API_KEY (ค่าเดียวกับ verify-shipment) — ห้าม log ค่านี้หรือ token
// VERIFY: รูปแบบวันที่ (พ.ศ./ค.ศ.), รหัสสถานะ และอายุ token ต้องตรวจกับเอกสารจริงก่อน go-live
//         (https://track.thailandpost.co.th/developerGuide) — ทีมทดสอบกับ API จริงไม่ได้

import { AppError } from "./errors.ts";

const THAILANDPOST_API = "https://trackapi.thailandpost.co.th/post/api/v1";
const MAX_EVENTS = 50;

export interface TrackEventOut {
  at: string;
  status: string;
  description: string;
  location: string | null;
}

export interface TrackResultOut {
  status: string;
  events: TrackEventOut[];
}

// รหัสสถานะไปรษณีย์ไทย -> สถานะกลาง (ค่าที่ไม่รู้จัก = unknown)
const STATUS_MAP: Record<string, string> = {
  "101": "info_received",
  "102": "info_received",
  "103": "info_received",
  "201": "in_transit",
  "202": "in_transit",
  "206": "in_transit",
  "203": "returned",
  "301": "out_for_delivery",
  "302": "in_transit",
  "401": "failed_attempt",
  "501": "delivered",
};

function mapStatus(code: unknown): string {
  if (code === null || code === undefined) return "unknown";
  return STATUS_MAP[String(code)] ?? "unknown";
}

/**
 * ไปรษณีย์ไทยส่งวันที่เป็น "dd/MM/yyyy HH:mm:ss+07:00" ปีอาจเป็นพุทธศักราช (VERIFY)
 * คืนค่าเป็น ISO 8601 (UTC); parse ไม่ได้ให้คืนค่าดิบ
 */
export function normalizeThaiPostDate(raw: string): string {
  if (!raw) return raw;
  const m = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})(.*)$/);
  if (!m) {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? raw : d.toISOString();
  }
  const [, dd, mm, yyyyRaw, hh, mi, ss, tzRaw] = m;
  let year = parseInt(yyyyRaw, 10);
  if (year > 2400) year -= 543; // พ.ศ. -> ค.ศ.
  const tz = tzRaw && tzRaw.trim() ? tzRaw.trim() : "+07:00";
  const iso = `${String(year).padStart(4, "0")}-${mm}-${dd}T${hh}:${mi}:${ss}${tz}`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toISOString();
}

// token cache ระดับโมดูล (อยู่ได้ตามอายุของ isolate); ไม่เก็บลงฐานข้อมูล
let cachedToken: { token: string; expiresAt: number } | null = null;

function upstreamError(): AppError {
  return new AppError("UPSTREAM_ERROR", 502, "ระบบไปรษณีย์ไทยขัดข้อง กรุณาลองใหม่อีกครั้ง");
}

async function getToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;

  const apiKey = Deno.env.get("THAILANDPOST_API_KEY");
  if (!apiKey) {
    throw new AppError("UPSTREAM_ERROR", 502, "ยังไม่ได้ตั้งค่าการเชื่อมต่อไปรษณีย์ไทย");
  }

  const res = await fetch(`${THAILANDPOST_API}/authenticate/token`, {
    method: "POST",
    headers: { Authorization: `Token ${apiKey}`, "Content-Type": "application/json" },
  });
  if (!res.ok) throw upstreamError();

  const body = (await res.json().catch(() => ({}))) as { token?: string; expire?: string };
  if (!body.token) throw upstreamError();

  // VERIFY: รูปแบบ expire; ถ้า parse ไม่ได้ใช้อายุ 1 ชั่วโมง
  const parsed = body.expire ? new Date(body.expire).getTime() : NaN;
  cachedToken = {
    token: String(body.token),
    expiresAt: Number.isFinite(parsed) ? parsed : Date.now() + 3600_000,
  };
  return cachedToken.token;
}

/** ดึงเหตุการณ์พัสดุหนึ่งชิ้น (เรียงใหม่ไปเก่า ไม่เกิน 50 รายการ) */
export async function trackThailandPost(barcode: string): Promise<TrackResultOut> {
  const token = await getToken();
  const res = await fetch(`${THAILANDPOST_API}/track`, {
    method: "POST",
    headers: { Authorization: `Token ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "all", language: "TH", barcode: [barcode] }),
  });
  if (res.status === 401) {
    // โทเคนหมดอายุฝั่งเซิร์ฟเวอร์ก่อนเวลาที่แคช: ล้างแล้วลองใหม่หนึ่งครั้ง
    cachedToken = null;
    const retry = await fetch(`${THAILANDPOST_API}/track`, {
      method: "POST",
      headers: { Authorization: `Token ${await getToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "all", language: "TH", barcode: [barcode] }),
    });
    if (!retry.ok) throw upstreamError();
    return parseTrack(await retry.json().catch(() => ({})), barcode);
  }
  if (!res.ok) throw upstreamError();
  return parseTrack(await res.json().catch(() => ({})), barcode);
}

function parseTrack(body: unknown, barcode: string): TrackResultOut {
  const b = (body ?? {}) as { response?: { items?: Record<string, unknown[]> } };
  const raw = Array.isArray(b.response?.items?.[barcode]) ? b.response!.items![barcode] : [];

  const events: TrackEventOut[] = raw.map((item) => {
    const r = (item ?? {}) as Record<string, unknown>;
    const code = (r.status ?? r.status_code) as string | number | undefined;
    const dateRaw = String(r.status_date ?? r.statusDate ?? "");
    const at = dateRaw ? normalizeThaiPostDate(dateRaw) : new Date().toISOString();
    return {
      at,
      status: mapStatus(code),
      description: String(r.status_description ?? r.statusDescription ?? "").slice(0, 300),
      location: typeof r.location === "string" && r.location.trim() ? r.location.trim().slice(0, 120) : null,
    };
  });

  // ใหม่ไปเก่า (ISO เปรียบเทียบเป็นสตริงได้)
  events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const limited = events.slice(0, MAX_EVENTS);
  return { status: limited.length > 0 ? limited[0].status : "unknown", events: limited };
}
