// supabase/functions/admin-migrate/index.ts
// Owner: WP-7b (พอร์ตจาก V2; actions documents/backfill_check ปรับให้ตรง schema escrow ตาม AUTH-MIGRATION-DESIGN G)
// verify_jwt = false (ตั้งใน supabase/config.toml) — ฟังก์ชันนี้ตรวจสอบสิทธิ์
// เองสองทาง: admin JWT (ผ่าน requireAdmin + 2FA) หรือ header x-migration-secret
// (= Edge secret MIGRATION_SECRET) ตาม AUTH-MIGRATION-DESIGN A.3 (E-users) / G
//
// Actions: users (นำเข้า public.users -> auth.users), documents (คัดลอกเอกสารร้านค้าไป private-docs),
//          backfill_check (รายงานอย่างเดียว ไม่แก้ข้อมูล)
// users และ documents เป็น dry run โดยค่าเริ่มต้น (ต้องส่ง dry_run:false ชัดเจนเพื่อจริง)
//
// VERIFY ก่อน go-live:
//   - auth.admin.createUser({ password_hash }) รองรับ bcrypt $2b$/$2a$ จริง
//     บนเวอร์ชัน GoTrue ของโปรเจกต์ — ถ้าไม่รองรับ ใช้ fallback
//     supabase/manual/legacy_auth_import.sql แทน
//   - โดเมนอีเมลปลอม @users.plookpinto.invalid ได้รับการยอมรับจาก GoTrue
//   - รูปแบบ URL สาธารณะของ bucket "uploads" ที่ใช้ extract storage path
//     (คาดว่าเป็น ".../storage/v1/object/public/uploads/<path>")
//   - shops มีคอลัมน์ selfie_url (ตามสคีมาจริง; harness มีแค่ id_card_url/farmer_registration_url)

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

interface Actor {
  actorUserId: number | null;
  actorKind: "admin" | "service";
}

const SYNTHETIC_DOMAIN = "users.plookpinto.invalid";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHOP_DOC_COLUMNS = ["id_card_url", "selfie_url", "farmer_registration_url"] as const;
const LEGACY_UPLOADS_MARKER = "/object/public/uploads/";
const SCAN_LIMIT = 20000;

async function authorize(req: Request): Promise<Actor> {
  const migrationSecret = Deno.env.get("MIGRATION_SECRET");
  const headerSecret = req.headers.get("x-migration-secret");

  if (migrationSecret && headerSecret && (await timingSafeEqual(headerSecret, migrationSecret))) {
    return { actorUserId: null, actorKind: "service" };
  }

  const { profile } = await requireAdmin(req);
  return { actorUserId: profile.id, actorKind: "admin" };
}

// escape อักขระ wildcard ของ ILIKE (ค่าที่มาจากข้อมูลผู้ใช้)
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => "\\" + m);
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
async function doUsers(body: Body, ip: string | null, actor: Actor): Promise<unknown> {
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
  let noPassword = 0;
  const skipped: { id: number; reason: string }[] = [];

  for (const row of (rows ?? []) as { id: number; username: string; email: string | null }[]) {
    const trimmedEmail = row.email?.trim().toLowerCase() ?? null;
    let resolvedEmail: string;
    let isSynthetic: boolean;

    if (trimmedEmail && EMAIL_RE.test(trimmedEmail)) {
      // ซ้ำกับผู้ใช้ id น้อยกว่า (ที่ได้อีเมลจริงไปแล้ว) => ใช้อีเมลปลอมแทน
      const { data: dupe } = await svc
        .from("users")
        .select("id")
        .ilike("email", escapeLike(trimmedEmail))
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
    if (!hash) noPassword += 1;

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
    actorUserId: actor.actorUserId,
    actorKind: actor.actorKind,
    action: "admin_migrate.users",
    details: {
      dry_run: dryRun,
      migrated,
      synthetic_email: syntheticEmail,
      no_password: noPassword,
      skipped_count: skipped.length,
    },
    ip,
  });

  return { dry_run: dryRun, migrated, synthetic_email: syntheticEmail, no_password: noPassword, skipped };
}

// ---------------------------------------------------------------------------
// action: documents (AUTH-MIGRATION-DESIGN D: shops.*_url -> private-docs)
// ---------------------------------------------------------------------------
function extractUploadsPath(publicUrl: string): string | null {
  const idx = publicUrl.indexOf(LEGACY_UPLOADS_MARKER);
  if (idx === -1) return null;
  const path = publicUrl.slice(idx + LEGACY_UPLOADS_MARKER.length).split("?")[0];
  return path.length > 0 ? decodeURIComponent(path) : null;
}

function extExt(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot === -1 ? "bin" : path.slice(dot + 1).toLowerCase();
}

async function doDocuments(body: Body, ip: string | null, actor: Actor): Promise<unknown> {
  const dryRun = body.dry_run !== false;
  const limit = body.limit !== undefined ? int(body.limit, { min: 1, max: 500 }) : 100;

  const svc = serviceClient();
  const selectCols = ["id", "user_id", ...SHOP_DOC_COLUMNS].join(", ");
  const { data: rows, error } = await svc
    .from("shops")
    .select(selectCols)
    .order("id", { ascending: true })
    .limit(limit);

  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านรายชื่อเอกสารร้านค้าได้");
  }

  let moved = 0;
  const failed: { shop_id: number; column: string; reason: string }[] = [];

  for (const row of (rows ?? []) as unknown as Record<string, unknown>[]) {
    const shopId = row["id"] as number;
    const userId = row["user_id"] as number;

    for (const column of SHOP_DOC_COLUMNS) {
      const value = row[column];
      // เฉพาะค่าที่ยังเป็น URL ของ bucket เดิม (ค่าที่เป็น path ใหม่แล้วถูกข้าม => idempotent)
      if (typeof value !== "string" || !value.includes(LEGACY_UPLOADS_MARKER)) continue;

      try {
        const path = extractUploadsPath(value);
        if (!path) {
          failed.push({ shop_id: shopId, column, reason: "ไม่สามารถแยก path จาก URL ได้" });
          continue;
        }

        if (dryRun) {
          moved += 1;
          continue;
        }

        const { data: fileData, error: downloadError } = await svc.storage.from("uploads").download(path);
        if (downloadError || !fileData) {
          failed.push({ shop_id: shopId, column, reason: downloadError?.message ?? "ดาวน์โหลดไฟล์ไม่สำเร็จ" });
          continue;
        }

        // โฟลเดอร์เจ้าของ = auth uid ของเจ้าของร้าน (ให้ storage policy owner-folder ทำงาน)
        const { data: userRow } = await svc
          .from("users")
          .select("auth_user_id")
          .eq("id", userId)
          .maybeSingle();
        const authUserId = (userRow as { auth_user_id: string | null } | null)?.auth_user_id ?? null;
        const ownerFolder = authUserId ?? `legacy-${userId}`;

        const newPath = `${ownerFolder}/shop-docs/${crypto.randomUUID()}.${extExt(path)}`;
        const { error: uploadError } = await svc.storage.from("private-docs").upload(newPath, fileData, {
          upsert: false,
        });
        if (uploadError) {
          failed.push({ shop_id: shopId, column, reason: uploadError.message });
          continue;
        }

        const { error: updateError } = await svc
          .from("shops")
          .update({ [column]: newPath })
          .eq("id", shopId);
        if (updateError) {
          // ไฟล์ถูกคัดลอกแล้วแต่คอลัมน์ยังชี้ไฟล์เดิม: ลบสำเนาใหม่เพื่อไม่ให้ค้าง
          await svc.storage.from("private-docs").remove([newPath]);
          failed.push({ shop_id: shopId, column, reason: updateError.message });
          continue;
        }

        moved += 1;
      } catch (err) {
        failed.push({ shop_id: shopId, column, reason: String(err) });
      }
    }
  }

  await audit({
    actorUserId: actor.actorUserId,
    actorKind: actor.actorKind,
    action: "admin_migrate.documents",
    details: { dry_run: dryRun, moved, failed_count: failed.length },
    ip,
  });

  return { dry_run: dryRun, moved, failed };
}

// ---------------------------------------------------------------------------
// action: backfill_check (รายงานอย่างเดียว ไม่แก้ข้อมูล; ไม่ส่ง password_hash กลับ)
// ---------------------------------------------------------------------------
function duplicateGroups(values: (string | null)[]): number {
  const counts = new Map<string, number>();
  for (const v of values) {
    if (!v) continue;
    const key = v.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let groups = 0;
  for (const c of counts.values()) {
    if (c > 1) groups += 1;
  }
  return groups;
}

async function doBackfillCheck(): Promise<unknown> {
  const svc = serviceClient();
  const report: Record<string, unknown> = {};

  const { data: users, error: usersErr } = await svc
    .from("users")
    .select("id, username, email, auth_user_id, password_hash")
    .order("id", { ascending: true })
    .limit(SCAN_LIMIT);
  if (usersErr) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านข้อมูลผู้ใช้ได้");
  }
  const rows = (users ?? []) as {
    id: number; username: string; email: string | null; auth_user_id: string | null; password_hash: string | null;
  }[];
  report.users_scanned = rows.length;
  report.scan_truncated = rows.length >= SCAN_LIMIT;

  report.users_without_auth_link = rows.filter((r) => r.auth_user_id === null).length;
  report.users_without_email = rows.filter((r) => !r.email || r.email.trim() === "").length;
  report.duplicate_username_groups = duplicateGroups(rows.map((r) => r.username));
  report.duplicate_email_groups = duplicateGroups(rows.map((r) => r.email));

  // hash prefix histogram เท่านั้น (ไม่คืนค่า hash)
  const histogram: Record<string, number> = {};
  for (const r of rows) {
    const h = r.password_hash;
    const key = !h ? "null" : h.startsWith("$2a$") ? "$2a$" : h.startsWith("$2b$") ? "$2b$"
      : h.startsWith("$2y$") ? "$2y$" : "other";
    histogram[key] = (histogram[key] ?? 0) + 1;
  }
  report.password_hash_prefix_histogram = histogram;

  // ผู้ขายในออเดอร์ที่ไม่มีผู้ใช้ตรง username (orders.seller_username ใช้ = เทียบตรงตัว)
  const usernames = new Set(rows.map((r) => r.username));
  const { data: orders, error: ordersErr } = await svc
    .from("orders")
    .select("seller_username")
    .not("seller_username", "is", null)
    .limit(SCAN_LIMIT);
  if (ordersErr) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านข้อมูลคำสั่งซื้อได้");
  }
  const orphanSellers = new Set<string>();
  for (const o of (orders ?? []) as { seller_username: string | null }[]) {
    if (o.seller_username && !usernames.has(o.seller_username)) {
      orphanSellers.add(o.seller_username);
    }
  }
  report.orders_with_unknown_seller_username = orphanSellers.size;

  return report;
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
Deno.serve(handler(async (req: Request): Promise<Response> => {
  const actor = await authorize(req);
  const body = await readJson<Body>(req);
  const ip = clientIp(req);

  if (!body || typeof body.action !== "string") {
    throw new AppError("VALIDATION_ERROR", 400, "ต้องระบุ action");
  }

  switch (body.action) {
    case "users":
      return ok(await doUsers(body, ip, actor));
    case "documents":
      return ok(await doDocuments(body, ip, actor));
    case "backfill_check":
      return ok(await doBackfillCheck());
    default:
      throw new AppError("VALIDATION_ERROR", 400, "ไม่รู้จัก action นี้");
  }
}));
