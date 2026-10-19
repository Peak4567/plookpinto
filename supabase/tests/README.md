# ทดสอบฐานข้อมูล (PGlite harness)

โฟลเดอร์ `supabase/tests/pglite/` ใช้ PGlite (Postgres ใน Node) รัน migrations ของ repo และ smoke tests โดยไม่ต้องใช้ Supabase จริง

## วิธีรัน

```bash
cd supabase/tests/pglite
npm install
node run.mjs --second-pass --smoke                      # ก่อน cutover (ค่าเริ่มต้น)
node run.mjs --second-pass --smoke --cutover            # + cutover, rollback, cutover ใหม่
node run.mjs --second-pass --smoke --cutover --contract # + contract (ใช้ --contract ก็รัน cutover ให้เอง)
```

| flag | ทำอะไร |
|---|---|
| `--second-pass` | รัน migration ทุกไฟล์ซ้ำ (ตรวจ idempotency) |
| `--smoke` | รัน smoke ตามระยะ (stage) และสรุปผล; exit 1 ถ้ามี SQL error หรือไฟล์ที่รันไม่มี `TESTn PASSED` |
| `--cutover` | หลัง smoke ระยะ pre: apply `supabase/cutover/20261017000900_auth_cutover_rls.sql` **สองรอบ**, รัน smoke ระยะ cutover, apply `rollback_auth_cutover.sql`, รัน smoke ระยะ rollback, แล้ว apply cutover กลับ |
| `--contract` | ต่อจาก cutover: apply `supabase/manual/20270101000000_auth_contract.sql` สองรอบ แล้วรัน smoke ระยะ contract |

ลำดับการ apply: `00_supabase_stubs.sql` → `01_legacy_public.sql` → `01b_legacy_extra.sql` → `supabase/migrations/*.sql` (ตามชื่อ) → `_helpers.sql` (ตัวช่วย `test.*`, ไม่ใช่ smoke)

## ระยะของ smoke (stage)

ไฟล์ smoke ประกาศระยะด้วยบรรทัดหัวไฟล์ `-- stage: pre|cutover|rollback|contract` (ไม่มี = `pre`) ไฟล์ของระยะที่ไม่ได้ร้องขอจะแสดงเป็น SKIPPED (ไม่นับว่า fail)

| ไฟล์ | ระยะ | เนื้อหา |
|---|---|---|
| `smoke_00_escrow_basics.sql` | pre | flow escrow พื้นฐาน |
| `smoke_10_stock_ledger.sql` | pre | ledger สต็อก, `seller_adjust_stock`, upload limits |
| `smoke_11_version_policy.sql` | pre | นโยบายเวอร์ชันแอป |
| `smoke_20_auth_foundation.sql` | pre | session 2FA, suspended, require_*, on_auth_user_created, svc_resolve_login_identifier, rate limit, trusted devices, step-up |
| `smoke_21_identity_wrappers.sql` | pre | wrapper ที่ไม่รับ p_user_id: spoofing, gate staff/admin, ธนาคาร (step-up, audit, โควตา), ledger reasons |
| `smoke_22_shop_user.sql` | pre | RPC ร้านค้าและผู้ใช้ (`submit_shop_application`, `admin_review_shop`, `admin_set_user_status`) |
| `smoke_23_cutover_rls.sql` | cutover | RLS ทุกตาราง, column grants, guard, storage, overload ที่ไม่ถูกเรียก, svc_* |
| `smoke_24_rollback.sql` | rollback | rollback คืนสู่สถานะ expand (RLS, grants, overload), hotfix ยังอยู่ |
| `smoke_30_contract.sql` | contract | password_hash / legacy RPC ถูกลบ, wrapper ยังทำงาน, สมัครใหม่ยังได้ |
| `smoke_40_registry.sql` | pre | ทะเบียน RPC ที่ client เรียกได้ (`app.client_rpc_registry`, `app.register_client_rpc`) |
| `smoke_40b_registry_cutover.sql` | cutover | cutover อ่านทะเบียน: ทุก signature มีอยู่จริง, `authenticated` เรียกได้, `anon` เฉพาะที่อนุญาต |
| `smoke_41_pickup_core.sql` | pre | รับที่โรงเรียน ส่วน A: วันรับ/จัดรอบ, วันปิด, รหัสรับ 4 หลัก, `confirm_payment` ใหม่ |
| `smoke_42_pickup_staff.sql` | pre | รับที่โรงเรียน ส่วน B: เจ้าหน้าที่ส่งมอบ (รหัสผิดล็อก), ผู้ซื้อยืนยันรับเอง, ของไม่ถูกรับ (`unclaimed`), เลื่อนรอบ, `svc_close_pickup_day` |
| `smoke_43_legal_consent.sql` | pre | เอกสารกฎหมาย (immutable), การยอมรับ (consent), MOU ผู้ขาย, `require_consent` |
| `smoke_44_push_inbox.sql` | pre | push outbox/token, กล่องข้อความและประกาศ, trigger แจ้งเตือนของออเดอร์และการจ่ายเงิน |
| `smoke_45_coupons_checkout.sql` | pre | คูปองร้าน/โรงเรียน, สูตรยอดและ payout, การจอง/คืนโควตา, `create_order`/`cancel_order` ใหม่, subsidy |
| `smoke_46_account_deletion.sql` | pre | ขอลบบัญชี → แอดมินอนุมัติ → anonymize, บล็อกเมื่อมีออเดอร์/payout ค้าง |
| `smoke_47_qc.sql` | pre | QC รับ/ตีกลับ (idempotency), เจ้าหน้าที่เห็นเฉพาะของตน, ปรับสต็อกผ่าน ledger |
| `smoke_48_reviews.sql` | pre | รีวิวและคะแนนร้าน: สิทธิ์รีวิว, แก้/ลบ, ร้านตอบกลับ, แอดมินซ่อนรีวิว |
| `smoke_49_ai.sql` | pre | ผู้ช่วย AI: ตั้งค่า, คีย์ใน Vault (ไม่อ่านได้จาก client), โควตาต่อวัน, ประวัติแชท |
| `smoke_49_kri.sql` | pre | KRI dashboard (เฉพาะแอดมิน), แคชติดตามพัสดุ, สิทธิ์ `svc_*`, pg_cron ข้ามเมื่อไม่มี secret |

> ยังไม่มี `smoke_59_v3_cutover.sql` (ตรวจ registry ทั้งหมดและ RLS ของตารางใหม่ระดับ cutover) — เป็นงานที่ยังค้างจากแผน BE-14

เพิ่มไฟล์ใหม่: ตั้งชื่อ `smoke_NN_*.sql`, ใส่ `-- stage:` ที่หัวไฟล์, ใช้ fixture prefix ของตัวเองเพื่อไม่ชนกับไฟล์อื่น, และพิมพ์ `RAISE NOTICE 'TESTn PASSED: ...'` ต่อการทดสอบหนึ่งชุด (การล้มเหลวใช้ `RAISE EXCEPTION`)

### ผลล่าสุด (`node run.mjs --second-pass --smoke --cutover --contract`)

| ระยะ | จำนวนไฟล์ | TEST PASSED |
|---|---|---|
| pre | 17 | 208 |
| cutover | 2 | 28 |
| rollback | 1 | 8 |
| contract | 1 | 5 |
| **รวม** | **21 ไฟล์ (ทั้งหมด OK, SKIPPED 0)** | **249** |

ชุด pre เดิม (smoke_00–22) รวม 69 ข้อ และชุด pre ของ V3 (smoke_40–49, BE-0 ถึง BE-13) รวม 139 ข้อ — ตัวเลข 106 ในเอกสารเก่าเป็นยอดของชุดก่อนเพิ่มโมดูล V3 จึงไม่ใช่ยอดปัจจุบัน

## ตัวช่วยทดสอบ (`_helpers.sql`, schema `test`)

- `test.login_as(username, elevated default true)` สร้าง `auth.sessions` (+ 2FA ถ้า elevated) ตั้ง JWT claims แล้ว `set role authenticated`
- `test.logout()`, `test.as_owner()`, `test.as_authenticated()`, `test.as_anon()`
- `test.expect_fail(sql, sqlstate, detail)` ต้องล้มเหลวด้วย SQLSTATE/DETAIL ที่ระบุ (ใส่ `null` เพื่อไม่ตรวจ)
- `test.put(k, v)` / `test.get(k)` เก็บค่าข้ามบล็อก

## ข้อจำกัด

- PGlite ไม่มี GoTrue, PostgREST, Storage จริง, pg_cron จริง: ตรวจ logic ของ SQL และสิทธิ์ของ role เท่านั้น
- ไม่ได้ทดสอบ `supabase/manual/legacy_auth_import.sql` (ต้องการคอลัมน์ `auth.users` เต็มของ GoTrue)
- ห้ามนำ `_helpers.sql` ไปรันบนฐานข้อมูลจริง (สร้างสคีมา `test` และเปิดสิทธิ์ execute ให้ public)
