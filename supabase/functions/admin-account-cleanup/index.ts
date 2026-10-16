// supabase/functions/admin-account-cleanup/index.ts
// Owner: BE-9 — ดู docs/PORT-V3-PLAN.md §5 (BE-9) และ V3 admin-account-cleanup (ดัดแปลง)
// verify_jwt = true (supabase/config.toml), ต้องเป็นแอดมิน (requireAdmin ผ่าน get_my_profile + 2FA)
//
// หลัง admin_process_deletion(approve) แล้ว แอปแอดมินเรียก function นี้เพื่อ:
//   1) ลบไฟล์ใน private-docs/<auth_user_id>/shop-docs/ และ .../refunds/
//      (slips/ และ qc/ คงไว้เป็นหลักฐานทางบัญชี/การปฏิบัติงาน)
//      และลบรูปรีวิวใน public-media/<auth_user_id>/reviews/ (รูปรีวิวของผู้ใช้ที่ถูกลบ)
//   2) ลบ auth.users ของผู้ใช้ (auth.admin.deleteUser)
//   3) เรียก svc_mark_deletion_cleanup_done เพื่อบันทึกว่าเสร็จแล้ว
// Idempotent: ถ้าล้มกลางคันให้เรียกซ้ำได้ — cleanup_done_at ยังเป็น NULL จนกว่าจะเสร็จทั้งหมด
// ห้ามส่งอีเมล/ชื่อผู้ใช้เข้า log หรือ audit

import { handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { serviceClient } from "../_shared/clients.ts";
import type { SupabaseClient } from "../_shared/deps.ts";
import { audit } from "../_shared/audit.ts";
import { uuid } from "../_shared/validate.ts";

interface RequestBody {
  request_id?: unknown;
}

const PRIVATE_BUCKET = "private-docs";
const PUBLIC_MEDIA_BUCKET = "public-media";
// โฟลเดอร์ใต้ <auth_user_id>/ ที่ต้องลบตามคำขอ (bucket, โฟลเดอร์)
const CLEANUP_TARGETS: ReadonlyArray<{ bucket: string; folder: string }> = [
  { bucket: PRIVATE_BUCKET, folder: "shop-docs" },
  { bucket: PRIVATE_BUCKET, folder: "refunds" },
  { bucket: PUBLIC_MEDIA_BUCKET, folder: "reviews" },
];
const LIST_PAGE_SIZE = 100;
const REMOVE_BATCH_SIZE = 100;

// ลิสต์ไฟล์ทั้งหมดใต้ prefix (recursive) — storage.list คืนโฟลเดอร์ที่ id = null
async function listAllFiles(client: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = [];
  const pending: string[] = [prefix];

  while (pending.length > 0) {
    const current = pending.pop() as string;
    let offset = 0;

    while (true) {
      const { data, error } = await client.storage
        .from(bucket)
        .list(current, { limit: LIST_PAGE_SIZE, offset });
      if (error) {
        console.error("admin-account-cleanup list error:", error.message);
        throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านรายการไฟล์ได้ กรุณาลองใหม่อีกครั้ง");
      }

      const entries = data ?? [];
      for (const entry of entries) {
        const path = `${current}/${entry.name}`;
        if (entry.id === null) {
          pending.push(path);
        } else {
          files.push(path);
        }
      }

      if (entries.length < LIST_PAGE_SIZE) break;
      offset += entries.length;
    }
  }

  return files;
}

async function removeFiles(client: SupabaseClient, bucket: string, paths: string[]): Promise<number> {
  let removed = 0;
  for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
    const batch = paths.slice(i, i + REMOVE_BATCH_SIZE);
    const { data, error } = await client.storage.from(bucket).remove(batch);
    if (error) {
      console.error("admin-account-cleanup remove error:", error.message);
      throw new AppError("INTERNAL", 500, "ไม่สามารถลบไฟล์ได้ กรุณาลองใหม่อีกครั้ง");
    }
    removed += (data ?? []).length;
  }
  return removed;
}

// auth.admin.deleteUser ของผู้ใช้ที่ถูกลบไปแล้ว ถือว่าสำเร็จ (ทำให้ retry ได้)
function isUserNotFound(err: { message?: string; status?: number }): boolean {
  return err.status === 404 || /not.?found/i.test(err.message ?? "");
}

Deno.serve(
  handler(async (req) => {
    const { profile } = await requireAdmin(req);
    const body = await readJson<RequestBody>(req);
    const requestId = uuid(body.request_id);
    const service = serviceClient();

    const { data: deletionRequest, error: loadError } = await service
      .from("account_deletion_requests")
      .select("id, status, auth_user_id, cleanup_done_at")
      .eq("id", requestId)
      .maybeSingle();
    if (loadError) {
      console.error("admin-account-cleanup load error:", loadError.message);
      throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
    }
    if (!deletionRequest) {
      throw new AppError("NOT_FOUND", 404, "ไม่พบคำขอลบบัญชี");
    }
    if (deletionRequest.status !== "approved" || deletionRequest.cleanup_done_at !== null) {
      throw new AppError(
        "INVALID_STATE",
        409,
        "คำขอนี้ไม่อยู่ในสถานะที่ลบไฟล์ได้ (ต้องอนุมัติแล้วและยังไม่เสร็จการลบ)",
      );
    }

    const authUserId = (deletionRequest.auth_user_id as string | null) ?? null;
    let removedFiles = 0;

    if (authUserId) {
      for (const target of CLEANUP_TARGETS) {
        const files = await listAllFiles(service, target.bucket, `${authUserId}/${target.folder}`);
        removedFiles += await removeFiles(service, target.bucket, files);
      }

      const { error: deleteError } = await service.auth.admin.deleteUser(authUserId);
      if (deleteError && !isUserNotFound(deleteError)) {
        console.error("admin-account-cleanup deleteUser error:", deleteError.message);
        throw new AppError(
          "UPSTREAM_ERROR",
          502,
          "ไม่สามารถลบบัญชีในระบบยืนยันตัวตนได้ กรุณาลองใหม่อีกครั้ง",
        );
      }
    }

    const { error: markError } = await service.rpc("svc_mark_deletion_cleanup_done", {
      p_request_id: requestId,
    });
    if (markError) {
      console.error("admin-account-cleanup mark error:", markError.message);
      throw new AppError("INTERNAL", 500, "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
    }

    await audit({
      actorUserId: profile.id,
      actorKind: "admin",
      action: "account.cleanup_done",
      entityType: "account_deletion_request",
      entityId: requestId,
      details: { removed_files: removedFiles, auth_user_present: authUserId !== null },
    });

    return ok({ removed_files: removedFiles });
  }),
);
