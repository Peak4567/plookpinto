// supabase/functions/admin-payment-config/index.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)
// verify_jwt = true, admin only (configured in supabase/config.toml by BE-1)
//
// Admin-only management of payment_settings + Vault-backed slip provider API
// keys. Secrets are NEVER returned to the client — only {is_set, last4}.

import { clientIp, fail, handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { serviceClient } from "../_shared/clients.ts";
import { audit } from "../_shared/audit.ts";
import { deleteSecret, secretStatus, setSecret } from "../_shared/secrets.ts";
import { str } from "../_shared/validate.ts";

type SlipProviderName = "slipok" | "easyslip";

const PHONE_RE = /^0\d{9}$/;

/** Thai national id / tax id MOD-11 checksum (13 digits). */
function isValidThaiNationalId(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (13 - i);
  }
  const check = (11 - (sum % 11)) % 10;
  return check === Number(digits[12]);
}

function secretNameFor(provider: SlipProviderName): string {
  return `plk.slip.${provider}.api_key`;
}

function validateProxy(proxyType: string, proxyValue: string): void {
  const digits = proxyValue.replace(/\D/g, "");
  if (proxyType === "phone") {
    if (!PHONE_RE.test(digits)) throw new AppError("VALIDATION_ERROR", 400, "เบอร์โทรศัพท์พร้อมเพย์ไม่ถูกต้อง (ต้องเป็นเลข 10 หลักขึ้นต้นด้วย 0)");
    return;
  }
  if (proxyType === "national_id") {
    if (!isValidThaiNationalId(digits)) throw new AppError("VALIDATION_ERROR", 400, "เลขบัตรประชาชน/เลขผู้เสียภาษีพร้อมเพย์ไม่ถูกต้อง");
    return;
  }
  if (proxyType === "ewallet") {
    if (!/^\d{15}$/.test(digits)) throw new AppError("VALIDATION_ERROR", 400, "เลข e-Wallet พร้อมเพย์ต้องมี 15 หลัก");
    return;
  }
  throw new AppError("VALIDATION_ERROR", 400, "ประเภทบัญชีพร้อมเพย์ไม่ถูกต้อง");
}

Deno.serve(handler(async (req: Request) => {
  const { profile } = await requireAdmin(req);
  const ip = clientIp(req);
  const body = await readJson<Record<string, unknown>>(req);
  const action = body.action;
  const svc = serviceClient();

  if (action === "get") {
    const { data: settings, error } = await svc.from("payment_settings").select("*").eq("id", 1).single();
    if (error || !settings) throw new AppError("INTERNAL", 500, "อ่านค่าตั้งค่าไม่สำเร็จ");

    const [slipok, easyslip] = await Promise.all([
      secretStatus(secretNameFor("slipok")),
      secretStatus(secretNameFor("easyslip")),
    ]);

    return ok({ settings, secrets: { slipok, easyslip } });
  }

  if (action === "update_settings") {
    const patch: Record<string, unknown> = {};
    const allowedKeys = [
      "promptpay_enabled",
      "promptpay_proxy_type",
      "promptpay_proxy_value",
      "receiver_name",
      "receiver_account_last4",
      "slip_provider",
      "slipok_branch_id",
      "require_receiver_match",
      "max_slip_attempts",
    ] as const;

    for (const key of allowedKeys) {
      if (body[key] !== undefined) patch[key] = body[key];
    }

    if (typeof patch.slip_provider === "string" && !["none", "slipok", "easyslip"].includes(patch.slip_provider)) {
      return fail("VALIDATION_ERROR", "ผู้ให้บริการตรวจสลิปไม่ถูกต้อง", 400);
    }

    const { data: current } = await svc.from("payment_settings").select("*").eq("id", 1).single();
    const proxyType = (patch.promptpay_proxy_type ?? current?.promptpay_proxy_type) as string | null;
    const proxyValue = (patch.promptpay_proxy_value ?? current?.promptpay_proxy_value) as string | null;
    const enabling = patch.promptpay_enabled === true || (patch.promptpay_enabled === undefined && current?.promptpay_enabled === true);

    if (patch.promptpay_proxy_type !== undefined || patch.promptpay_proxy_value !== undefined) {
      if (!proxyType || !proxyValue) {
        return fail("VALIDATION_ERROR", "ต้องระบุประเภทและเลขบัญชีพร้อมเพย์คู่กัน", 400);
      }
      validateProxy(str(proxyType, { min: 1, max: 20 }), str(proxyValue, { min: 1, max: 20 }));
    }

    if (enabling && (!proxyType || !proxyValue)) {
      return fail("VALIDATION_ERROR", "ต้องตั้งค่าบัญชีพร้อมเพย์ก่อนเปิดใช้งาน", 400);
    }

    patch.updated_at = new Date().toISOString();
    patch.updated_by = profile.id;

    const { data: updated, error } = await svc.from("payment_settings").update(patch).eq("id", 1).select("*").single();
    if (error || !updated) throw new AppError("INTERNAL", 500, "บันทึกค่าตั้งค่าไม่สำเร็จ");

    await audit({ actorUserId: profile.id, actorKind: "admin", action: "payment_settings.updated", entityType: "payment_settings", entityId: "1", details: { changed_keys: Object.keys(patch) }, ip });

    return ok({ settings: updated });
  }

  if (action === "set_secret") {
    const name = body.name;
    if (name !== "slipok" && name !== "easyslip") {
      return fail("VALIDATION_ERROR", "ชื่อผู้ให้บริการไม่ถูกต้อง", 400);
    }
    const value = typeof body.value === "string" ? body.value : "";
    const secretName = secretNameFor(name);

    if (value.length === 0) {
      await deleteSecret(secretName);
    } else {
      await setSecret(secretName, value);
    }

    await audit({ actorUserId: profile.id, actorKind: "admin", action: "payment_settings.secret_set", entityType: "payment_settings", entityId: name, details: { deleted: value.length === 0 }, ip });

    const status = await secretStatus(secretName);
    return ok(status);
  }

  if (action === "test_provider") {
    const provider = body.provider;
    if (provider !== "slipok" && provider !== "easyslip") {
      return fail("VALIDATION_ERROR", "ชื่อผู้ให้บริการไม่ถูกต้อง", 400);
    }
    const status = await secretStatus(secretNameFor(provider));

    await audit({ actorUserId: profile.id, actorKind: "admin", action: "payment_settings.provider_tested", entityType: "payment_settings", entityId: provider, details: { is_set: status.is_set }, ip });

    if (!status.is_set) {
      return ok({ ok: false, message_th: "ยังไม่ได้ตั้งค่า API key ของผู้ให้บริการนี้" });
    }

    // VERIFY: a real health/quota-check call per provider is not implemented
    // here (per DESIGN-V2.md §E.5 we must never send a real slip for this
    // action). This only confirms a key is configured. Peak4567 should wire
    // up the provider's actual quota/health endpoint before relying on this
    // for operational monitoring.
    return ok({ ok: true, message_th: "ตั้งค่า API key ไว้แล้ว (ยังไม่ได้ทดสอบเรียก API จริง — ต้องยืนยันกับผู้ให้บริการก่อนใช้งานจริง)" });
  }

  return fail("VALIDATION_ERROR", "action ไม่ถูกต้อง", 400);
}));
