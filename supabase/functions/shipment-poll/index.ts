// supabase/functions/shipment-poll/index.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.7 / E.10
// verify_jwt = false — เรียกโดย pg_cron ผ่าน pg_net เท่านั้น ตรวจสิทธิ์ด้วย
// header "x-cron-secret" ที่ต้องตรงกับ Edge secret CRON_SECRET

import { handler, ok, readJson, timingSafeEqual } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { serviceClient } from "../_shared/clients.ts";
import { getSecret } from "../_shared/secrets.ts";
import { getCarrierAdapter } from "../_shared/carriers/index.ts";
import type { CarrierTrackContext } from "../_shared/carriers/types.ts";

const MAX_SHIPMENTS_PER_RUN = 100;

Deno.serve(
  handler(async (req) => {
    const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
    const providedSecret = req.headers.get("x-cron-secret") ?? "";
    if (!cronSecret || !providedSecret || !(await timingSafeEqual(providedSecret, cronSecret))) {
      throw new AppError("FORBIDDEN", 403, "ไม่มีสิทธิ์เรียกใช้งาน");
    }

    // body เป็น '{}' เสมอตาม E.10 แต่อ่านแบบผ่อนปรน (ไม่บังคับต้องมี body)
    await readJson<Record<string, unknown>>(req).catch(() => ({}));

    const service = serviceClient();

    let polled = 0;
    let updated = 0;
    let errors = 0;

    const { data: due, error: dueErr } = await service.rpc("svc_shipments_due_for_poll", {
      p_limit: MAX_SHIPMENTS_PER_RUN,
    });
    if (dueErr) {
      throw new AppError("INTERNAL", 500, "ไม่สามารถดึงรายการพัสดุที่ต้องอัปเดตได้");
    }

    const rows = (due ?? []) as Array<{
      shipment_id: number;
      order_id: number;
      carrier_code: string;
      tracking_no: string;
    }>;

    const { data: carrierRows } = await service
      .from("carriers")
      .select("code, adapter");
    const carrierAdapterByCode = new Map((carrierRows ?? []).map((c) => [c.code, c.adapter]));

    // จัดกลุ่มตาม carrier เพื่อ batch เรียก API ต่อผู้ให้บริการ (ไม่เกิน 100 barcode/ครั้ง — VERIFY)
    const byCarrier = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byCarrier.get(row.carrier_code) ?? [];
      list.push(row);
      byCarrier.set(row.carrier_code, list);
    }

    for (const [carrierCode, shipmentRows] of byCarrier) {
      polled += shipmentRows.length;
      const adapterName = carrierAdapterByCode.get(carrierCode);
      if (!adapterName || adapterName === "manual") continue;

      try {
        const apiKey = await getSecret(`plk.carrier.${carrierCode}.api_key`);
        if (!apiKey) {
          errors += shipmentRows.length;
          continue;
        }

        const ctx: CarrierTrackContext = {
          apiKey,
          getToken: async () => {
            const { data } = await service.rpc("svc_carrier_token_get", {
              p_carrier_code: carrierCode,
            });
            const row = Array.isArray(data) ? data[0] : data;
            return row?.token ?? null;
          },
          saveToken: async (token: string, expiresAt: Date) => {
            await service.rpc("svc_carrier_token_set", {
              p_carrier_code: carrierCode,
              p_token: token,
              p_expires_at: expiresAt.toISOString(),
            });
          },
        };

        const adapter = getCarrierAdapter(adapterName);
        const trackingNos = shipmentRows.map((s) => s.tracking_no);
        const results = await adapter.track(trackingNos, ctx);

        for (const row of shipmentRows) {
          const result = results[row.tracking_no];
          if (!result) {
            errors += 1;
            continue;
          }
          const { error: recordErr } = await service.rpc("svc_record_shipment_events", {
            p_shipment_id: row.shipment_id,
            p_events: result.events,
            p_status: result.status,
          });
          if (recordErr) {
            errors += 1;
          } else {
            updated += 1;
          }
        }
      } catch (_err) {
        errors += shipmentRows.length;
      }
    }

    return ok({ polled, updated, errors });
  }),
);
