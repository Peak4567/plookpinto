// supabase/functions/admin-account-cleanup/index.ts
// Owner: BE-2 — ดู supabase/DESIGN-V3.md ส่วน C.2 และ D.2
// verify_jwt = true (ตั้งใน supabase/config.toml โดย BE-1), ต้องเป็นแอดมิน (requireAdmin)
//
// หลัง admin_process_deletion(approve) แล้ว แอปแอดมินเรียก function นี้เพื่อ:
//   1) ลบไฟล์ใน private-docs/<auth_user_id>/shop-docs/ และ .../refunds/
//      (slips/ และ qc/ คงไว้เป็นหลักฐานทางบัญชี/การปฏิบัติงาน)
//   2) ลบ auth.users ของผู้ใช้ (auth.admin.deleteUser)
//   3) เรียก svc_mark_deletion_cleanup_done เพื่อบันทึกว่าเสร็จแล้ว
// Idempotent: ถ้าล้มกลางคันให้เรียกซ้ำได้ — cleanup_done_at ยังเป็น NULL จนกว่าจะเสร็จทั้งหมด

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
// โฟลเดอร์ใต้ <auth_user_id>/ ที่ต้องลบตามคำขอ
const CLEANUP_FOLDERS = ["shop-docs", "refunds"];
const LIST_PAGE_SIZE = 100;
const REMOVE_BATCH_SIZE = 100;

// ลิสต์ไฟล์ทั้งหมดใต้ prefix (recursive) — storage.list คืนโฟลเดอร์ที่ id = null
async function listAllFiles(client: SupabaseClient, prefix: string): Promise<string[]> {
  const files: string[] = [];
  const pending: string[] = [prefix];

  while (pending.length > 0) {
    const current = pending.pop() as string;
    let offset = 0;

    while (true) {
      const { data, error } = await client.storage
        .from(PRIVATE_BUCKET)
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

async function removeFiles(client: SupabaseClient, paths: string[]): Promise<number> {
  let removed = 0;
  for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
    const batch = paths.slice(i, i + REMOVE_BATCH_SIZE);
    const { data, error } = await client.storage.from(PRIVATE_BUCKET).remove(batch);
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
      for (const folder of CLEANUP_FOLDERS) {
        const files = await listAllFiles(service, `${authUserId}/${folder}`);
        removedFiles += await removeFiles(service, files);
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
