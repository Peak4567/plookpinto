// supabase/functions/shipment-track/index.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.7
// verify_jwt = true (ตรวจสิทธิ์ผู้เรียกด้วย JWT ของผู้ใช้เอง)

import { handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireUser } from "../_shared/auth.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { int } from "../_shared/validate.ts";
import { getSecret } from "../_shared/secrets.ts";
import { getCarrierAdapter } from "../_shared/carriers/index.ts";
import type { CarrierTrackContext } from "../_shared/carriers/types.ts";

interface TrackRequestBody {
  order_id: number;
  refresh?: boolean;
}

const STALE_AFTER_MS = 30 * 60 * 1000; // 30 นาที
const MIN_REPOLL_GAP_MS = 10 * 60 * 1000; // 10 นาที

function buildTrackingUrl(template: string | null, trackingNo: string): string | null {
  if (!template) return null;
  return template.replace("{tracking_no}", encodeURIComponent(trackingNo));
}

Deno.serve(
  handler(async (req) => {
    await requireUser(req);
    const body = await readJson<TrackRequestBody>(req);
    const orderId = int(body.order_id, { min: 1 });
    const refresh = body.refresh === true;

    const client = userClient(req);
    const service = serviceClient();

    // ใช้ get_order_detail ของผู้เรียกเองเพื่อยืนยันสิทธิ์ (ผู้ซื้อ/ผู้ขายที่มีสินค้า/แอดมิน)
    // NOT_FOUND ก็ครอบคลุมทั้งกรณีไม่มีออเดอร์จริงและไม่มีสิทธิ์เห็น (ไม่รั่วข้อมูล)
    const { data: orderDetail, error: orderErr } = await client.rpc("get_order_detail", {
      p_order_id: orderId,
    });
    if (orderErr || !orderDetail) {
      throw new AppError("NOT_FOUND", 404, "ไม่พบคำสั่งซื้อ");
    }

    const { data: shipmentRows, error: shipErr } = await service
      .from("shipments")
      .select(
        "id, order_id, shop_id, carrier_code, tracking_no, status, last_event_at, last_polled_at",
      )
      .eq("order_id", orderId);
    if (shipErr) {
      throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาดในการอ่านข้อมูลพัสดุ");
    }

    const { data: carrierRows } = await service
      .from("carriers")
      .select("code, name_th, adapter, tracking_url_template");
    const carrierByCode = new Map((carrierRows ?? []).map((c) => [c.code, c]));

    let stale = false;
    const now = Date.now();

    for (const shipment of shipmentRows ?? []) {
      const carrier = carrierByCode.get(shipment.carrier_code);
      if (!carrier || carrier.adapter === "manual") continue;

      const lastPolledMs = shipment.last_polled_at ? new Date(shipment.last_polled_at).getTime() : 0;
      const dueForRefresh = refresh || !shipment.last_polled_at || now - lastPolledMs > STALE_AFTER_MS;
      const notPolledTooRecently = !shipment.last_polled_at || now - lastPolledMs > MIN_REPOLL_GAP_MS;
      if (!dueForRefresh || !notPolledTooRecently) continue;

      try {
        const apiKey = await getSecret(`plk.carrier.${carrier.code}.api_key`);
        if (!apiKey) continue; // ยังไม่ได้ตั้งค่า key ให้ carrier นี้

        const ctx: CarrierTrackContext = {
          apiKey,
          getToken: async () => {
            const { data } = await service.rpc("svc_carrier_token_get", {
              p_carrier_code: carrier.code,
            });
            const row = Array.isArray(data) ? data[0] : data;
            return row?.token ?? null;
          },
          saveToken: async (token: string, expiresAt: Date) => {
            await service.rpc("svc_carrier_token_set", {
              p_carrier_code: carrier.code,
              p_token: token,
              p_expires_at: expiresAt.toISOString(),
            });
          },
        };

        const adapter = getCarrierAdapter(carrier.adapter);
        const result = await adapter.track([shipment.tracking_no], ctx);
        const trackResult = result[shipment.tracking_no];
        if (!trackResult) {
          stale = true;
          continue;
        }

        await service.rpc("svc_record_shipment_events", {
          p_shipment_id: shipment.id,
          p_events: trackResult.events,
          p_status: trackResult.status,
        });
      } catch (_err) {
        // ความล้มเหลวจากต้นทาง (API ผู้ให้บริการ) ไม่ทำให้ request ทั้งหมด error —
        // คืนข้อมูลที่แคชไว้พร้อม stale:true ตาม E.7
        stale = true;
      }
    }

    const { data: freshShipments } = await service
      .from("shipments")
      .select(
        "id, shop_id, carrier_code, tracking_no, status, last_event_at, last_polled_at",
      )
      .eq("order_id", orderId);

    const shipments = [];
    for (const s of freshShipments ?? []) {
      const carrier = carrierByCode.get(s.carrier_code);
      const { data: events } = await service
        .from("shipment_events")
        .select("event_at, status, description, location")
        .eq("shipment_id", s.id)
        .order("event_at", { ascending: false })
        .limit(50);

      shipments.push({
        id: s.id,
        shop_id: s.shop_id,
        carrier_code: s.carrier_code,
        carrier_name: carrier?.name_th ?? s.carrier_code,
        tracking_no: s.tracking_no,
        tracking_url: buildTrackingUrl(carrier?.tracking_url_template ?? null, s.tracking_no),
        status: s.status,
        last_event_at: s.last_event_at,
        last_polled_at: s.last_polled_at,
        events: events ?? [],
      });
    }

    return ok({ shipments, stale });
  }),
);
