// supabase/functions/admin-shipping-config/index.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.7
// verify_jwt = true, ต้องเป็นแอดมิน (requireAdmin)

import { handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { serviceClient } from "../_shared/clients.ts";
import { secretStatus, setSecret, deleteSecret, getSecret } from "../_shared/secrets.ts";
import { audit } from "../_shared/audit.ts";
import { str, int } from "../_shared/validate.ts";
import { getCarrierAdapter } from "../_shared/carriers/index.ts";
import type { CarrierTrackContext } from "../_shared/carriers/types.ts";

interface RequestBody {
  action: "get" | "update_carrier" | "set_secret" | "test_carrier";
  code?: string;
  value?: string;
  is_enabled?: boolean;
  name_th?: string;
  tracking_url_template?: string | null;
  settings?: Record<string, unknown>;
  poll_interval_minutes?: number;
  tracking_no?: string;
}

const CARRIER_CODE_PATTERN = /^[a-z_]{2,30}$/;

function assertCarrierCode(code: unknown): string {
  const v = str(code, { min: 2, max: 30, pattern: CARRIER_CODE_PATTERN });
  return v;
}

Deno.serve(
  handler(async (req) => {
    const { profile } = await requireAdmin(req);
    const body = await readJson<RequestBody>(req);
    const service = serviceClient();

    if (body.action === "get") {
      const { data: carriers, error } = await service
        .from("carriers")
        .select("*")
        .order("sort_order", { ascending: true });
      if (error) {
        throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านรายชื่อผู้ให้บริการขนส่งได้");
      }
      const secrets: Record<string, { is_set: boolean; last4: string | null; updated_at: string | null }> = {};
      for (const c of carriers ?? []) {
        secrets[c.code] = await secretStatus(`plk.carrier.${c.code}.api_key`);
      }
      return ok({ carriers: carriers ?? [], secrets });
    }

    if (body.action === "update_carrier") {
      const code = assertCarrierCode(body.code);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: profile.id };
      if (body.is_enabled !== undefined) patch.is_enabled = !!body.is_enabled;
      if (body.name_th !== undefined) patch.name_th = str(body.name_th, { min: 1, max: 100 });
      if (body.tracking_url_template !== undefined) patch.tracking_url_template = body.tracking_url_template;
      if (body.settings !== undefined) patch.settings = body.settings;
      if (body.poll_interval_minutes !== undefined) {
        patch.poll_interval_minutes = int(body.poll_interval_minutes, { min: 5, max: 1440 });
      }

      const { data, error } = await service
        .from("carriers")
        .update(patch)
        .eq("code", code)
        .select("*")
        .single();
      if (error || !data) {
        throw new AppError("NOT_FOUND", 404, "ไม่พบผู้ให้บริการขนส่งนี้");
      }

      await audit({
        actorUserId: profile.id,
        actorKind: "admin",
        action: "shipping.carrier_updated",
        entityType: "carrier",
        entityId: code,
        details: { patch: { ...patch, updated_by: undefined } },
      });

      return ok({ carrier: data });
    }

    if (body.action === "set_secret") {
      const code = assertCarrierCode(body.code);
      const { data: carrier } = await service.from("carriers").select("code").eq("code", code).single();
      if (!carrier) {
        throw new AppError("NOT_FOUND", 404, "ไม่พบผู้ให้บริการขนส่งนี้");
      }
      const name = `plk.carrier.${code}.api_key`;
      const value = typeof body.value === "string" ? body.value : "";
      if (value === "") {
        await deleteSecret(name);
      } else {
        await setSecret(name, value);
      }

      await audit({
        actorUserId: profile.id,
        actorKind: "admin",
        action: "shipping.secret_set",
        entityType: "carrier",
        entityId: code,
        details: { has_value: value.length > 0 },
      });

      const status = await secretStatus(name);
      return ok(status);
    }

    if (body.action === "test_carrier") {
      const code = assertCarrierCode(body.code);
      const trackingNo = str(body.tracking_no, { min: 6, max: 40, pattern: /^[A-Za-z0-9-]{6,40}$/ });

      const { data: carrier } = await service
        .from("carriers")
        .select("code, adapter")
        .eq("code", code)
        .single();
      if (!carrier) {
        throw new AppError("NOT_FOUND", 404, "ไม่พบผู้ให้บริการขนส่งนี้");
      }

      const apiKey = await getSecret(`plk.carrier.${code}.api_key`);
      if (!apiKey && carrier.adapter !== "manual") {
        return ok({ ok: false, events_count: 0, message_th: "ยังไม่ได้ตั้งค่า API key" });
      }

      try {
        const ctx: CarrierTrackContext = {
          apiKey: apiKey ?? "",
          getToken: async () => {
            const { data } = await service.rpc("svc_carrier_token_get", { p_carrier_code: code });
            const row = Array.isArray(data) ? data[0] : data;
            return row?.token ?? null;
          },
          saveToken: async (token: string, expiresAt: Date) => {
            await service.rpc("svc_carrier_token_set", {
              p_carrier_code: code,
              p_token: token,
              p_expires_at: expiresAt.toISOString(),
            });
          },
        };
        const adapter = getCarrierAdapter(carrier.adapter);
        const result = await adapter.track([trackingNo], ctx);
        const events = result[trackingNo]?.events ?? [];

        await audit({
          actorUserId: profile.id,
          actorKind: "admin",
          action: "shipping.carrier_tested",
          entityType: "carrier",
          entityId: code,
          details: { tracking_no: trackingNo, events_count: events.length },
        });

        return ok({
          ok: true,
          events_count: events.length,
          message_th: events.length > 0 ? "ดึงข้อมูลสำเร็จ" : "เชื่อมต่อได้ แต่ยังไม่มีข้อมูลพัสดุนี้",
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return ok({ ok: false, events_count: 0, message_th: `เชื่อมต่อไม่สำเร็จ: ${message}` });
      }
    }

    throw new AppError("VALIDATION_ERROR", 400, "ไม่รู้จัก action นี้");
  }),
);
