// supabase/functions/payment-qr/index.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)
// verify_jwt = true (configured in supabase/config.toml by BE-1)
//
// Generates (or returns the existing live) PromptPay QR payment for an order
// or a wallet top-up. The amount is always computed/looked up server-side —
// never trusted from the client.

import { clientIp, fail, handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireUser } from "../_shared/auth.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { audit } from "../_shared/audit.ts";
import { int, money, str } from "../_shared/validate.ts";
import { buildPromptPayPayload, maskProxy } from "../_shared/promptpay.ts";

interface PaymentRow {
  id: string;
  purpose: "order" | "wallet_topup";
  order_id: number | null;
  amount: number;
  qr_payload: string;
  expires_at: string;
  receiver_name: string | null;
  receiver_proxy_type: "phone" | "national_id" | "ewallet" | null;
  receiver_proxy_value: string | null;
  status: string;
}

interface PaymentSettingsRow {
  promptpay_enabled: boolean;
  promptpay_proxy_type: "phone" | "national_id" | "ewallet" | null;
  promptpay_proxy_value: string | null;
  receiver_name: string | null;
}

interface SystemSettingsRow {
  payment_timeout_minutes: number;
  topup_min_amount: number;
  topup_max_amount: number;
}

function toResponse(payment: PaymentRow) {
  return {
    payment_id: payment.id,
    purpose: payment.purpose,
    order_id: payment.order_id,
    amount: Number(payment.amount),
    qr_payload: payment.qr_payload,
    expires_at: payment.expires_at,
    receiver_name: payment.receiver_name,
    receiver_masked: payment.receiver_proxy_type && payment.receiver_proxy_value
      ? maskProxy(payment.receiver_proxy_type, payment.receiver_proxy_value)
      : null,
    status: payment.status,
  };
}

Deno.serve(handler(async (req: Request) => {
  const { profile } = await requireUser(req);
  const ip = clientIp(req);
  const body = await readJson<Record<string, unknown>>(req);

  const purpose = body.purpose;
  if (purpose !== "order" && purpose !== "wallet_topup") {
    return fail("VALIDATION_ERROR", "purpose ต้องเป็น order หรือ wallet_topup", 400);
  }

  const svc = serviceClient();

  const { data: settings, error: settingsErr } = await svc
    .from("payment_settings")
    .select("promptpay_enabled, promptpay_proxy_type, promptpay_proxy_value, receiver_name")
    .eq("id", 1)
    .maybeSingle<PaymentSettingsRow>();
  if (settingsErr || !settings) {
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาดในการอ่านค่าตั้งค่าการชำระเงิน");
  }
  if (!settings.promptpay_enabled || !settings.promptpay_proxy_type || !settings.promptpay_proxy_value) {
    throw new AppError("PROMPTPAY_NOT_CONFIGURED", 503, "ยังไม่ได้เปิดใช้งานการชำระเงินผ่านพร้อมเพย์");
  }

  const { data: sys, error: sysErr } = await svc
    .from("system_settings")
    .select("payment_timeout_minutes, topup_min_amount, topup_max_amount")
    .eq("id", 1)
    .maybeSingle<SystemSettingsRow>();
  if (sysErr || !sys) {
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาดในการอ่านค่าตั้งค่าระบบ");
  }

  if (purpose === "order") {
    const orderId = int(body.order_id, { min: 1, max: Number.MAX_SAFE_INTEGER });

    // Authorize via the caller's own JWT so RLS proves ownership.
    const uClient = userClient(req);
    const { data: order, error: orderErr } = await uClient
      .from("orders")
      .select("id, status, total_amount, payment_due_at")
      .eq("id", orderId)
      .maybeSingle<{ id: number; status: string; total_amount: number; payment_due_at: string | null }>();
    if (orderErr || !order) {
      throw new AppError("NOT_FOUND", 404, "ไม่พบคำสั่งซื้อ");
    }
    if (order.status !== "awaiting_payment") {
      throw new AppError("ORDER_NOT_PAYABLE", 409, "คำสั่งซื้อนี้ไม่สามารถชำระเงินได้ในสถานะปัจจุบัน");
    }
    if (order.payment_due_at && new Date(order.payment_due_at).getTime() <= Date.now()) {
      throw new AppError("ORDER_NOT_PAYABLE", 409, "หมดเวลาชำระเงินสำหรับคำสั่งซื้อนี้แล้ว");
    }

    const { data: existing } = await svc
      .from("payments")
      .select("*")
      .eq("order_id", orderId)
      .in("status", ["pending", "verifying", "manual_review", "paid"])
      .maybeSingle<PaymentRow>();
    if (existing) {
      return ok(toResponse(existing));
    }

    const amount = money(order.total_amount, { min: 0.01, max: 100_000_000 });
    const expiresAt = order.payment_due_at ?? new Date(Date.now() + sys.payment_timeout_minutes * 60_000).toISOString();
    const qrPayload = buildPromptPayPayload({
      proxyType: settings.promptpay_proxy_type,
      proxyValue: settings.promptpay_proxy_value,
      amount,
    });

    const { data: inserted, error: insertErr } = await svc
      .from("payments")
      .insert({
        purpose: "order",
        order_id: orderId,
        user_id: profile.id,
        amount,
        method: "promptpay_qr",
        status: "pending",
        receiver_proxy_type: settings.promptpay_proxy_type,
        receiver_proxy_value: settings.promptpay_proxy_value,
        receiver_name: settings.receiver_name,
        qr_payload: qrPayload,
        expires_at: expiresAt,
      })
      .select("*")
      .single<PaymentRow>();
    if (insertErr || !inserted) {
      throw new AppError("INTERNAL", 500, "สร้างรายการชำระเงินไม่สำเร็จ");
    }

    await audit({
      actorUserId: profile.id,
      actorKind: "user",
      action: "payment.created",
      entityType: "payment",
      entityId: inserted.id,
      details: { purpose: "order", order_id: orderId, amount },
      ip,
    });

    return ok(toResponse(inserted));
  }

  // purpose === "wallet_topup"
  const idempotencyKey = str(body.idempotency_key, { min: 1, max: 200 });
  const amount = money(body.amount, { min: sys.topup_min_amount, max: sys.topup_max_amount });

  const { data: existingTopup } = await svc
    .from("payments")
    .select("*")
    .eq("user_id", profile.id)
    .eq("idempotency_key", idempotencyKey)
    .in("status", ["pending", "verifying", "manual_review", "paid"])
    .maybeSingle<PaymentRow>();
  if (existingTopup) {
    return ok(toResponse(existingTopup));
  }

  const expiresAt = new Date(Date.now() + sys.payment_timeout_minutes * 60_000).toISOString();
  const qrPayload = buildPromptPayPayload({
    proxyType: settings.promptpay_proxy_type,
    proxyValue: settings.promptpay_proxy_value,
    amount,
  });

  const { data: inserted, error: insertErr } = await svc
    .from("payments")
    .insert({
      purpose: "wallet_topup",
      order_id: null,
      user_id: profile.id,
      amount,
      method: "promptpay_qr",
      status: "pending",
      receiver_proxy_type: settings.promptpay_proxy_type,
      receiver_proxy_value: settings.promptpay_proxy_value,
      receiver_name: settings.receiver_name,
      qr_payload: qrPayload,
      expires_at: expiresAt,
      idempotency_key: idempotencyKey,
    })
    .select("*")
    .single<PaymentRow>();
  if (insertErr || !inserted) {
    throw new AppError("INTERNAL", 500, "สร้างรายการชำระเงินไม่สำเร็จ");
  }

  await audit({
    actorUserId: profile.id,
    actorKind: "user",
    action: "payment.created",
    entityType: "payment",
    entityId: inserted.id,
    details: { purpose: "wallet_topup", amount },
    ip,
  });

  return ok(toResponse(inserted));
}));
