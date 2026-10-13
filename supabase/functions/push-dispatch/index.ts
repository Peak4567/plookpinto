// supabase/functions/push-dispatch/index.ts
// Owner: BE-10 — ดู supabase/DESIGN-V3.md C.4 / D.1 / D.2
// verify_jwt = false — เรียกโดย pg_cron (plk_push_dispatch) ผ่าน pg_net เท่านั้น
// ตรวจสิทธิ์ด้วย header "x-cron-secret" ที่ต้องตรงกับ Edge secret CRON_SECRET
//
// ถ้า FCM_SERVICE_ACCOUNT ยังไม่ได้ตั้งค่า: ตอบ configured:false และไม่ claim แถวใด ๆ
// (แถวยัง queued; svc_outbox_cleanup หมดอายุให้เองหลัง 3 วัน)
// ห้าม log secret, private key, access token หรือ device token ทุกกรณี

import { handler, ok, readJson, timingSafeEqual } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { serviceClient } from "../_shared/clients.ts";
import { loadServiceAccount, sendFcm } from "../_shared/fcm.ts";
import type { FcmServiceAccount } from "../_shared/fcm.ts";

const CLAIM_LIMIT = 50;
const CONCURRENCY = 10;
const TIME_BUDGET_MS = 50_000;

interface ClaimedToken {
  id: number;
  token: string;
}

interface ClaimedRow {
  outbox_id: number;
  user_id: number;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  attempts: number;
  tokens: ClaimedToken[] | null;
}

type ReportStatus = "sent" | "failed" | "retry";

interface ReportItem {
  outbox_id: number;
  status: ReportStatus;
  error?: string;
  invalid_token_ids?: number[];
}

function toStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val === null || val === undefined) continue;
    out[key] = typeof val === "string" ? val : JSON.stringify(val);
  }
  return out;
}

/** ส่งแจ้งเตือนหนึ่งรายการไปยังทุกโทเคนของผู้รับ และสรุปผลเป็นสถานะเดียว */
async function processRow(sa: FcmServiceAccount, row: ClaimedRow): Promise<ReportItem> {
  const tokens = Array.isArray(row.tokens) ? row.tokens : [];
  if (tokens.length === 0) {
    return { outbox_id: row.outbox_id, status: "failed", error: "NO_TOKEN" };
  }

  const msg = {
    title: row.title,
    body: row.body,
    data: toStringMap(row.data),
  };

  const outcomes = await Promise.all(
    tokens.map(async (t) => ({
      id: t.id,
      result: await sendFcm(sa, t.token, msg),
    })),
  );

  const invalidTokenIds: number[] = [];
  let anySuccess = false;
  const failureErrors: string[] = [];
  let allFailuresRetryable = true;

  for (const outcome of outcomes) {
    const r = outcome.result;
    if (r.ok) {
      anySuccess = true;
      continue;
    }
    if (r.invalidToken) {
      invalidTokenIds.push(outcome.id);
      continue;
    }
    failureErrors.push(r.error);
    if (!r.retry) {
      allFailuresRetryable = false;
    }
  }

  if (anySuccess) {
    return { outbox_id: row.outbox_id, status: "sent", invalid_token_ids: invalidTokenIds };
  }
  if (failureErrors.length === 0) {
    // โทเคนทุกตัวใช้ไม่ได้ — ลบโทเคนแล้วจบงานนี้
    return {
      outbox_id: row.outbox_id,
      status: "failed",
      error: "NO_VALID_TOKEN",
      invalid_token_ids: invalidTokenIds,
    };
  }
  return {
    outbox_id: row.outbox_id,
    status: allFailuresRetryable ? "retry" : "failed",
    error: failureErrors[0],
    invalid_token_ids: invalidTokenIds,
  };
}

Deno.serve(
  handler(async (req) => {
    const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
    const providedSecret = req.headers.get("x-cron-secret") ?? "";
    if (!cronSecret || !providedSecret || !(await timingSafeEqual(providedSecret, cronSecret))) {
      throw new AppError("FORBIDDEN", 401, "ไม่มีสิทธิ์เรียกใช้งาน");
    }

    // body เป็น '{}' เสมอ แต่อ่านแบบผ่อนปรน
    await readJson<Record<string, unknown>>(req).catch(() => ({}));

    // ยังไม่ได้ตั้งค่า FCM ⇒ no-op: ไม่ claim อะไรเลย แถวยังคง queued
    const sa = loadServiceAccount();
    if (!sa) {
      console.warn("push-dispatch: FCM_SERVICE_ACCOUNT ยังไม่ได้ตั้งค่าหรือรูปแบบไม่ถูกต้อง — ข้ามการส่ง");
      return ok({ configured: false, claimed: 0 });
    }

    const service = serviceClient();
    const { data, error } = await service.rpc("svc_outbox_claim", { p_limit: CLAIM_LIMIT });
    if (error) {
      console.error("push-dispatch: svc_outbox_claim failed", error.code ?? "");
      throw new AppError("INTERNAL", 500, "ไม่สามารถดึงรายการแจ้งเตือนได้");
    }

    const rows = (Array.isArray(data) ? data : []) as ClaimedRow[];
    const startedAt = Date.now();
    const queue = [...rows];
    const reports: ReportItem[] = [];
    let skipped = 0;

    const worker = async (): Promise<void> => {
      while (queue.length > 0) {
        const row = queue.shift()!;
        // เกินงบเวลา: ปล่อยแถวที่เหลือไว้ใน sending; svc_outbox_claim จะคืนให้ queued หลัง 5 นาที
        if (Date.now() - startedAt > TIME_BUDGET_MS) {
          skipped += 1;
          continue;
        }
        try {
          reports.push(await processRow(sa, row));
        } catch {
          reports.push({ outbox_id: row.outbox_id, status: "retry", error: "INTERNAL" });
        }
      }
    };

    const workerCount = Math.min(CONCURRENCY, rows.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (reports.length > 0) {
      const { error: reportErr } = await service.rpc("svc_outbox_report", { p_results: reports });
      if (reportErr) {
        console.error("push-dispatch: svc_outbox_report failed", reportErr.code ?? "");
        throw new AppError("INTERNAL", 500, "ไม่สามารถบันทึกผลการส่งแจ้งเตือนได้");
      }
    }

    let sent = 0;
    let failed = 0;
    let retried = 0;
    for (const r of reports) {
      if (r.status === "sent") sent += 1;
      else if (r.status === "failed") failed += 1;
      else retried += 1;
    }

    return ok({
      configured: true,
      claimed: rows.length,
      sent,
      failed,
      retried,
      skipped,
    });
  }),
);
