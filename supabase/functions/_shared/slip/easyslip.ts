// _shared/slip/easyslip.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)
//
// EasySlip adapter. ALL endpoint/field details below are VERIFY: implemented
// from public EasySlip developer documentation knowledge at the time of
// writing (https://developer.easyslip.com), not tested against a live
// account. Peak4567 must confirm against the current docs before go-live,
// especially: exact path/version, auth header, multipart field name, and the
// error status strings used for "duplicate" / "invalid image" / "quota".

import type { SlipCheckResult, SlipProvider, SlipProviderConfig, SlipVerifyInput } from "./types.ts";

const EASYSLIP_VERIFY_URL = "https://developer.easyslip.com/api/v1/verify"; // VERIFY

// VERIFY: EasySlip error "status"/"code" strings.
const DUPLICATE_STATUSES = new Set(["duplicate_slip"]); // VERIFY
const UNREADABLE_STATUSES = new Set(["invalid_image", "slip_not_found"]); // VERIFY

export const easyslipProvider: SlipProvider = {
  name: "easyslip",

  async verify(input: SlipVerifyInput, cfg: SlipProviderConfig): Promise<SlipCheckResult> {
    const form = new FormData();
    // VERIFY: field name "file" per EasySlip docs at time of writing.
    // BUGFIX (found by `deno check`): input.image is typed Uint8Array over
    // ArrayBufferLike (could be a SharedArrayBuffer-backed view), which the
    // DOM lib's BlobPart no longer accepts directly. Copy into a plain
    // ArrayBuffer-backed Uint8Array first — same bytes, satisfies the type.
    form.append("file", new Blob([new Uint8Array(input.image)], { type: input.contentType }), "slip");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let res: Response;
    try {
      res = await fetch(EASYSLIP_VERIFY_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: form,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    const json: unknown = await res.json().catch(() => null);
    if (!json || typeof json !== "object") {
      return unreadableResult(json);
    }

    const body = json as Record<string, unknown>;
    const status = typeof body.status === "number" ? body.status : null;
    const errCode = strOrNull(body.code ?? body.status);

    if (status !== 200 && !(status == null && body.data)) {
      if (errCode && DUPLICATE_STATUSES.has(errCode)) {
        return { ...emptyResult(json), ok: true, duplicate: true, providerCode: errCode };
      }
      if (errCode && UNREADABLE_STATUSES.has(errCode)) {
        return unreadableResult(json, errCode);
      }
      return unreadableResult(json, errCode);
    }

    const data = (body.data ?? {}) as Record<string, unknown>;
    const sender = (data.sender ?? {}) as Record<string, unknown>;
    const receiver = (data.receiver ?? {}) as Record<string, unknown>;
    const senderAccount = (sender.account ?? {}) as Record<string, unknown>;
    const receiverAccount = (receiver.account ?? {}) as Record<string, unknown>;
    const senderName = (senderAccount.name ?? {}) as Record<string, unknown>;
    const receiverName = (receiverAccount.name ?? {}) as Record<string, unknown>;
    const receiverBank = (receiverAccount.bank ?? {}) as Record<string, unknown>;
    const receiverProxy = (receiverAccount.proxy ?? {}) as Record<string, unknown>;
    const amountObj = (data.amount ?? {}) as Record<string, unknown>;

    return {
      ok: true,
      transRef: strOrNull(data.transRef),
      transAt: strOrNull(data.date),
      amount: numOrNull(amountObj.amount),
      senderName: strOrNull(senderName.th ?? senderName.en),
      senderAccountMasked: strOrNull((sender.account as Record<string, unknown>)?.bank ?? null) ?? null,
      receiverName: strOrNull(receiverName.th ?? receiverName.en),
      receiverAccountMasked: strOrNull(receiverBank.account),
      receiverProxyMasked: strOrNull(receiverProxy.account),
      duplicate: false,
      providerCode: errCode,
      raw: redact(json),
    };
  },
};

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}
function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function emptyResult(raw: unknown): SlipCheckResult {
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
    raw: redact(raw),
  };
}
function unreadableResult(raw: unknown, code: string | null = null): SlipCheckResult {
  return { ...emptyResult(raw), ok: false, providerCode: code };
}
function redact(raw: unknown): unknown {
  // EasySlip already masks account numbers in its response (VERIFY); passed
  // through as-is, persisted only in the admin-only provider_response column.
  return raw;
}
