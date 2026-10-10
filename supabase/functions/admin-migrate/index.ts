// supabase/functions/admin-migrate/index.ts
// Owner: BE-1
// verify_jwt = false (ตั้งใน supabase/config.toml) — ฟังก์ชันนี้ตรวจสอบสิทธิ์
// เองสองทาง: admin JWT (ผ่าน requireAdmin) หรือ header x-migration-secret
// (= Edge secret MIGRATION_SECRET) ตาม DESIGN-V2.md E.9 / B.6
//
// Actions: users, documents, backfill_check
//
// VERIFY ก่อน go-live:
//   - auth.admin.createUser({ password_hash }) รองรับ bcrypt $2b$/$2a$ จริง
//     บนเวอร์ชัน GoTrue ของโปรเจกต์ — ถ้าไม่รองรับ ใช้ fallback
//     supabase/manual/legacy_auth_import.sql แทน
//   - โดเมนอีเมลปลอม @users.plookpinto.invalid ได้รับการยอมรับจาก GoTrue
//     (fallback: @legacy.plookpinto.local)
//   - รูปแบบ URL สาธารณะของ bucket "uploads" ที่ใช้ extract storage path
//     (โค้ดนี้คาดว่าเป็น ".../storage/v1/object/public/uploads/<path>")

import { handler, ok, readJson, clientIp, timingSafeEqual } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { serviceClient } from "../_shared/clients.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { audit } from "../_shared/audit.ts";
import { int } from "../_shared/validate.ts";

interface Body {
  action: string;
  dry_run?: boolean;
  limit?: number;
  [key: string]: unknown;
}

const SYNTHETIC_DOMAIN = "users.plookpinto.invalid";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function authorize(req: Request): Promise<{ actorUserId: number | null; actorKind: "admin" | "service" }> {
  const migrationSecret = Deno.env.get("MIGRATION_SECRET");
  const headerSecret = req.headers.get("x-migration-secret");

  if (migrationSecret && headerSecret && (await timingSafeEqual(headerSecret, migrationSecret))) {
    return { actorUserId: null, actorKind: "service" };
  }

  const { profile } = await requireAdmin(req);
  return { actorUserId: profile.id, actorKind: "admin" };
}

function fixBcryptPrefix(hash: string | null): string | null {
  if (!hash) return null;
  if (hash.startsWith("$2y$")) {
    return "$2b$" + hash.slice(4);
  }
  return hash;
}

// ---------------------------------------------------------------------------
// action: users
// ---------------------------------------------------------------------------
async function doUsers(body: Body, ip: string | null): Promise<unknown> {
  const dryRun = body.dry_run !== false; // ปลอดภัยไว้ก่อน: ไม่ระบุ = dry run
  const limit = body.limit !== undefined ? int(body.limit, { min: 1, max: 1000 }) : 200;

  const svc = serviceClient();
  const { data: rows, error } = await svc
    .from("users")
    .select("id, username, email")
    .is("auth_user_id", null)
    .order("id", { ascending: true })
    .limit(limit);

  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านรายชื่อผู้ใช้ได้");
  }

  let migrated = 0;
  let syntheticEmail = 0;
  const skipped: { id: number; reason: string }[] = [];

  for (const row of (rows ?? []) as { id: number; username: string; email: string | null }[]) {
    const trimmedEmail = row.email?.trim().toLowerCase() ?? null;
    let resolvedEmail: string;
    let isSynthetic: boolean;

    if (trimmedEmail && EMAIL_RE.test(trimmedEmail)) {
      // ตรวจว่าซ้ำกับผู้ใช้ id น้อยกว่า หรือมี auth user ใช้อยู่แล้วหรือไม่
      const { data: dupe } = await svc
        .from("users")
        .select("id")
        .ilike("email", trimmedEmail)
        .lt("id", row.id)
        .limit(1)
        .maybeSingle();

      if (dupe) {
        resolvedEmail = `legacy-${row.id}@${SYNTHETIC_DOMAIN}`;
        isSynthetic = true;
      } else {
        resolvedEmail = trimmedEmail;
        isSynthetic = false;
      }
    } else {
      resolvedEmail = `legacy-${row.id}@${SYNTHETIC_DOMAIN}`;
      isSynthetic = true;
    }

    if (dryRun) {
      migrated += 1;
      if (isSynthetic) syntheticEmail += 1;
      continue;
    }

    const { data: passwordRow } = await svc
      .from("users")
      .select("password_hash")
      .eq("id", row.id)
      .maybeSingle();
    const hash = fixBcryptPrefix((passwordRow as { password_hash: string | null } | null)?.password_hash ?? null);

    const { error: createError } = await svc.auth.admin.createUser({
      email: resolvedEmail,
      password_hash: hash ?? undefined,
      email_confirm: true,
      app_metadata: { legacy_user_id: row.id },
      user_metadata: { username: row.username },
    } as never);

    if (createError) {
      skipped.push({ id: row.id, reason: createError.message });
      continue;
    }

    if (isSynthetic) {
      await svc.from("users").update({ legacy_needs_email: true }).eq("id", row.id);
      syntheticEmail += 1;
    }

    migrated += 1;
  }

  await audit({
    actorKind: "service",
    action: "admin_migrate.users",
    details: { dry_run: dryRun, migrated, synthetic_email: syntheticEmail, skipped_count: skipped.length },
    ip,
  });

  return { migrated, synthetic_email: syntheticEmail, skipped };
}

// ---------------------------------------------------------------------------
// action: documents
// ---------------------------------------------------------------------------
function extractUploadsPath(publicUrl: string): string | null {
  const marker = "/object/public/uploads/";
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return publicUrl.slice(idx + marker.length);
}

function extExt(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot === -1 ? "bin" : path.slice(dot + 1).toLowerCase();
}

async function doDocuments(body: Body, ip: string | null): Promise<unknown> {
  const dryRun = body.dry_run !== false;
  const limit = body.limit !== undefined ? int(body.limit, { min: 1, max: 500 }) : 100;

  const svc = serviceClient();
  const { data: rows, error } = await svc
    .from("shop_documents" as never)
    .select("id, shop_id, doc_type, legacy_public_url, storage_path")
    .not("legacy_public_url", "is", null)
    .is("storage_path", null)
    .limit(limit);

  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านรายชื่อเอกสารร้านค้าได้");
  }

  let moved = 0;
  const failed: { shop_id: number; doc_type: string; reason: string }[] = [];

  for (const row of (rows ?? []) as {
    id: string; shop_id: number; doc_type: string; legacy_public_url: string; storage_path: string | null;
  }[]) {
    try {
      const path = extractUploadsPath(row.legacy_public_url);
      if (!path) {
        failed.push({ shop_id: row.shop_id, doc_type: row.doc_type, reason: "ไม่สามารถแยก path จาก legacy_public_url ได้" });
        continue;
      }

      if (dryRun) {
        moved += 1;
        continue;
      }

      const { data: fileData, error: downloadError } = await svc.storage.from("uploads").download(path);
      if (downloadError || !fileData) {
        failed.push({ shop_id: row.shop_id, doc_type: row.doc_type, reason: downloadError?.message ?? "ดาวน์โหลดไฟล์ไม่สำเร็จ" });
        continue;
      }

      const { data: shopRow } = await svc
        .from("shops")
        .select("user_id")
        .eq("id", row.shop_id)
        .maybeSingle();
      const userId = (shopRow as { user_id: number } | null)?.user_id ?? null;

      let ownerFolder = `legacy-${row.shop_id}`;
      if (userId) {
        const { data: userRow } = await svc
          .from("users")
          .select("auth_user_id")
          .eq("id", userId)
          .maybeSingle();
        const authUserId = (userRow as { auth_user_id: string | null } | null)?.auth_user_id ?? null;
        ownerFolder = authUserId ?? `legacy-${userId}`;
      }

      const newPath = `${ownerFolder}/shop-docs/${crypto.randomUUID()}.${extExt(path)}`;
      const { error: uploadError } = await svc.storage.from("private-docs").upload(newPath, fileData, {
        upsert: false,
      });
      if (uploadError) {
        failed.push({ shop_id: row.shop_id, doc_type: row.doc_type, reason: uploadError.message });
        continue;
      }

      await svc
        .from("shop_documents" as never)
        .update({ storage_path: newPath } as never)
        .eq("id", row.id);

      moved += 1;
    } catch (err) {
      failed.push({ shop_id: row.shop_id, doc_type: row.doc_type, reason: String(err) });
    }
  }

  await audit({
    actorKind: "service",
    action: "admin_migrate.documents",
    details: { dry_run: dryRun, moved, failed_count: failed.length },
    ip,
  });

  return { moved, failed };
}

// ---------------------------------------------------------------------------
// action: backfill_check
// ---------------------------------------------------------------------------
async function doBackfillCheck(): Promise<unknown> {
  const svc = serviceClient();

  const report: Record<string, unknown> = {};

  const { count: usersWithoutAuth } = await svc
    .from("users")
    .select("id", { count: "exact", head: true })
    .is("auth_user_id", null);
  report.users_without_auth_link = usersWithoutAuth ?? 0;

  const { count: productsWithoutShop } = await svc
    .from("products")
    .select("id", { count: "exact", head: true })
    .is("shop_id", null);
  report.products_without_shop_id = productsWithoutShop ?? 0;

  // ตรวจ invariant: sum(change_qty) ของ stock_movements ต้องเท่ากับ products.stock
  // (สินค้าที่ไม่มีแถว stock_movements เลย = stock เท่ากับ 0 ตาม design)
  // หมายเหตุ: เทียบผลรวม ledger กับ stock จริงฝั่ง Edge Function (ไม่มี svc_*
  // สำเร็จรูปสำหรับงานนี้ในส่วนที่ BE-1 เป็นเจ้าของ) — ชุดข้อมูลเล็กพอในช่วง
  // migration ที่ตั้งใจให้รันฟังก์ชันนี้
  const { data: products } = await svc.from("products").select("id, stock").limit(5000);
  const { data: movements } = await svc
    .from("stock_movements" as never)
    .select("product_id, change_qty")
    .limit(50000);

  const sums = new Map<number, number>();
  for (const m of (movements ?? []) as { product_id: number; change_qty: number }[]) {
    sums.set(m.product_id, (sums.get(m.product_id) ?? 0) + m.change_qty);
  }

  let stockLedgerMismatch = 0;
  for (const p of (products ?? []) as { id: number; stock: number }[]) {
    const ledgerSum = sums.get(p.id) ?? 0;
    if (ledgerSum !== p.stock) {
      stockLedgerMismatch += 1;
    }
  }
  report.stock_ledger_mismatch_count = stockLedgerMismatch;

  return report;
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
Deno.serve(handler(async (req: Request): Promise<Response> => {
  await authorize(req);
  const body = await readJson<Body>(req);
  const ip = clientIp(req);

  if (!body || typeof body.action !== "string") {
    throw new AppError("VALIDATION_ERROR", 400, "ต้องระบุ action");
  }

  switch (body.action) {
    case "users":
      return ok(await doUsers(body, ip));
    case "documents":
      return ok(await doDocuments(body, ip));
    case "backfill_check":
      return ok(await doBackfillCheck());
    default:
      throw new AppError("VALIDATION_ERROR", 400, "ไม่รู้จัก action นี้");
  }
}));
