# Supabase V2 migration/function tests

This directory holds **local-only** test harnesses for `supabase/migrations/**`
and `supabase/functions/**`. Nothing here ever talks to the real Supabase
project (`ppuuyzsyroexgoluabon`) — everything runs against an in-process
Postgres (PGlite, Postgres compiled to WASM, no Docker/network required).

## 1. Migrations: `pglite/` (PGlite harness)

Runs every migration for real, in order, against a from-scratch Postgres,
then runs a set of RLS/business-logic smoke tests.

```bash
cd supabase/tests/pglite
npm install
node run.mjs                        # apply stubs + legacy schema + all migrations once (V2 + V3 14 ไฟล์)
node run.mjs --second-pass          # ...then re-apply all migrations again (idempotency check)
node run.mjs --smoke                # ...then run pre_smoke_consents.sql, smoke.sql, then every smoke_v3_*.sql
node run.mjs --second-pass --smoke  # all of the above
```

ลำดับของ `--smoke`:
1. `pre_smoke_consents.sql` — ให้ความยินยอมปัจจุบันแก่ผู้ใช้ 1–3 ก่อนเริ่มทดสอบ (มิฉะนั้น `create_order_v2` ของ V3 จะตอบ `CONSENT_REQUIRED` กับ smoke เดิม) ผู้ใช้ 4 (`staff1`) ตั้งใจไม่ให้ความยินยอมเพื่อทดสอบ `CONSENT_REQUIRED`
2. `smoke.sql` — ชุดทดสอบของ V2 (RLS, orders, refunds, payments, shipments, AI tools)
3. `smoke_v3_*.sql` ตามลำดับชื่อ — `smoke_v3_00_fixtures.sql` ต้องรันก่อนเสมอ (สร้างผู้ใช้ staff และตั้งค่าเริ่มต้น) ไฟล์อื่นเป็นอิสระต่อกันและสมมติว่า fixture รันแล้ว

การอ่านตาราง PASSED (ท้ายผลการรัน):
- แต่ละไฟล์พิมพ์บรรทัด `== <ชื่อไฟล์>: OK (PASSED n, SKIPPED m)` ทันทีหลังรันจบ
- ตอนท้ายมีตาราง `== Smoke summary` คอลัมน์ `file` / `result` (`OK` หรือ `FAILED`) / `passed` / `skipped`
- `passed` นับจากบรรทัด notice ที่ขึ้นต้นด้วย `TESTn PASSED` (ต้องมีตัวเลขหลัง TEST) บรรทัดที่รวมหลายเคสไว้ในบรรทัดเดียว เช่น `TEST10a-c PASSED` และบรรทัดอื่นที่ไม่ใช่ `TESTn` เช่น `RESTORE PASSED` **ไม่ถูกนับ** จึงเป็นตัวเลขขั้นต่ำ ไม่ใช่จำนวน assertion ทั้งหมด
- `FAILED` ในคอลัมน์ `result` หมายถึง SQL ใน ไฟล์นั้น error และจะมี `PASSED n before failure` ให้ดูว่าล้มตรงไหน
- `skipped` ต้องเป็น 0 (ไม่มี TEST ใดถูกข้าม)
- ผลล่าสุด (2026-10-13, `node run.mjs --second-pass --smoke`, ไม่มี SKIPPED และทุกไฟล์เป็น `OK`):

| ไฟล์ | passed |
|---|---|
| `smoke.sql` (V2) | 29 |
| `smoke_v3_00_fixtures.sql` | 0 (fixture ไม่มี TEST) |
| `smoke_v3_01_settings.sql` | 6 |
| `smoke_v3_02_legal.sql` | 18 |
| `smoke_v3_03_deletion.sql` | 11 |
| `smoke_v3_04_push.sql` | 3 |
| `smoke_v3_05_coupons.sql` | 6 |
| `smoke_v3_06_pickup_core.sql` | 10 |
| `smoke_v3_07_checkout.sql` | 11 |
| `smoke_v3_08_orders_integration.sql` | 16 |
| `smoke_v3_09_staff_ops.sql` | 8 |
| `smoke_v3_10_qc.sql` | 6 |
| `smoke_v3_11_finance.sql` | 13 |
| `smoke_v3_12_security.sql` | 2 |
| **รวม** | **139** (V2 29 + V3 110) |

Files:
- `00_supabase_stubs.sql` — reconstructs the slice of the Supabase platform
  (roles, `auth`, `storage`, `vault`, `cron`, `net` schemas) that the
  migrations depend on but that doesn't exist in plain Postgres/PGlite.
  **This is a best-effort stub, not a copy of Supabase's real
  implementation** — see the fidelity notes at the top of the file before
  trusting any specific result against it.
- `01_legacy_public.sql` — the pre-V2 production schema, reconstructed from
  `plookpinto_db_backup_20260830_0757.sql` (schema + seed data, taken
  verbatim where possible).
- `01b_legacy_extra.sql` — a few extra legacy objects that exist in the live
  app/code but weren't in that dump (`products.sale_price`,
  `shops.selfie_url/address/age/member_count`, `shop_members`,
  `shop_followers`, `shop_videos`, `v_products_with_shop`, legacy RPC stubs,
  plus a second seller + shop + product for more realistic RLS testing).
- `run.mjs` — the Node/PGlite runner described above.
- `smoke.sql` — the actual smoke test assertions (RLS, `create_order_v2`,
  stock ledger invariant, refunds, `svc_confirm_payment` idempotency,
  `upsert_shipment`, `get_public_settings`, AI tool read-only scope, product
  delete permissions, carriers column grants). Any failed assertion raises
  a SQL exception, which aborts the script with a non-zero exit code.
- `pre_smoke_consents.sql` — (V3) ให้ความยินยอมปัจจุบันแก่ผู้ใช้ 1–3 รันหลัง migration และก่อน `smoke.sql` (ดูลำดับด้านบน) ไม่ได้ปิดการตรวจสิทธิ์ใดใน SQL จริง
- `smoke_v3_00_fixtures.sql` — (V3) สร้างผู้ใช้ `staff1` (`level='staff'`) และตั้งค่า `system_settings` เริ่มต้นสำหรับการทดสอบ V3 รันก่อน `smoke_v3_01`…`12`
- `smoke_v3_01_settings.sql` … `smoke_v3_12_security.sql` — (V3) ทดสอบแยกตามแพ็กเกจ: การตั้งค่า, เอกสารกฎหมาย, การลบบัญชี, push outbox, คูปอง, การรับสินค้า (pickup core), checkout, การเชื่อมออเดอร์, งานหน้างานของ staff, QC, กระทบยอด/KRI และ security (สิทธิ์ EXECUTE และ RLS ของฟังก์ชันและตาราง V3)
  แต่ละเคสเขียนเป็นบล็อก `do $$ … raise notice 'TESTn PASSED' … $$` (ดู `supabase/DESIGN-V3.md` ข้อ F.3)

PGlite only bundles a subset of Postgres extensions; this harness uses the
ones the migrations actually need (`pgcrypto`, `pg_trgm`) and stubs the rest
(`pg_cron` -> `cron.*` tables/no-op functions that log what would have been
scheduled, `pg_net` -> `net.http_post()` logging to a table, Supabase Vault
-> a plain unencrypted `vault.secrets` table).

Known harness-only quirks (documented inline in the SQL where they bit us):
the whole multi-statement file passed to `db.exec()` runs as **one single
implicit transaction** (unlike real Supabase, where every PostgREST/RPC call
is its own transaction) — this made the raw `pg_dump` header's
`SET search_path = '';` / `SET row_security = off;` persist for the rest of
the session, and made transaction-local `set_config(..., true)` GUCs used by
the stock ledger leak between unrelated statements in `smoke.sql`. Both are
worked around in the harness scripts, not by weakening any real migration.

## 2. Edge Functions: `deno check` / `deno test`

```bash
npx -y deno check --node-modules-dir=none supabase/functions/<name>/index.ts
npx -y deno test  --node-modules-dir=none supabase/functions/_shared/promptpay.test.ts
```

Functions ของ V3 ที่ควรผ่าน `deno check` ก่อน deploy: `auth-flow`, `push-dispatch`, `admin-account-cleanup` (และ `_shared/fcm.ts` ที่ `push-dispatch` ใช้)
```bash
npx -y deno check --node-modules-dir=none supabase/functions/push-dispatch/index.ts
npx -y deno check --node-modules-dir=none supabase/functions/admin-account-cleanup/index.ts
npx -y deno check --node-modules-dir=none supabase/functions/auth-flow/index.ts
```

`--node-modules-dir=none` is needed because the repo has a root
`package.json` (frontend/backend monorepo) that otherwise makes Deno try to
resolve `npm:` specifiers via a local `node_modules` folder instead of its
own global npm cache.

## What this does NOT verify

- Nothing here exercises real Supabase Auth (GoTrue), real Storage (signed
  URLs, actual file upload limits), real Vault encryption, real `pg_cron`
  scheduling, real `pg_net` HTTP calls, or any external API (SlipOK,
  EasySlip, Thailand Post, Anthropic). Those need a real Supabase project
  and real credentials — see DESIGN-V2.md's "VERIFY" markers for exactly
  which behaviors still need to be hand-confirmed by Peak4567 before go-live.
- (V3) Nothing here sends a real FCM push or calls Firebase / Google OAuth, so
  `push-dispatch` and `_shared/fcm.ts` are not exercised end-to-end, and the
  `pg_net` call from `plk_push_dispatch` is only a stub. The `smoke_v3_*` files test
  the SQL side (outbox rows, claims, reports), not delivery. Checks that need a
  real device or Firebase project are listed in `SETUP-BACKEND.md` ข้อ 13.9.
