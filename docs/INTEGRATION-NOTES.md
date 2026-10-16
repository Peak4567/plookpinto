# บันทึกการเชื่อมต่อ (Integration Notes) — branch feature/bank-payment-escrow

เอกสารนี้สรุปสิ่งที่เพิ่มในรอบนี้ สัญญา RPC ที่ฝั่งแอปต้องใช้ วิธีรันเทสต์ และปัญหาที่พบในไฟล์ escrow (ไม่ได้แก้ไฟล์นั้น)

## 1. สิ่งที่เพิ่ม

| ไฟล์ | หน้าที่ |
|---|---|
| `supabase/migrations/20261016000100_app_version_policy.sql` | คอลัมน์นโยบายเวอร์ชันแอปใน `system_settings` (พอร์ตจาก `20261005000000_app_version_policy.sql`) |
| `supabase/migrations/20261016000200_stock_ledger_image_limits.sql` | ตาราง `stock_movements` + trigger บันทึกทุกการเปลี่ยน `products.stock`, RPC 3 ตัว, ค่าขนาดรูปสินค้า |
| `supabase/tests/pglite/run.mjs` | ตัวรัน harness: stubs -> legacy -> migration ทั้งโฟลเดอร์ตามลำดับชื่อไฟล์ (`--second-pass`, `--smoke`) |
| `supabase/tests/pglite/00_supabase_stubs.sql` | stubs (เพิ่ม placeholder ของ `pg_cron` ให้ `CREATE EXTENSION IF NOT EXISTS pg_cron` ผ่านใน PGlite) |
| `supabase/tests/pglite/01_legacy_public.sql`, `01b_legacy_extra.sql` | คัดลอกจาก harness ของ `plookpinto` |
| `supabase/tests/pglite/smoke_00_escrow_basics.sql` | 13 เทสต์: สิทธิ์ admin/staff, create_order, confirm_payment, cancel, expire, school/home flow, คืนเงิน, get_seller_orders |
| `supabase/tests/pglite/smoke_10_stock_ledger.sql` | 13 เทสต์: ledger, seller_adjust_stock, get_stock_movements, get_upload_limits, sync bucket |
| `supabase/tests/pglite/smoke_11_version_policy.sql` | 8 เทสต์: semver check, ลำดับ min <= latest, https store URL |
| `docs/INTEGRATION-NOTES.md` | เอกสารนี้ |

ไม่ได้แก้: `supabase/migrations/20261015000000_order_fulfillment.sql` และไฟล์ฝั่ง frontend

## 2. สัญญา RPC (ฝั่งแอปเรียกผ่าน `supabase.rpc`)

ระบบนี้ไม่ใช้ Supabase Auth: ทุก RPC รับ `p_user_id` จากไคลเอนต์และตรวจสิทธิ์จากตาราง `users.level` ภายในฟังก์ชัน

### 2.1 `seller_adjust_stock(p_user_id int, p_product_id int, p_delta int, p_reason text, p_note text default null)` -> `jsonb`

- ผู้เรียก: เจ้าของสินค้า (`products.added_by` = username ของผู้เรียก) หรือ `level = 'admin'`
- `p_reason` ที่รับ:
  - `seller_restock`: ต้อง `p_delta > 0`
  - `seller_adjust`: `p_delta` บวกหรือลบ
  - `admin_adjust`: เฉพาะ admin
- ข้อจำกัด: `p_delta` ต้องไม่เป็น 0, `|p_delta| <= 100000`, สต็อกหลังปรับต้อง `>= 0`, หมายเหตุไม่เกิน 200 ตัวอักษร
- ผลลัพธ์:
```json
{ "product_id": 12, "stock": 15, "movement_id": 47 }
```
- ข้อผิดพลาด (RAISE EXCEPTION, ข้อความภาษาไทย): ไม่พบบัญชี / ไม่พบสินค้า / ไม่มีสิทธิ์ / เหตุผลไม่ถูกต้อง / สต็อกจะติดลบ

### 2.2 `get_stock_movements(p_user_id int, p_product_id int, p_limit int default 50)` -> `jsonb` (array)

- ผู้เรียก: เจ้าของสินค้าหรือ admin เท่านั้น
- `p_limit` ถูกจำกัดช่วง 1..200 (ค่าที่ไม่ได้ส่งคือ 50)
- เรียงจากใหม่ไปเก่า (`id` มาก่อน)
- ผลลัพธ์:
```json
[
  { "id": 47, "delta": 5, "stock_after": 15, "reason": "seller_restock",
    "note": "เติมของ", "order_id": null, "actor_name": "seller01", "created_at": "2026-10-16T10:00:00+07:00" },
  { "id": 46, "delta": -2, "stock_after": 10, "reason": "order",
    "note": null, "order_id": 14, "actor_name": "buyer01", "created_at": "2026-10-16T09:30:00+07:00" }
]
```
- `reason` ที่เป็นไปได้: `order`, `cancel_restock`, `return_restock`, `seller_restock`, `seller_adjust`, `admin_adjust`
- `actor_name` เป็น `null` เมื่อการเปลี่ยนแปลงมาจากระบบ (เช่น ตอนเปิดสินค้าที่ไม่มีผู้ใช้ระบุ)

### 2.3 `get_upload_limits()` -> `jsonb` (anon เรียกได้)

```json
{ "product_image_max_kb": 1024, "product_image_max_dimension": 1600 }
```

- ค่ามาจาก `system_settings.product_image_max_kb` (ช่วง 100..20480) และ `product_image_max_dimension` (ช่วง 320..4096)
- ค่าเริ่มต้น 1024 KB / 1600 px
- แอปควรใช้ RPC นี้แทน `system_settings.max_upload_size` (คอลัมน์เดิมเลิกใช้)
- เมื่อแอดมินแก้ `product_image_max_kb` trigger `system_settings_apply_product_image_limit` จะปรับ `storage.buckets.file_size_limit` ของ bucket `product-images` ให้ตรง ถ้า bucket มีอยู่ ถ้าปรับไม่ได้จะเป็นแค่ WARNING ในฐานข้อมูล ไม่ทำให้การบันทึกค่าล้มเหลว

### 2.4 นโยบายเวอร์ชันแอป (อ่านตรงจากตาราง `system_settings` ด้วย anon key)

| คอลัมน์ | ชนิด | เงื่อนไข |
|---|---|---|
| `latest_version` | text | NULL หรือ `x.y.z` |
| `min_supported_version` | text | NULL หรือ `x.y.z`, ต้อง `<=` `latest_version` (เทียบเชิงตัวเลขผ่าน `public._app_version_num`) |
| `android_store_url` | text | NULL หรือขึ้นต้นด้วย `https://` |
| `update_message` | text | ข้อความภาษาไทย |

NULL ทั้งหมด = แอปไม่แจ้งอัปเดตและไม่บล็อก (ค่าเริ่มต้นหลังรัน migration)

## 3. ผลกระทบต่อ escrow (สต็อก)

- `create_order` แทรก `order_items` ก่อนแล้วจึง `UPDATE products.stock` -> trigger `order_items_stock_context` ตั้งบริบท `reason='order'`, `order_id`, `actor` (ผู้ซื้อ) ให้ก่อน ดังนั้นการตัดสต็อกตอนสั่งซื้อบันทึกครบ
- trigger `products_stock_ledger` อ่านบริบทแล้วรีเซ็ตทันที (ใช้ครั้งเดียว) จึงไม่ค้างไปยังการเปลี่ยนสต็อกครั้งถัดไปในธุรกรรมเดียวกัน
- ค่าเริ่มต้นเมื่อไม่มีบริบท: ลด = `order`, เพิ่ม = `cancel_restock` (order_id เป็น NULL) ใช้กับ `_restock_order`, การยืนยันชำระหลังหมดเวลา (revive) และการแก้สต็อกตรงด้วย SQL
- ข้อจำกัด: การคืนสต็อกจาก `_restock_order` จะเป็น `cancel_restock` เสมอ (แม้เป็นการคืนเงินตามตั๋ว return) และไม่มี `order_id`

ข้อเสนอแก้ escrow (ทำเมื่อได้รับอนุมัติให้แก้ไฟล์นั้น): ใน `_restock_order` ให้วนลูปต่อสินค้าหนึ่งแถว และก่อนแต่ละ `UPDATE products` ตั้ง `set_config('plk.stock_order_id', p_order_id::text, true)` และ `set_config('plk.stock_reason', 'cancel_restock' | 'return_restock', true)` เพื่อให้ ledger ระบุคำสั่งซื้อและเหตุผลได้ตรง ถ้าไม่ทำ ค่าเริ่มต้นยังทำงานได้แต่ความละเอียดต่ำกว่า

## 4. วิธีรันเทสต์

```bash
cd supabase/tests/pglite
npm install
node run.mjs --second-pass --smoke
```

- ขั้นแรก: stubs -> `01_legacy_public.sql` -> `01b_legacy_extra.sql` -> `supabase/migrations/*.sql` ตามลำดับชื่อไฟล์
- `--second-pass`: รัน migration ซ้ำทั้งหมดเพื่อตรวจ idempotency
- `--smoke`: รัน `smoke_*.sql` ตามลำดับชื่อ นับบรรทัด `TESTn PASSED` จาก NOTICE ถ้ามี SQL error หรือไฟล์ใดไม่มี PASSED เลย จะ exit ด้วยรหัส 1
- ผลล่าสุด: `smoke_00` 13/13, `smoke_10` 13/13, `smoke_11` 8/8 รวม 34 PASSED, exit 0 ทั้งสองรอบ (first pass และ second pass)
- ข้อจำกัดของ PGlite: ไม่มี pg_cron จริง (ใช้ stub บันทึกการเรียกแทน), ไม่มี GoTrue/JWT จริง, ไม่มี Storage จริง (`storage.buckets` เป็นตารางจำลอง) ผลเทสต์จึงยืนยัน logic ของ SQL แต่ไม่ยืนยันพฤติกรรมของ Supabase จริง

## 5. ปัญหาที่พบในไฟล์ escrow `20261015000000_order_fulfillment.sql`

ไฟล์นี้รัน apply และ idempotent ได้ถูกต้องใน PGlite ไม่ต้องแก้ไฟล์ แต่พบปัญหาต่อไปนี้:

1. **[สูง] `get_seller_orders(p_seller_username)` ไม่มีการตรวจสิทธิ์** ฟังก์ชันเป็น SECURITY DEFINER และให้ `anon` เรียกได้ ทำให้ใครก็ตามที่มี anon key อ่าน `buyer_name` และ `buyer_phone` ของคำสั่งซื้อของร้านใดก็ได้ ควรผูกกับ `p_user_id` ของเจ้าของร้านเหมือน RPC อื่น
2. **[สูง] RPC ที่รับ `p_user_id` จากไคลเอนต์ (ไม่มี Supabase Auth)** เช่น `upsert_my_bank_account`, `get_my_bank_account`, `get_payment`, `create_order`, `buyer_confirm_received`, `request_return`, `seller_confirm_order` (รับ username) และ `admin_*` ทั้งหมด ผู้เรียกที่รู้ `user_id` สามารถทำแทนผู้อื่นได้ ที่อันตรายที่สุดคือ `upsert_my_bank_account`: เปลี่ยนบัญชีรับเงินของร้านค้าได้ ทำให้ `seller_payout` ถูกโอนไปยังบัญชีอื่นได้ ควรแก้ก่อนเปิดใช้จริง (เช่น ให้ Edge Function ตรวจ JWT แล้วส่ง user id ที่ยืนยันแล้วเข้ามา หรือย้ายเข้า service_role เท่านั้น)
3. **[กลาง] `create_order` ไม่ตรวจ `products.status = 'อนุมัติ'`** ระบบเดิม (`20261010000500_orders_wallet_refunds.sql` และ `20261013000710_checkout_v3.sql`) ปฏิเสธสินค้าที่ยังไม่อนุมัติ/ถูกปฏิเสธ แต่ escrow ไม่มีเงื่อนไขนี้ ผู้ซื้อจึงสั่งสินค้าที่ยังรออนุมัติได้ (ยืนยันจากการอ่านโค้ด ยังไม่ได้ทดสอบด้วยเทสต์)
4. **[กลาง] การตั้ง `payout_amount` รวมค่าส่ง** `payout_amount = subtotal + home_delivery_fee` ตามที่ `docs/ORDER_FLOW_SPEC.md` ระบุไว้ (ร้านได้ค่าส่ง) จึงไม่ใช่บั๊กแต่ควรยืนยันกับทีมธุรกิจ เพราะเป็นต้นทุนของร้านเมื่อส่งเอง (`home`)

## 6. ข้อควรระวังสำหรับแอป

- ห้ามเขียน `products.stock` ตรงจากแอป ให้ใช้ `seller_adjust_stock` เสมอ เพื่อให้ ledger มีผู้กระทำและหมายเหตุ
- ประวัติสต็อกของสินค้าที่สร้างหลังรัน migration นี้ เริ่มจากแถวตอนสร้างสินค้า (`seller_restock`) และผลรวม `delta` เท่ากับ `products.stock` เสมอ สินค้าที่มีอยู่เดิมไม่มีแถวยกยอด ดังนั้นผลรวมจะเท่ากับ `products.stock` ลบด้วยสต็อกตอนรัน migration
- ตาราง `stock_movements` ไม่มีสิทธิ์ตรงให้ anon/authenticated อ่านหรือเขียน

## 7. Auth foundation (WP-1)

ไฟล์: `supabase/migrations/20261017000100_auth_hotfix.sql` (verbatim จาก V2 emergency_hotfix: ซ่อน `users.password_hash`, revoke `forgot_password_reset` / `adjust_wallet_balance`) และ `supabase/migrations/20261017000200_auth_foundation.sql` (โครงสร้างทั้งหมด) สัญญาเต็มอยู่ในคอมเมนต์หัวไฟล์ foundation ส่วนนี้สรุปสิ่งที่ WP-2/7b/9/10 ต้องใช้

**Helper ฝั่ง identity (schema `app`, security definer, search_path = '')**
- `app.current_user_id() returns integer` (null ถ้า anon / ยังไม่ elevate 2FA / suspended) และ `app.current_username() returns text` (anon `execute` ได้)
- `app.is_admin() returns boolean`, `app.is_staff() returns boolean` (level `staff` หรือ `admin`)
- `app.require_user() returns integer` ผิดพลาดด้วย `28000` ข้อความ `กรุณาเข้าสู่ระบบ` DETAIL `NOT_AUTHENTICATED`
- `app.require_staff() returns text` และ `app.require_admin() returns text` คืน username ผิดพลาดด้วย `42501` DETAIL `FORBIDDEN`
- `app.require_step_up(p_purpose text) returns integer` ตรวจและใช้ step-up grant ครั้งเดียว (อายุ 10 นาที) purpose ต้องเป็น `'bank_account'` หรือ `'email_change'` ไม่มี grant => `P0001` DETAIL `STEP_UP_REQUIRED` (ข้อความเป็นภาษาไทย) เรียกใน transaction เดียวกับงานจริง ถ้างานล้มเหลว grant จะไม่ถูกใช้ไป
- `require_*` และ `require_step_up` ให้สิทธิ์ `authenticated` เท่านั้น

**Service-only (`public.svc_*`, grant ให้ `service_role` เท่านั้น)**
- `svc_session_user(p_auth_user_id uuid, p_session_id uuid) returns table(user_id int, username text, level text)` 0 แถว = ไม่ผ่าน / ถูกเพิกถอน / ถูกระงับ
- `svc_trusted_device_issue(p_user_id int, p_device_hash text, p_label text default null) returns jsonb` คืน `{device_id, expires_at}`; `p_device_hash` = SHA-256 แบบ hex 64 ตัวของ secret 32 ไบต์ (Edge สุ่มและแฮชเอง secret ดิบไม่เข้า DB); หมดอายุ 30 วันนับจากสร้าง
- `svc_trusted_device_verify(p_user_id int, p_device_hash text) returns uuid` คืน device_id หรือ null; อัปเดต `last_used_at`
- `svc_trusted_device_list(p_user_id int) returns table(device_id uuid, label, created_at, last_used_at, expires_at)`
- `svc_trusted_device_revoke(p_user_id int, p_device_id uuid) returns boolean`
- `svc_trusted_device_revoke_all(p_user_id int) returns integer` (ใช้ตอนรีเซ็ตรหัส / ออกจากระบบทุกอุปกรณ์)
- `svc_step_up_grant(p_user_id int, p_purpose text) returns timestamptz` เรียกหลัง OTP สำเร็จ ยกเลิกใบเก่าที่ยังไม่ได้ใช้ของ purpose เดียวกัน
- `svc_step_up_consume(p_user_id int, p_purpose text) returns boolean` (service only) ใช้ grant ใบล่าสุดที่ยังไม่ใช้และยังไม่หมดอายุ คืน true; ไม่มี => false (auth-flow ใช้กับ change_email; SQL ฝั่งบัญชีธนาคารใช้ `app.require_step_up`)
- CHECK ที่ขยาย: `private.auth_challenges.purpose` รองรับ `step_up_bank_account`, `step_up_email_change`, `change_email`; `private.auth_sessions_2fa.method` รองรับ `trusted_device` (ทำซ้ำได้ด้วย drop/add constraint)
- `svc_rate_limit_hit(...)`, `svc_rate_limit_cleanup() returns integer`, `svc_revoke_user_sessions(uuid)`, `svc_challenge_create/get/update`, `svc_2fa_session_bind/exists`, `svc_resolve_login_identifier(text)` (exact match เท่านั้น), `svc_write_audit(...)`: ตามชื่อใน V2

**ตารางใหม่ (schema `private`, ไม่มีสิทธิ์ให้ client role)**
- `private.trusted_devices(id uuid, user_id, device_hash unique, label, created_at, last_used_at, expires_at, revoked_at)`
- `private.step_up_grants(id uuid, user_id, purpose, granted_at, expires_at, used_at)`
- `private.auth_sessions_2fa`, `private.auth_challenges`, `private.rate_limits` (จาก V2)

**Identity อื่น ๆ**
- `public.get_my_profile() returns jsonb` (authenticated) ตัด `wallet_balance`, มี `has_bank_account`, `legacy_needs_email`, `level` อาจเป็น `staff`
- `app.can_view_order(int)`: ผู้ซื้อ, ผู้ขาย (`orders.seller_username = app.current_username()`) หรือ admin
- Trigger `audit_user_bank_accounts` บันทึก `bank_account.changed` (bank_code + เลขท้าย 4 หลักเท่านั้น ห้ามเก็บเลขเต็ม)
- `audit_log` เปิด RLS: admin เท่านั้นอ่านได้

**ที่ยังไม่ทำใน WP-1 (ตามแผน)**
- cron `plk_rate_limit_cleanup` / `plk_cleanup_auth` อยู่ใน WP-4 (`…000600`) ไฟล์นี้มีแค่ฟังก์ชัน
- ไม่มี RLS และไม่มีการเพิกถอนสิทธิ์ฟังก์ชันเดิมที่รับ `p_user_id` (ทำใน cutover WP-5)
- ไม่ได้พอร์ต `public.payments`, wallet, slip, secrets (Vault), `create_ticket_v2`, `system_settings` คอลัมน์ V2 (ตาม B.2/B.3)
- `private.trusted_devices` / `step_up_grants` ที่หมดอายุยังไม่ถูกลบอัตโนมัติ (จะเพิ่มใน WP-4 cron)

**ผลทดสอบ WP-1**
- `node run.mjs --second-pass --smoke`: exit 0, smoke_00/10/11 รวม 34 PASSED, migration ทั้งหมดรันซ้ำได้
- การทดสอบพฤติกรรมเพิ่มเติม (สคริปต์ชั่วคราว ไม่ได้เก็บในรีโป): สิทธิ์ anon/authenticated ของ helper, svc, `password_hash`, trusted device (hash only, 30 วัน, revoke), step-up (ใช้ครั้งเดียว, 10 นาที), ledger ธนาคารไม่มีเลขเต็ม ผ่านทั้งหมด (สิ่งที่ยังไม่บังคับก่อน cutover คือ RLS ของ `users`)

## 8. ดัชนี RPC ของ migration ชุด V3 (`20261018*`)

สรุปจากหัวไฟล์และนิยามใน `supabase/migrations/20261018*.sql` เรียงตามลำดับการรัน
รายละเอียดสัญญา (request/response/error) อยู่ในไฟล์ migration และ `docs/PORT-V3-PLAN.md`
ตัวที่ระบุ "(แทนที่)" คือนิยามเดิมถูกเขียนทับ (คัดนิยามล่าสุดแล้ว) ตัวที่ขึ้นต้น `svc_` เรียกได้เฉพาะ service_role

| Migration | วัตถุประสงค์ | RPC ที่เกี่ยวข้อง |
|---|---|---|
| `20261018000050_client_rpc_registry` | ทะเบียน RPC ที่ client เรียกได้ (ใช้ตอน cutover) | helper `app.register_client_rpc` (ไม่มี RPC ฝั่งแอป) |
| `20261018000100_v3_orders_columns` | คอลัมน์การตั้งค่าและออเดอร์สำหรับรับที่โรงเรียน, วันปิด, รหัสรับ, เหตุการณ์รอบรับ | ไม่มี RPC (ตาราง `closed_dates`, `pickup_codes`, `pickup_events` และ trigger กันคอลัมน์ป้องกัน) |
| `20261018000200_pickup_core` | จัดรอบรับ, รหัส 4 หลัก, ตรวจวันทำการ, ดูรอบ/ทำเครื่องหมายถึงแล้ว, วันปิด, ค่าตั้งค่าสาธารณะ | `preview_pickup_date`, `mark_order_arrived`, `get_order_pickup`, `admin_set_pickup_date`, `admin_list_unscheduled_pickups`, `list_closed_dates`, `admin_set_closed_date`, `admin_remove_closed_date`, `get_public_settings`, `confirm_payment` (แทนที่) |
| `20261018000300_pickup_staff_ops` | งานหน้างานที่โรงเรียน: ส่งมอบด้วยรหัส, ผู้ซื้อยืนยันรับเอง, ของไม่ถูกรับ, เลื่อนรอบ, ปิดวันอัตโนมัติ | `staff_list_pickup_orders`, `staff_pack_list`, `staff_handover_order`, `staff_mark_unclaimed`, `staff_postpone_order`, `buyer_confirm_received`, `auto_complete_orders`, `svc_close_pickup_day` |
| `20261018000400_legal_consent` | เอกสารกฎหมาย (เพิ่มได้อย่างเดียว), การยอมรับ, MOU ผู้ขาย, บังคับยอมรับก่อนใช้งาน | `get_current_legal_documents`, `get_legal_document`, `accept_legal_documents`, `get_my_consents`, `admin_list_legal_versions`, `admin_publish_legal_document`, `get_my_profile`, `submit_shop_application` (แทนที่), `svc_get_current_legal_versions`, `svc_record_consents` |
| `20261018000500_push_outbox` | ลงทะเบียนโทเคน push, คิวแจ้งเตือน, ส่งผ่าน service | `register_push_token`, `unregister_push_token`, `svc_outbox_claim`, `svc_outbox_report`, `svc_outbox_cleanup` |
| `20261018000600_inbox` | กล่องข้อความในแอป, นับยังไม่อ่าน, ประกาศจากแอดมิน | `list_my_inbox`, `get_inbox_unread_count`, `mark_inbox_read`, `mark_all_inbox_read`, `admin_send_announcement`, `admin_list_announcements`, `admin_delete_announcement`, `admin_search_users_for_announcement` |
| `20261018000650_order_notify_triggers` | trigger ส่งแจ้งเตือนเมื่อสถานะออเดอร์/การจ่าย/เหตุการณ์รับเปลี่ยน, เตือนรับของ, ตั้งค่าระบบฝั่งแอดมิน | `svc_enqueue_pickup_reminders`, `admin_update_system_settings` (แทนที่) |
| `20261018000700_coupons_checkout` | คูปองร้าน/โรงเรียน, สูตรยอดและ payout, จอง/คืนโควตา, สร้าง/ยกเลิกออเดอร์ใหม่, รายงานกระทบยอดและ subsidy | `create_order` (แทนที่), `cancel_order` (แทนที่), `preview_coupon`, `list_my_coupons`, `seller_create_coupon`, `seller_list_coupons`, `seller_set_coupon_active`, `seller_list_payout_adjustments`, `admin_create_coupon`, `admin_set_coupon_enabled`, `admin_void_coupon`, `admin_list_coupons`, `admin_list_payout_adjustments`, `admin_reconciliation`, `admin_subsidy_report`, `get_public_settings` (แทนที่) |
| `20261018000900_account_deletion` | ขอลบบัญชี → แอดมินอนุมัติ → ปกปิดข้อมูลส่วนตัว | `request_account_deletion`, `cancel_account_deletion_request`, `get_my_deletion_request`, `admin_list_deletion_requests`, `admin_process_deletion`, `svc_mark_deletion_cleanup_done` |
| `20261018001000_qc` | QC รับ/ตีกลับสินค้า (ตัดสต็อกผ่าน ledger, กันซ้ำด้วย uuid) | `list_qc_criteria`, `admin_upsert_qc_criteria`, `staff_search_products`, `staff_record_qc`, `staff_list_qc_records`, `admin_list_qc_records`, `admin_ack_qc_shortfall`, `admin_qc_shop_stats` |
| `20261018001100_reviews` | รีวิวสินค้าและคะแนนร้าน, ร้านตอบกลับ, แอดมินซ่อน/จัดการรีวิว | `list_my_reviewable_items`, `upsert_product_review`, `delete_my_review`, `get_product_reviews`, `get_shop_rating_summary`, `get_shop_ratings`, `seller_reply_review`, `seller_list_reviews`, `admin_list_reviews`, `admin_moderate_review` |
| `20261018001200_ai_chat` | ผู้ช่วย AI: ตั้งค่า, คีย์ OpenRouter ใน Vault, โควตาต่อวัน, ประวัติแชท | `get_ai_settings`, `admin_update_ai_settings`, `admin_set_ai_api_key`, `admin_clear_ai_api_key`, `list_my_ai_sessions`, `get_ai_session_messages`, `delete_my_ai_session`, `svc_ai_get_runtime_config`, `svc_ai_usage_reserve`, `svc_ai_usage_add_tokens`, `svc_ai_session_history`, `svc_ai_append_exchange`, `svc_ai_product_context` |
| `20261018001300_kri_tracking` | KRI dashboard (แอดมิน, อ่านอย่างเดียว), แคชข้อมูลติดตามพัสดุ | `admin_kri_dashboard`, `get_order_tracking_target`, `svc_tracking_cache_get`, `svc_tracking_cache_put` |
| `20261018001400_cron_v3` | pg_cron ของ V3 (ปิดวัน, เตือนรับของ, push, เก็บกวาด) เรียก Edge `push-dispatch` ผ่าน pg_net | `svc_invoke_push_dispatch` (ต้องมี Vault `plk.project_url` และ `plk.cron.secret`, ไม่มีก็ข้าม) |

**หมายเหตุการลงทะเบียน:** RPC ที่ client เรียกได้ทุกตัวลงทะเบียนท้ายไฟล์ด้วย `app.register_client_rpc` และ cutover (`20261017000900`) อ่านทะเบียนนี้เพื่อ grant ให้ `authenticated` (และ `anon` เฉพาะ `anon_ok`) จึงต้องรัน cutover หลัง migration ชุดนี้ทั้งหมด (ดู `AUTH-DEPLOY-STEPS.md` ขั้นที่ 8)
