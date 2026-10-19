// supabase/functions/track-shipment/index.ts — BE-13 (ติดตามพัสดุ: แสดงผลอย่างเดียว)
//
// verify_jwt = true + requireUser() (ยืนยัน 2FA-bound session ซ้ำในโค้ด)
// สิทธิ์: get_order_tracking_target ใช้ app.can_view_order (ผู้ซื้อ / ผู้ขายของออเดอร์ / แอดมิน) ด้วย JWT ของผู้เรียก
//
// ข้อห้าม (ผูกมัด): ฟังก์ชันนี้ "ไม่" เปลี่ยนสถานะออเดอร์ ไม่ปล่อยเงิน ไม่แก้ตาราง orders
//   - เขียนได้เฉพาะแคชเหตุการณ์ผ่าน svc_tracking_cache_put (order_tracking_cache)
//   - การเปลี่ยนสถานะเป็นของ verify-shipment / mark_order_handed_to_carrier เท่านั้น
//
// แคช: TTL 15 นาทีต่อออเดอร์ (ตรงเลขพัสดุ); ดึง API ใหม่ได้ไม่เกิน 1 ครั้งต่อนาทีต่อออเดอร์ (svc_rate_limit_hit)
//   - แคชยังสดอยู่ => คืนแคช (stale:false)
//   - API ล่ม/ถูกจำกัดความถี่ แต่มีแคชเก่า => คืนแคชพร้อม stale:true
//   - ไม่มีแคชและดึงไม่ได้ => 502 UPSTREAM_ERROR / 429 RATE_LIMITED
//
// Request:  POST /functions/v1/track-shipment   Authorization: Bearer <access_token>
//           Body: { "order_id": 123 }
// Response: 200 { ok:true, data:{ order_id, trackable, delivery_method, carrier, tracking_number, status,
//                                  events:[{at,status,description,location}], fetched_at, stale } }
//           trackable=false เมื่อไม่ใช่ออเดอร์ home, ยังไม่มีเลขพัสดุ, หรือ carrier ที่ยังไม่มี API (events = [])
//
// Secrets: THAILANDPOST_API_KEY (ค่าเดียวกับ verify-shipment) — ห้าม log secret/token/เลขพัสดุเต็ม
import { handler, ok, readJson } from "../_shared/http.ts";
import { AppError, MESSAGES_TH } from "../_shared/errors.ts";
import { requireUser } from "../_shared/auth.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { trackThailandPost } from "../_shared/thailandpost.ts";
import type { TrackEventOut } from "../_shared/thailandpost.ts";

const CACHE_TTL_MS = 15 * 60 * 1000;
const REFRESH_WINDOW_SECONDS = 60;
const CARRIER_THAILANDPOST = "thailandpost";

interface TrackRequestBody {
  order_id: number;
}

interface TrackingTarget {
  order_id: number;
  delivery_method: string;
  status: string;
  trackable: boolean;
  tracking_number: string | null;
  carrier: string | null;
}

interface CachedTrack {
  status: string;
  events: TrackEventOut[];
  fetched_at: string;
}

function mapTargetError(error: { message?: string; details?: string; code?: string }): AppError {
  const detail = String(error.details ?? "");
  const code = String(error.code ?? "");
  if (detail === "NOT_FOUND") return new AppError("NOT_FOUND", 404, MESSAGES_TH.NOT_FOUND);
  if (detail === "VALIDATION_ERROR") return new AppError("VALIDATION_ERROR", 400, MESSAGES_TH.VALIDATION_ERROR);
  if (code === "28000") return new AppError("NOT_AUTHENTICATED", 401, MESSAGES_TH.NOT_AUTHENTICATED);
  if (code === "42501") return new AppError("FORBIDDEN", 403, MESSAGES_TH.FORBIDDEN);
  console.error("track-shipment: get_order_tracking_target failed", code);
  return new AppError("INTERNAL", 500, MESSAGES_TH.INTERNAL);
}

function isFresh(cached: CachedTrack | null): boolean {
  if (!cached) return false;
  const t = Date.parse(cached.fetched_at);
  return Number.isFinite(t) && Date.now() - t < CACHE_TTL_MS;
}

Deno.serve(
  handler(async (req) => {
    await requireUser(req);

    const body = await readJson<TrackRequestBody>(req);
    const orderId = Number(body?.order_id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new AppError("VALIDATION_ERROR", 400, MESSAGES_TH.VALIDATION_ERROR);
    }

    // 1) สิทธิ์ + ข้อมูลพัสดุ ผ่าน JWT ของผู้เรียก (RPC ตรวจ can_view_order เอง)
    const client = userClient(req);
    const { data, error } = await client.rpc("get_order_tracking_target", { p_order_id: orderId });
    if (error) throw mapTargetError(error);

    const target = data as TrackingTarget | null;
    if (!target) throw new AppError("NOT_FOUND", 404, MESSAGES_TH.NOT_FOUND);

    const base = {
      order_id: target.order_id,
      delivery_method: target.delivery_method,
      status: target.status,
      carrier: target.carrier,
      tracking_number: target.tracking_number,
    };

    if (!target.trackable || !target.tracking_number) {
      return ok({ ...base, trackable: false, events: [], fetched_at: null, stale: false });
    }

    if (target.carrier !== CARRIER_THAILANDPOST) {
      // ผู้ให้บริการที่ยังไม่มี API: แสดงเลขพัสดุอย่างเดียว ไม่เรียกภายนอก
      return ok({ ...base, trackable: false, events: [], fetched_at: null, stale: false });
    }

    const trackingNo = target.tracking_number;
    const service = serviceClient();

    // 2) แคช
    const { data: cachedRaw, error: cacheErr } = await service.rpc("svc_tracking_cache_get", {
      p_order_id: orderId,
      p_tracking_number: trackingNo,
    });
    if (cacheErr) {
      console.error("track-shipment: cache read failed");
    }
    const cached = (cachedRaw ?? null) as CachedTrack | null;

    const respond = (c: CachedTrack, stale: boolean) =>
      ok({
        ...base,
        trackable: true,
        status: c.status,
        events: (c.events ?? []).slice(0, 50),
        fetched_at: c.fetched_at,
        stale,
      });

    if (isFresh(cached)) return respond(cached!, false);

    // 3) จำกัดความถี่การดึง API ต่อออเดอร์ (fail-open ของตัวนับ: ถ้านับไม่ได้ให้ถือว่าอนุญาต)
    const { data: allowed, error: rlErr } = await service.rpc("svc_rate_limit_hit", {
      p_bucket: `track:${orderId}`,
      p_window_seconds: REFRESH_WINDOW_SECONDS,
      p_max: 1,
    });
    const canCall = rlErr ? true : allowed === true;
    if (!canCall) {
      if (cached) return respond(cached, true);
      throw new AppError("RATE_LIMITED", 429, MESSAGES_TH.RATE_LIMITED);
    }

    // 4) ดึงจากไปรษณีย์ไทยแล้วแคชไว้ (ไม่เขียนตาราง orders)
    try {
      const result = await trackThailandPost(trackingNo);
      const { error: putErr } = await service.rpc("svc_tracking_cache_put", {
        p_order_id: orderId,
        p_tracking_number: trackingNo,
        p_carrier: CARRIER_THAILANDPOST,
        p_status: result.status,
        p_events: result.events,
      });
      if (putErr) console.error("track-shipment: cache write failed");

      return ok({
        ...base,
        trackable: true,
        status: result.status,
        events: result.events,
        fetched_at: new Date().toISOString(),
        stale: false,
      });
    } catch (err) {
      // ความล้มเหลวของต้นทาง: คืนแคชเก่าพร้อมธง stale ถ้ามี (ไม่ล้ม request ทั้งหมด)
      console.error("track-shipment: upstream failed", err instanceof AppError ? err.code : "UNKNOWN");
      if (cached) return respond(cached, true);
      if (err instanceof AppError) throw err;
      throw new AppError("UPSTREAM_ERROR", 502, MESSAGES_TH.UPSTREAM_ERROR);
    }
  }),
);
