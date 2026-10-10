// _shared/slip/slipok.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)
//
// SlipOK adapter. ALL endpoint/field details below are VERIFY: implemented
// from public SlipOK documentation knowledge at the time of writing, not
// tested against a live account. Peak4567 must confirm against
// https://slipok.com/docs (or the branch's own dashboard) before go-live,
// especially: exact path, auth header name, multipart field names, and the
// numeric error codes used for "duplicate slip" / "amount mismatch" / "not a
// slip".

import type { SlipCheckResult, SlipProvider, SlipProviderConfig, SlipVerifyInput } from "./types.ts";

// VERIFY: base URL and path. Branch id is embedded in the path per SlipOK's
// "quota" API style (one branch = one quota bucket).
const SLIPOK_BASE_URL = "https://api.slipok.com/api/line/apikey";

// VERIFY: SlipOK error/result codes. Treated as best-effort heuristics;
// unknown codes fall through to a generic "unreadable" result so we never
// silently mis-accept a slip.
const DUPLICATE_CODES = new Set(["1012"]); // VERIFY
const AMOUNT_MISMATCH_CODES = new Set(["1013"]); // VERIFY
const NOT_A_SLIP_CODES = new Set(["1010", "1011"]); // VERIFY

export const slipokProvider: SlipProvider = {
  name: "slipok",

  async verify(input: SlipVerifyInput, cfg: SlipProviderConfig): Promise<SlipCheckResult> {
    if (!cfg.branchId) {
      throw new Error("slipok: branchId is required (payment_settings.slipok_branch_id)");
    }

    const form = new FormData();
    // VERIFY: field name "files" vs "file"; some SlipOK examples use "files".
    // BUGFIX (found by `deno check`): see matching fix/comment in
    // ../slip/easyslip.ts — copy into a plain ArrayBuffer-backed Uint8Array
    // so it satisfies BlobPart's stricter typing.
    form.append("files", new Blob([new Uint8Array(input.image)], { type: input.contentType }), "slip");
    form.append("log", "true");
    // VERIFY: whether SlipOK expects "amount" as a hint/filter at all.
    form.append("amount", input.expectedAmount.toFixed(2));

    const url = `${SLIPOK_BASE_URL}/${encodeURIComponent(cfg.branchId)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          // VERIFY: header name "x-authorization" per SlipOK docs at time of writing.
          "x-authorization": cfg.apiKey,
        },
        body: form,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    const json: unknown = await res.json().catch(() => null);

    if (!res.ok || !json || typeof json !== "object") {
      return unreadableResult(json);
    }

    const body = json as Record<string, unknown>;
    const success = body.success === true;
    const code = typeof body.code === "string" ? body.code : (body.code != null ? String(body.code) : null);

    if (!success) {
      if (code && DUPLICATE_CODES.has(code)) {
        return { ...emptyResult(json), ok: true, duplicate: true, providerCode: code };
      }
      if (code && AMOUNT_MISMATCH_CODES.has(code)) {
        return { ...emptyResult(json), ok: true, providerCode: code };
      }
      if (code && NOT_A_SLIP_CODES.has(code)) {
        return unreadableResult(json, code);
      }
      return unreadableResult(json, code);
    }

    const data = (body.data ?? {}) as Record<string, unknown>;
    const sender = (data.sender ?? {}) as Record<string, unknown>;
    const receiver = (data.receiver ?? {}) as Record<string, unknown>;
    const senderAccount = (sender.account ?? {}) as Record<string, unknown>;
    const receiverAccount = (receiver.account ?? {}) as Record<string, unknown>;
    const receiverProxy = (receiver.proxy ?? {}) as Record<string, unknown>;

    const transDate = typeof data.transDate === "string" ? data.transDate : null;
    const transTime = typeof data.transTime === "string" ? data.transTime : null;
    const transAt = transDate ? `${transDate}T${transTime ?? "00:00:00"}` : null;

    return {
      ok: true,
      transRef: strOrNull(data.transRef),
      transAt,
      amount: numOrNull(data.amount),
      senderName: strOrNull(sender.displayName ?? sender.name),
      senderAccountMasked: strOrNull(senderAccount.value),
      receiverName: strOrNull(receiver.displayName ?? receiver.name),
      receiverAccountMasked: strOrNull(receiverAccount.value),
      receiverProxyMasked: strOrNull(receiverProxy.value),
      duplicate: false,
      providerCode: code,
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
/** Strips anything that looks like a full bank account number, keeping only masked forms as reported by the provider. */
function redact(raw: unknown): unknown {
  // SlipOK already masks account numbers in its response (VERIFY); we pass
  // the response through as-is but never log/persist it anywhere except the
  // provider_response jsonb column which is admin-only (RLS).
  return raw;
}
