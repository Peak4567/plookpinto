// supabase/functions/_shared/carriers/thailandpost.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.7 (ทุกจุดที่มาร์ก VERIFY อ้างอิง
// https://track.thailandpost.co.th/developerGuide ซึ่งทีมไม่สามารถทดสอบจริงได้)

import type {
  CarrierAdapter,
  CarrierTrackContext,
  CarrierTrackEvent,
  CarrierTrackResult,
  ShipmentStatus,
} from "./types.ts";

const TOKEN_URL = "https://trackapi.thailandpost.co.th/post/api/v1/authenticate/token";
const TRACK_URL = "https://trackapi.thailandpost.co.th/post/api/v1/track";

// VERIFY (E.7): รหัสสถานะของไปรษณีย์ไทยอาจเปลี่ยนแปลงได้โดยไม่แจ้งล่วงหน้า
// ให้ Peak4567 ตรวจกับเอกสารจริงก่อน go-live
const STATUS_MAP: Record<string, ShipmentStatus> = {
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

function mapStatus(code: string | number | null | undefined): ShipmentStatus {
  if (code === null || code === undefined) return "unknown";
  return STATUS_MAP[String(code)] ?? "unknown";
}

/**
 * ไปรษณีย์ไทยส่งวันที่มาเป็น "dd/MM/yyyy HH:mm:ss+07:00" และปีมักเป็น
 * พุทธศักราช (พ.ศ. = ค.ศ. + 543) — VERIFY กับข้อมูลจริงก่อน go-live
 * (E.7: "year likely Buddhist Era ⇒ subtract 543 when > 2400").
 * คืนค่าเป็น ISO 8601 (UTC) เสมอ; ถ้า parse ไม่ได้ ให้คืนค่าดิบกลับไป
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

function parseExpire(expire: string): Date {
  // VERIFY (E.7): รูปแบบ expire ที่แน่นอนคือ "YYYY-MM-DD HH:mm:ss..." ถือว่าเป็นเวลา
  // Asia/Bangkok ถ้าไม่มี offset มาด้วย
  const normalized = expire.includes("T") ? expire : expire.replace(" ", "T");
  const hasOffset = /[+-]\d{2}:?\d{2}$|Z$/.test(normalized);
  const withOffset = hasOffset ? normalized : `${normalized}+07:00`;
  const d = new Date(withOffset);
  if (isNaN(d.getTime())) {
    // parse ไม่ได้: กันพลาดด้วยการแคชสั้น ๆ 1 วัน เพื่อให้ re-auth ใหม่เร็ว ๆ นี้
    return new Date(Date.now() + 24 * 60 * 60 * 1000);
  }
  return d;
}

async function fetchToken(apiKey: string): Promise<{ token: string; expire: string }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`thailand_post_token_http_${res.status}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!body?.token) {
    throw new Error("thailand_post_token_missing");
  }
  return { token: String(body.token), expire: String(body.expire ?? "") };
}

async function getValidToken(apiKey: string, ctx: CarrierTrackContext): Promise<string> {
  const cached = await ctx.getToken();
  if (cached) return cached;
  const { token, expire } = await fetchToken(apiKey);
  const expiresAt = parseExpire(expire);
  // แคชจนกว่าจะถึง expire - 1 วัน ตาม E.7
  const cacheUntil = new Date(expiresAt.getTime() - 24 * 60 * 60 * 1000);
  await ctx.saveToken(token, cacheUntil.getTime() > Date.now() ? cacheUntil : expiresAt);
  return token;
}

async function trackBatch(
  barcodes: string[],
  token: string,
): Promise<Record<string, CarrierTrackResult>> {
  const res = await fetch(TRACK_URL, {
    method: "POST",
    headers: {
      Authorization: `Token ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status: "all", language: "TH", barcode: barcodes }),
  });
  if (!res.ok) {
    throw new Error(`thailand_post_track_http_${res.status}`);
  }
  const body = await res.json().catch(() => ({}));
  const items = (body?.response?.items ?? {}) as Record<string, unknown[]>;
  const out: Record<string, CarrierTrackResult> = {};

  for (const barcode of barcodes) {
    const rawEvents: unknown[] = Array.isArray(items[barcode]) ? items[barcode] : [];
    const events: CarrierTrackEvent[] = rawEvents.map((raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const code = (r.status ?? r.status_code) as string | number | undefined;
      const dateRaw = (r.status_date ?? r.statusDate) as string | undefined;
      return {
        event_at: dateRaw ? normalizeThaiPostDate(dateRaw) : new Date().toISOString(),
        status: mapStatus(code),
        carrier_status_code: code !== undefined ? String(code) : "",
        description: String(r.status_description ?? r.statusDescription ?? ""),
        location: typeof r.location === "string" ? r.location : null,
        raw: r,
      };
    });
    events.sort((a, b) => a.event_at.localeCompare(b.event_at));
    const latest = events[events.length - 1];
    out[barcode] = { status: latest ? latest.status : "unknown", events };
  }
  return out;
}

export const thailandPostAdapter: CarrierAdapter = {
  code: "thailand_post",
  async track(trackingNos, ctx) {
    if (trackingNos.length === 0) return {};
    // VERIFY (E.7 shipment-poll note): จำกัด barcode ต่อคำขอที่ ≤ 100 เพื่อความปลอดภัย
    const CHUNK = 100;
    const out: Record<string, CarrierTrackResult> = {};
    for (let i = 0; i < trackingNos.length; i += CHUNK) {
      const chunk = trackingNos.slice(i, i + CHUNK);
      const token = await getValidToken(ctx.apiKey, ctx);
      try {
        Object.assign(out, await trackBatch(chunk, token));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("http_401")) {
          // โทเคนอาจหมดอายุฝั่งเซิร์ฟเวอร์ก่อนเวลาที่แคชไว้ ลองขอใหม่หนึ่งครั้ง
          const fresh = await fetchToken(ctx.apiKey);
          const expiresAt = parseExpire(fresh.expire);
          await ctx.saveToken(fresh.token, new Date(expiresAt.getTime() - 24 * 60 * 60 * 1000));
          Object.assign(out, await trackBatch(chunk, fresh.token));
        } else {
          throw err;
        }
      }
    }
    return out;
  },
};
