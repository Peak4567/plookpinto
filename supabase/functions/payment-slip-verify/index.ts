// supabase/functions/payment-slip-verify/index.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)
// verify_jwt = true (configured in supabase/config.toml by BE-1)
//
// Implements the slip verification state machine exactly as specified in
// §E.5 (ordered checks, idempotency, CAS, audit). All amounts/statuses are
// decided server-side; the client only supplies payment_id + the storage
// path of a slip it already uploaded to private-docs.

import { clientIp, fail, handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireUser } from "../_shared/auth.ts";
import { serviceClient } from "../_shared/clients.ts";
import { audit } from "../_shared/audit.ts";
import { assertLimit } from "../_shared/ratelimit.ts";
import { str, uuid } from "../_shared/validate.ts";
import { getSecret } from "../_shared/secrets.ts";
import { getSlipProvider, matchReceiver } from "../_shared/slip/index.ts";
import type { SlipCheckResult } from "../_shared/slip/index.ts";

interface PaymentRow {
  id: string;
  purpose: "order" | "wallet_topup";
  order_id: number | null;
  user_id: number;
  amount: number;
  status: string;
  expires_at: string;
  created_at: string;
  slip_attempts: number;
}

interface PaymentSettingsRow {
  slip_provider: "none" | "slipok" | "easyslip";
  slipok_branch_id: string | null;
  require_receiver_match: boolean;
  promptpay_proxy_type: "phone" | "national_id" | "ewallet" | null;
  promptpay_proxy_value: string | null;
  receiver_name: string | null;
  receiver_account_last4: string[];
}

interface SystemSettingsRow {
  payment_grace_minutes: number;
}

const MAX_SLIP_BYTES = 10 * 1024 * 1024;

function normalizeTransRef(ref: string | null): string | null {
  if (!ref) return null;
  return ref.trim().toUpperCase();
}

Deno.serve(handler(async (req: Request) => {
  const { authUser, profile } = await requireUser(req);
  const ip = clientIp(req);
  const body = await readJson<Record<string, unknown>>(req);

  const paymentId = uuid(body.payment_id);
  const slipPath = str(body.slip_path, { min: 1, max: 500 });

  // Path traversal guard (#4d): reject ".." / backslashes / a leading "/"
  // outright, in addition to the owner-prefix check below — belt-and-
  // suspenders against a storage_path that tries to walk outside the
  // caller's own folder or outside the bucket root.
  if (slipPath.includes("..") || slipPath.includes("\\") || slipPath.startsWith("/")) {
    return fail("VALIDATION_ERROR", "พาธของไฟล์สลิปไม่ถูกต้อง", 400);
  }

  // Path convention per DESIGN-V2.md §D.1: "<auth.uid()>/{category}/<uuid>.<ext>".
  const expectedPrefix = `${authUser.id}/slips/`;
  if (!slipPath.startsWith(expectedPrefix)) {
    return fail("VALIDATION_ERROR", "พาธของไฟล์สลิปไม่ถูกต้อง", 400);
  }

  const svc = serviceClient();

  const { data: payment, error: paymentErr } = await svc
    .from("payments")
    .select("id, purpose, order_id, user_id, amount, status, expires_at, created_at, slip_attempts")
    .eq("id", paymentId)
    .eq("user_id", profile.id)
    .maybeSingle<PaymentRow>();
  if (paymentErr || !payment) {
    throw new AppError("NOT_FOUND", 404, "ไม่พบรายการชำระเงิน");
  }

  if (payment.status === "paid") {
    return ok({ payment_id: payment.id, status: "paid", order_id: payment.order_id, slip_result: null, reject_code: null, message_th: "ชำระเงินสำเร็จแล้ว" });
  }

  const { data: settings, error: settingsErr } = await svc
    .from("payment_settings")
    .select("slip_provider, slipok_branch_id, require_receiver_match, promptpay_proxy_type, promptpay_proxy_value, receiver_name, receiver_account_last4")
    .eq("id", 1)
    .maybeSingle<PaymentSettingsRow>();
  if (settingsErr || !settings) {
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาดในการอ่านค่าตั้งค่าการชำระเงิน");
  }

  const { data: sys } = await svc
    .from("system_settings")
    .select("payment_grace_minutes")
    .eq("id", 1)
    .maybeSingle<SystemSettingsRow>();
  const graceMinutes = sys?.payment_grace_minutes ?? 15;

  // Per-user rate limit (10 attempts / 10 minutes) — throws RATE_LIMITED.
  await assertLimit(`slip:user:${profile.id}`, 600, 10);

  // CAS pending -> verifying (or "late" bump) + attempt counting, enforced in SQL.
  const { data: begun, error: beginErr } = await svc.rpc("svc_payment_begin_verify", {
    p_payment_id: paymentId,
    p_user_id: profile.id,
  });
  if (beginErr) {
    const code = beginErr.message ?? "INTERNAL";
    if (code === "TOO_MANY_ATTEMPTS") throw new AppError("TOO_MANY_ATTEMPTS", 429, "ตรวจสอบสลิปเกินจำนวนครั้งที่กำหนด");
    if (code === "VERIFY_IN_PROGRESS") throw new AppError("VERIFY_IN_PROGRESS", 409, "กำลังตรวจสอบสลิปอยู่ กรุณารอสักครู่");
    if (code === "NOT_FOUND") throw new AppError("NOT_FOUND", 404, "ไม่พบรายการชำระเงิน");
    throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาดในการเริ่มตรวจสอบสลิป");
  }
  const working = begun as PaymentRow;
  if (working.status === "paid") {
    return ok({ payment_id: working.id, status: "paid", order_id: working.order_id, slip_result: null, reject_code: null, message_th: "ชำระเงินสำเร็จแล้ว" });
  }
  const isLatePath = working.status !== "verifying"; // begin_verify did not CAS to verifying => order/payment already closed out

  // Download the slip with the service role (private-docs bucket).
  const { data: fileData, error: downloadErr } = await svc.storage.from("private-docs").download(slipPath);
  if (downloadErr || !fileData) {
    await svc.rpc("svc_payment_rollback_attempt", { p_payment_id: paymentId });
    throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถอ่านไฟล์สลิปได้ กรุณาลองใหม่");
  }
  const arrayBuffer = await fileData.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_SLIP_BYTES) {
    await rejectSlip(svc, working, "manual", null, null, null, "SLIP_TOO_LARGE", { reason: "exceeds 10MB" }, slipPath, profile.id);
    return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "SLIP_TOO_LARGE", message_th: "ไฟล์สลิปมีขนาดใหญ่เกินไป" });
  }
  const imageBytes = new Uint8Array(arrayBuffer);
  const contentType = fileData.type || "image/jpeg";

  let result: SlipCheckResult;
  const providerName = settings.slip_provider;

  if (providerName === "none") {
    // No provider configured => always manual review, no external call.
    result = {
      ok: true,
      transRef: null,
      transAt: null,
      amount: null,
      senderName: null,
      senderAccountMasked: null,
      receiverName: null,
      receiverAccountMasked: null,
      receiverProxyMasked: null,
      duplicate: false,
      providerCode: null,
      raw: null,
    };
    const slipId = await recordSlip(svc, working, "manual", result, "manual_review", null, slipPath, profile.id);
    await svc.rpc("svc_payment_set_status", { p_payment_id: working.id, p_status: "manual_review" });
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "manual_review", provider: "none", slip_id: slipId }, ip });
    return ok({ payment_id: working.id, status: "manual_review", order_id: working.order_id, slip_result: "manual_review", reject_code: null, message_th: "ไม่ได้ตั้งค่าผู้ให้บริการตรวจสลิปอัตโนมัติ รอแอดมินตรวจสอบ" });
  }

  const apiKey = await getSecret(`plk.slip.${providerName}.api_key`);
  if (!apiKey) {
    await svc.rpc("svc_payment_rollback_attempt", { p_payment_id: working.id });
    throw new AppError("UPSTREAM_ERROR", 502, "ยังไม่ได้ตั้งค่า API key ของผู้ให้บริการตรวจสลิป");
  }

  try {
    const provider = getSlipProvider(providerName);
    result = await provider.verify(
      { image: imageBytes, contentType, expectedAmount: Number(working.amount) },
      { apiKey, branchId: settings.slipok_branch_id ?? undefined },
    );
  } catch {
    // Network/provider error: not counted as an attempt, back to pending.
    await svc.rpc("svc_payment_rollback_attempt", { p_payment_id: working.id });
    await recordSlip(svc, working, providerName, emptyResult(), "error", null, slipPath, profile.id);
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "error", provider: providerName }, ip });
    throw new AppError("UPSTREAM_ERROR", 502, "ไม่สามารถเชื่อมต่อผู้ให้บริการตรวจสลิปได้ กรุณาลองใหม่");
  }

  // 5) Ordered checks (first failure wins)
  if (!result.ok) {
    await rejectSlip(svc, working, providerName, result.transRef, result.transAt, result.amount, "SLIP_UNREADABLE", result.raw, slipPath, profile.id, result);
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "rejected", reject_code: "SLIP_UNREADABLE" }, ip });
    return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "SLIP_UNREADABLE", message_th: "ไม่สามารถอ่านข้อมูลจากสลิปนี้ได้" });
  }

  const transRef = normalizeTransRef(result.transRef);

  // #4a: if the provider says "ok" but gave no usable transaction reference,
  // the unique-trans_ref guard can't protect us from double-spend/replay —
  // never auto-accept this, always route to manual_review instead.
  if (!transRef) {
    const slipId = await recordSlip(svc, working, providerName, result, "manual_review", null, slipPath, profile.id);
    await svc.rpc("svc_payment_set_status", { p_payment_id: working.id, p_status: "manual_review" });
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "manual_review", reason: "missing_trans_ref", slip_id: slipId }, ip });
    return ok({ payment_id: working.id, status: "manual_review", order_id: working.order_id, slip_result: "manual_review", reject_code: null, message_th: "ไม่สามารถยืนยันหมายเลขอ้างอิงของสลิปได้โดยอัตโนมัติ รอแอดมินตรวจสอบ" });
  }

  if (result.duplicate) {
    // Idempotent success if this trans_ref was already accepted for THIS payment.
    const { data: already } = await svc
      .from("payment_slips")
      .select("id, payment_id, result")
      .eq("trans_ref", transRef ?? "")
      .eq("payment_id", working.id)
      .eq("result", "accepted")
      .maybeSingle();
    if (!already) {
      await rejectSlip(svc, working, providerName, transRef, result.transAt, result.amount, "SLIP_REUSED", result.raw, slipPath, profile.id, result);
      await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "rejected", reject_code: "SLIP_REUSED" }, ip });
      return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "SLIP_REUSED", message_th: "สลิปนี้ถูกใช้ไปแล้ว" });
    }
    // fallthrough treated as already-accepted path below via svc_confirm_payment (idempotent)
  }

  if (result.amount == null || Math.abs(Number(result.amount) - Number(working.amount)) > 0.001) {
    await rejectSlip(svc, working, providerName, transRef, result.transAt, result.amount, "AMOUNT_MISMATCH", result.raw, slipPath, profile.id, result);
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "rejected", reject_code: "AMOUNT_MISMATCH" }, ip });
    return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "AMOUNT_MISMATCH", message_th: "ยอดเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ" });
  }

  const receiverMatch = matchReceiver(result, settings);
  if (receiverMatch === "mismatch") {
    await rejectSlip(svc, working, providerName, transRef, result.transAt, result.amount, "RECEIVER_MISMATCH", result.raw, slipPath, profile.id, result);
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "rejected", reject_code: "RECEIVER_MISMATCH" }, ip });
    return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "RECEIVER_MISMATCH", message_th: "ผู้รับเงินในสลิปไม่ตรงกับบัญชีของร้าน" });
  }
  if (receiverMatch === "unknown" && settings.require_receiver_match) {
    const slipId = await recordSlip(svc, working, providerName, result, "manual_review", transRef, slipPath, profile.id);
    await svc.rpc("svc_payment_set_status", { p_payment_id: working.id, p_status: "manual_review" });
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "manual_review", reason: "receiver_unknown", slip_id: slipId }, ip });
    return ok({ payment_id: working.id, status: "manual_review", order_id: working.order_id, slip_result: "manual_review", reject_code: null, message_th: "ไม่สามารถยืนยันผู้รับเงินได้โดยอัตโนมัติ รอแอดมินตรวจสอบ" });
  }

  const transAtMs = result.transAt ? new Date(result.transAt).getTime() : NaN;
  const createdAtMs = new Date(working.created_at).getTime();
  if (Number.isFinite(transAtMs) && transAtMs < createdAtMs - 10 * 60_000) {
    await rejectSlip(svc, working, providerName, transRef, result.transAt, result.amount, "SLIP_TOO_OLD", result.raw, slipPath, profile.id, result);
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "rejected", reject_code: "SLIP_TOO_OLD" }, ip });
    return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "SLIP_TOO_OLD", message_th: "สลิปนี้เก่าเกินไปสำหรับรายการนี้" });
  }

  // Insert as accepted; a concurrent unique violation on trans_ref => SLIP_REUSED.
  let slipId: string;
  try {
    slipId = await recordSlip(svc, working, providerName, result, "accepted", transRef, slipPath, profile.id);
  } catch (e) {
    const pgErr = e as { code?: string };
    if (pgErr?.code === "23505") {
      await svc.rpc("svc_payment_set_status", { p_payment_id: working.id, p_status: "pending" });
      await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "rejected", reject_code: "SLIP_REUSED" }, ip });
      return ok({ payment_id: working.id, status: "pending", order_id: working.order_id, slip_result: "rejected", reject_code: "SLIP_REUSED", message_th: "สลิปนี้ถูกใช้ไปแล้ว" });
    }
    await svc.rpc("svc_payment_rollback_attempt", { p_payment_id: working.id });
    throw new AppError("INTERNAL", 500, "บันทึกผลตรวจสลิปไม่สำเร็จ");
  }

  const expiresAtMs = new Date(working.expires_at).getTime();
  const graceMs = graceMinutes * 60_000;
  const withinWindow = !Number.isFinite(transAtMs) || transAtMs <= expiresAtMs + graceMs;

  if (isLatePath || !withinWindow) {
    await svc.rpc("svc_payment_set_status", { p_payment_id: working.id, p_status: "manual_review" });
    await svc
      .from("payment_slips")
      .update({ result: "late" })
      .eq("id", slipId);
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.slip_checked", entityType: "payment", entityId: working.id, details: { result: "late", slip_id: slipId }, ip });
    return fail("LATE_PAYMENT_REVIEW", "ชำระเงินล่าช้ากว่ากำหนด รอแอดมินตรวจสอบและดำเนินการคืนเงินหากจำเป็น", 409);
  }

  const { data: confirmResult, error: confirmErr } = await svc.rpc("svc_confirm_payment", {
    p_payment_id: working.id,
    p_slip_id: slipId,
    p_by: "slip_api",
  });
  if (confirmErr) {
    // The slip row is already 'accepted' (its trans_ref is reserved). Rolling
    // the payment back to pending would leave that accepted row behind, and
    // any re-submission of the same slip would then hit the unique trans_ref
    // index (23505) forever. Instead: slip -> manual_review (still reserves
    // trans_ref) and payment -> manual_review for admin. Idempotent.
    const { error: failErr } = await svc.rpc("svc_payment_confirm_failed", {
      p_payment_id: working.id,
      p_slip_id: slipId,
      p_reason: confirmErr.message ?? "confirm_failed",
    });
    if (failErr) {
      console.error("svc_payment_confirm_failed error:", failErr.message);
    }
    await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.confirm_failed", entityType: "payment", entityId: working.id, details: { slip_id: slipId, error: confirmErr.message, routed_to: "manual_review" }, ip });
    throw new AppError("INTERNAL", 500, "ยืนยันการชำระเงินไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
  }

  await audit({ actorUserId: profile.id, actorKind: "user", action: "payment.confirmed", entityType: "payment", entityId: working.id, details: { slip_id: slipId }, ip });

  const confirmed = confirmResult as { status: string; order_id: number | null };
  return ok({
    payment_id: working.id,
    status: confirmed.status,
    order_id: confirmed.order_id,
    slip_result: "accepted",
    reject_code: null,
    message_th: "ชำระเงินสำเร็จ",
  });
}));

function emptyResult(): SlipCheckResult {
  return {
    ok: false,
    transRef: null,
    transAt: null,
    amount: null,
    senderName: null,
    senderAccountMasked: null,
    receiverName: null,
    receiverAccountMasked: null,
    receiverProxyMasked: null,
    duplicate: false,
    providerCode: null,
    raw: null,
  };
}

async function recordSlip(
  svc: ReturnType<typeof serviceClient>,
  payment: PaymentRow,
  provider: string,
  result: SlipCheckResult,
  resultStatus: "accepted" | "rejected" | "manual_review" | "late" | "error",
  transRefOverride: string | null | undefined,
  storagePath: string,
  userId: number,
): Promise<string> {
  const { data, error } = await svc.rpc("svc_payment_record_slip", {
    p_payment_id: payment.id,
    p_user_id: userId,
    p_storage_path: storagePath,
    p_provider: provider,
    p_trans_ref: transRefOverride ?? normalizeTransRef(result.transRef),
    p_trans_at: result.transAt,
    p_amount: result.amount,
    p_sender_name: result.senderName,
    p_sender_account_masked: result.senderAccountMasked,
    p_receiver_name: result.receiverName,
    p_receiver_account_masked: result.receiverAccountMasked,
    p_receiver_proxy_masked: result.receiverProxyMasked,
    p_result: resultStatus,
    p_reject_code: null,
    p_provider_response: result.raw ?? null,
  });
  if (error) {
    throw error;
  }
  return data as string;
}

async function rejectSlip(
  svc: ReturnType<typeof serviceClient>,
  payment: PaymentRow,
  provider: string,
  transRef: string | null,
  transAt: string | null,
  amount: number | null,
  rejectCode: string,
  raw: unknown,
  storagePath: string,
  userId: number,
  result?: SlipCheckResult,
): Promise<void> {
  await svc.rpc("svc_payment_record_slip", {
    p_payment_id: payment.id,
    p_user_id: userId,
    p_storage_path: storagePath,
    p_provider: provider,
    p_trans_ref: transRef,
    p_trans_at: transAt,
    p_amount: amount,
    p_sender_name: result?.senderName ?? null,
    p_sender_account_masked: result?.senderAccountMasked ?? null,
    p_receiver_name: result?.receiverName ?? null,
    p_receiver_account_masked: result?.receiverAccountMasked ?? null,
    p_receiver_proxy_masked: result?.receiverProxyMasked ?? null,
    p_result: "rejected",
    p_reject_code: rejectCode,
    p_provider_response: raw ?? null,
  });
  // Rejected slips go back to "pending" so the buyer can try again (attempt already counted).
  await svc.rpc("svc_payment_set_status", { p_payment_id: payment.id, p_status: "pending" });
}
