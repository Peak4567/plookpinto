# คู่มือฝั่งหลังบ้าน PlookPinto V2 + V3 (สำหรับ Peak4567)

เอกสารนี้เขียนถึงเจ้าของโปรเจกต์ Supabase และบัญชี Expo / Google Play (**Peak4567**)
ผู้ที่จะ deploy และดูแลฐานข้อมูลต่อจากนี้ ทุกคำสั่งในเอกสารต้องทำโดยเจ้าของบัญชีเท่านั้น

| รายการ | ค่า |
|---|---|
| Supabase project ref (production) | `ppuuyzsyroexgoluabon` |
| Supabase URL | `https://ppuuyzsyroexgoluabon.supabase.co` |
| Android package | `com.peak.plookpinto` |
| Branch ที่อ้างอิง | `feature/secure-platform-v2` (V2) · `feature/school-ops-v3` (V3 ต่อจาก V2) |
| วันที่เขียนเอกสาร | 2026-10-10 (V2) · อัปเดตสำหรับ V3 เมื่อ 2026-10-13 |

> **สถานะสำคัญ:** โค้ด V2 และ V3 ทั้งหมด (migration, Edge Functions, แอป) ถูกเขียนและทดสอบเฉพาะในเครื่อง
> ด้วย PGlite harness (ดู `supabase/tests/README.md`) **ยังไม่เคยรันกับ Supabase จริง** ทุกจุดที่ยังไม่ได้ยืนยัน
> รวบรวมไว้ในข้อ 13 (VERIFY / risk list) ให้ตรวจก่อนปล่อยใช้จริง

> **V3 (ระบบปฏิบัติการโรงเรียน / รับสินค้าที่ประตู 7):** ส่วนที่เพิ่มใน V3 อยู่ที่ขั้น 2.13 (migration), ขั้น 3.4b (Edge Functions และ secret ใหม่),
> ข้อ 3.10 (ตั้งค่าครั้งแรกของแอดมิน), ข้อ 4–5 (หน้าจอและ cron ที่เพิ่ม), ข้อ 11.10–11.16 (data dictionary), ข้อ 12.1 (RLS), และข้อ 13.9 (VERIFY ของ V3)
> แบบสเปกฉบับเต็มอยู่ที่ `supabase/DESIGN-V3.md`

อ่านประกอบ: `supabase/DESIGN-V2.md` (สเปกและสัญญา API ฉบับเต็มของ V2) · `supabase/DESIGN-V3.md` (สเปกของ V3) · `RELEASE-ANDROID.md` (สร้าง AAB และขึ้น Play Store) · `README.md` (ภาพรวมโมโนรีโป)

---

## 0. กฎเหล็ก (อ่านก่อนทำทุกขั้น)

1. **สำรองข้อมูลก่อนรันทุก migration บน production ทุกครั้ง** (ดูข้อ 7)
2. **รันไฟล์ SQL ทีละไฟล์ใน SQL Editor** ตามลำดับในข้อ 3 อ่าน error ให้จบก่อนไปไฟล์ถัดไป ทุกไฟล์เป็น `begin; … commit;` และรันซ้ำได้ (idempotent)
3. **ห้ามรัน `supabase/migrations/20261010000900_cutover_rls.sql` จนกว่า** แอป V2 จะขึ้น Play Store แล้ว และ `min_supported_version` ถูกตั้งแล้ว (ดูข้อ 3 ขั้นที่ 7) ไฟล์นี้เปลี่ยนพฤติกรรมแอปเก่าอย่างถาวร
4. **ห้ามรัน `supabase/manual/*.sql` อัตโนมัติ** ไฟล์เหล่านี้ทำลายข้อมูล (DROP) หรือเขียนตรงเข้า schema `auth` ต้องรันด้วยมือและตรวจทีละคำสั่ง
5. **Secret ห้ามอยู่ใน repo, ห้ามอยู่ในแชท, ห้ามอยู่ในไฟล์ `.sql`/`.env` ที่ commit** เก็บในตัวจัดการรหัสผ่านของเจ้าของ
6. **ตรวจว่าอยู่ project ไหนก่อนรันทุกครั้ง** โดยเฉพาะตอนใช้ Supabase CLI (`supabase projects list`, ดู `supabase link`)

---

## 1. ภาพรวมและเขตความไว้วางใจ

```
 ┌──────────── อุปกรณ์ (ไม่น่าเชื่อถือ) ────────────┐
 │ Expo app (RN 0.85, expo-router)                    │
 │  • supabase-js ใช้ publishable (anon) key          │
 │  • session เข้ารหัส (AES blob ใน AsyncStorage,     │
 │    คีย์ AES อยู่ใน SecureStore)                    │
 └────┬───────────────┬──────────────────┬────────────┘
      │ PostgREST     │ Edge Functions   │ Storage API
      │ (JWT)         │ (JWT / secret)   │ (JWT)
 ┌────▼──────┐  ┌─────▼──────────────┐  ┌▼──────────────────────┐
 │ ตาราง+RLS │  │ Edge Functions (Deno)│ │ Buckets + RLS          │
 │ RPC        │  │ ใช้ service role  │  │ product-images (public)│
 │ SECURITY   │  │ อ่าน secret        │  │ public-media (public)  │
 │ DEFINER    │  │ เรียก API ภายนอก  │  │ private-docs (PRIVATE) │
 └────┬──────┘  └─────┬──────────────┘  │ uploads (legacy public)│
      │               │                 └────────────────────────┘
 ┌────▼───────────────▼───────────────────────────────────────────┐
 │ Postgres: public (ข้อมูลแอป) · app (ฟังก์ชันช่วย RLS)            │
 │ private (2FA session, challenge, rate limit, token cache —        │
 │          ไม่เปิดผ่าน PostgREST) · vault (Supabase Vault)         │
 │ pg_cron (งานตามเวลา) · pg_net (cron เรียก Edge Function)         │
 └────────────────────────────────────────────────────────────────┘
```

### 1.1 กฎความไว้วางใจ

1. **ไคลเอนต์ไม่น่าเชื่อถือ** ไม่ส่ง `user_id`, ราคา, ยอดรวม, สถานะ, ค่าสต็อก หรือผลการตรวจสลิปที่เซิร์ฟเวอร์จะเชื่อ ตัวตนมาจาก JWT เท่านั้น (`auth.uid()` + claim `session_id`)
2. **การยืนยันตัวตนสองชั้น (2FA ด้วยอีเมล OTP)** session จะ "ผ่านการยืนยัน" ได้ก็ต่อเมื่อมีแถวใน `private.auth_sessions_2fa` ที่ตรงกับ `session_id` ของ JWT และ session ยังอยู่ใน `auth.sessions` ถ้าไม่ผ่าน ฟังก์ชัน `app.current_user_id()` จะคืนค่า `NULL` และ session นั้นถูกปฏิบัติเหมือน `anon` ทุกประการ
3. **RLS เปิดทุกตารางใน `public`** (หลัง cutover) ใช้ column-level `GRANT` จำกัดคอลัมน์ที่ `anon`/`authenticated` อ่าน/เขียนได้
4. **ธุรกรรมทั้งหมดผ่าน RPC** (`public.*`, `SECURITY DEFINER`, `set search_path = ''`) ไม่มีสิทธิ์ตรงในตาราง
5. **ฟังก์ชันสำหรับ service เท่านั้น** ชื่อขึ้นต้นด้วย `svc_*` เรียกได้เฉพาะ `service_role` (Edge Functions และ pg_cron) ห้ามให้ `anon`/`authenticated` เรียก
6. **Edge Functions** เป็นทางเดียวที่คุยกับ API ภายนอกและอ่าน secret รูปแบบ: ตรวจสิทธิ์ด้วย client ของผู้ใช้ (JWT, RLS ทำงาน) → เขียนข้อมูลด้วย service client
7. **Storage**: เอกสารส่วนตัว (บัตรประชาชน, สลิป, หลักฐานคืนเงิน) อยู่ใน `private-docs` เท่านั้น เปิดด้วย signed URL อายุ 300 วินาที path มาตรฐาน `<auth.uid()>/<หมวด>/<uuid>.<ext>`

### 1.2 Secret อยู่ที่ไหน

| Secret | ที่เก็บ | ชื่อ | ใครตั้งค่า |
|---|---|---|---|
| Anthropic API key | Edge Function secret (env) | `ANTHROPIC_API_KEY` | Peak4567 ผ่าน CLI/Dashboard |
| Cron → Edge shared secret | Edge secret **และ** Vault (ค่าเดียวกัน) | `CRON_SECRET` / Vault `plk.cron.secret` | Peak4567 |
| Secret สำหรับรัน `admin-migrate` ครั้งแรก | Edge secret | `MIGRATION_SECRET` | Peak4567 (ลบทิ้งหลัง migrate เสร็จ) |
| Firebase service account (JSON ทั้งไฟล์) สำหรับส่ง FCM (V3) | Edge secret | `FCM_SERVICE_ACCOUNT` | Peak4567 (ขั้น 3.4b; ไม่มีค่า = ไม่ส่ง push แต่ไม่ error) |
| URL โปรเจกต์ที่ pg_cron ใช้เรียก Edge | Vault | `plk.project_url` | Peak4567 |
| API key ผู้ให้บริการตรวจสลิป | Vault | `plk.slip.slipok.api_key`, `plk.slip.easyslip.api_key` | แอดมินในแอป (หน้า `admin/payment-settings`) |
| API key ขนส่ง (ไปรษณีย์ไทย ฯลฯ) | Vault | `plk.carrier.<code>.api_key` | แอดมินในแอป (หน้า `admin/shipping`) |
| Token ขนส่งที่แคชไว้ | ตาราง `private.carrier_tokens` | — | Edge Function อัตโนมัติ |
| PromptPay receiver (รหัสผู้รับ, ชื่อ, เลขบัญชี 4 หลัก) | `public.payment_settings` | — | แอดมินผ่าน `admin-payment-config` (มี audit) ไม่ใช่ความลับ แต่ต้องควบคุมฝั่งเซิร์ฟเวอร์ |
| Supabase URL / publishable key / service key | Env ที่ Supabase inject ให้ Edge อัตโนมัติ | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Supabase (VERIFY ชื่อ env ของระบบ API key ใหม่) |

> ความลับที่ "แอปเป็นผู้ตั้งค่า" จะถูกเก็บใน Vault เท่านั้น แอปและ API **ไม่คืนค่าเต็ม** กลับไป มีแค่ `is_set` และ `last4`

---

## 2. ลำดับการ deploy (ภาพรวม)

| ขั้น | ทำอะไร | ย้อนกลับได้? | ความเสี่ยงต่อแอปเก่า |
|---|---|---|---|
| 0 | สร้าง **staging project** และทดสอบทั้งลำดับ | ทิ้งได้ | ไม่มี |
| 1 | รัน **hotfix** `20261010000100_emergency_hotfix.sql` (และ `20261005000000_app_version_policy.sql` ถ้ายังไม่เคยรัน) | ไม่แนะนำ (ย้อนกลับ = เปิดช่องโหว่เดิม) | ตั้งใจ: ลืมรหัสผ่านและเติมเงินปลอมในแอปเก่าจะใช้ไม่ได้ |
| 2 | **expand**: `0200`, `0300`, `0400`, `0500`, `0600`, `0700`, `0800`, `1000`, `1100`, `1200` ตามลำดับ · V3 ขั้น 2.13 (ไฟล์ `20261013…`, M1 รันเดี่ยวก่อนเสมอ) | ไม่มี rollback อัตโนมัติ ดูหมายเหตุในขั้น 2 | ปลอดภัย (เพิ่มของใหม่ เปลี่ยนเฉพาะ CHECK ที่ขยาย) |
| 3 | deploy Edge Functions 9 ตัว + V3 อีก 2 ตัว (ขั้น 3.4b) + ตั้ง secret (รวม `FCM_SERVICE_ACCOUNT`) + ตั้ง Vault | ลบ function/secret ได้ | ไม่มี |
| 4 | ตั้งค่า Auth ใน Dashboard (OTP, JWT, SMTP, rate limit) | ย้อนได้ | ไม่มี (แต่ต้องทำก่อน V2 login ได้) |
| 5 | `admin-migrate`: `users` → `documents` → `backfill_check` | ไม่มี (ทำซ้ำได้) | ไม่มี |
| 6 | ปล่อยแอป **V2 เข้า Play Store** (ดู `RELEASE-ANDROID.md`) | Halt rollout ได้ | ไม่มี |
| 7 | ตั้ง `min_supported_version` แล้วรัน **cutover** `20261010000900_cutover_rls.sql` | **ไม่แนะนำ** (fix-forward) | **ตั้งใจ**: แอปเก่าใช้งานข้อมูลไม่ได้ |
| 8 | **contract** (manual) `supabase/manual/20270101000000_contract_phase.sql` อย่างน้อย 1 รีลีสหลังขั้น 7 | ไม่ได้ (DROP) | ไม่มี ถ้าไม่มีแอปเก่าค้าง |

ทุกขั้นมี "ตรวจสอบ" (SQL/คำสั่ง) ให้รันก่อนไปขั้นถัดไป ถ้าผลไม่ตรงที่คาดไว้ **หยุดและไม่ไปต่อ**

---

## 3. ขั้นตอนโดยละเอียด

### ขั้น 0 — Staging project (ทำก่อนเสมอ)

1. ใน Supabase Dashboard สร้าง project ใหม่ เช่น `plookpinto-staging` (region เดียวกับ production)
2. **อย่าใส่ข้อมูลผู้ใช้จริงลง staging** ใช้ schema อย่างเดียวจาก production แล้วเติมข้อมูลจำลอง:
   ```bash
   pg_dump --schema-only --schema=public --no-owner -f staging_schema.sql "<connection string ของ production>"
   ```
   ไฟล์ `staging_schema.sql` เก็บนอก repo แล้วลบหลังใช้เสร็จ (Connection string หาได้จาก Dashboard → Connect)
3. รันขั้น 1–8 ทั้งหมดบน staging ตามคู่มือนี้ บันทึกผลทุกข้อ
4. ทดสอบ flow หลัก (ข้อ 14) บน staging ด้วย build ที่ชี้ไป staging เท่านั้น

> ถ้า staging ผ่านทุกขั้น ค่อยทำ production

---

### ขั้น 1 — Hotfix (รันทันที)

ไฟล์เหล่านี้ไม่กระทบแอปเก่า แต่ปิดช่องโหว่ที่ทราบแล้ว (`password_hash` หลุดผ่าน PostgREST, RPC `forgot_password_reset` และ `adjust_wallet_balance` เรียกได้จาก anon)

**1.1 ตรวจว่า migration เวอร์ชันแอป (`20261005000000_app_version_policy.sql`) รันแล้วหรือยัง**

```sql
select id, latest_version, min_supported_version, android_store_url, update_message
from public.system_settings where id = 1;
```
- ถ้าเห็นคอลัมน์ทั้ง 4 ตัว → รันแล้ว ข้ามไป 1.2
- ถ้า error "column does not exist" → เปิดไฟล์ `supabase/migrations/20261005000000_app_version_policy.sql` คัดลอกตั้งแต่ `begin;` ถึง `commit;` ไปรันใน SQL Editor (รันซ้ำได้ ค่า version ยังเป็น NULL ซึ่งหมายความว่า "ไม่บังคับอัปเดต")

**1.2 รัน `supabase/migrations/20261010000100_emergency_hotfix.sql`** (คัดลอกตั้งแต่ `begin;` ถึง `commit;`)

**ตรวจสอบ** (ผลที่คาดไว้อยู่ในวงเล็บ):
```sql
-- password_hash ต้องไม่ถูกอ่านได้จาก anon/authenticated (false, false)
select has_column_privilege('anon', 'public.users', 'password_hash', 'SELECT') as anon_can_read_hash,
       has_column_privilege('authenticated', 'public.users', 'password_hash', 'SELECT') as auth_can_read_hash;

-- ฟังก์ชันเสี่ยงต้องไม่ถูก EXECUTE โดย anon/authenticated (ทุกแถว false)
select p.oid::regprocedure as fn,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('forgot_password_reset', 'adjust_wallet_balance');
```
ทดสอบจากภายนอก (ใช้ publishable key จาก Dashboard → API):
```bash
curl -s "https://ppuuyzsyroexgoluabon.supabase.co/rest/v1/users?select=password_hash" \
  -H "apikey: <PUBLISHABLE_KEY>" -H "Authorization: Bearer <PUBLISHABLE_KEY>"
# คาดหวัง: error code 42501 (permission denied)
```

**Rollback:** ไม่แนะนำ การย้อนกลับ (grant select ที่รวม `password_hash` คืน) คือการเปิดช่องโหว่เดิมอีกครั้ง ถ้าแอปเก่ามีปัญหาให้แก้ไปข้างหน้าแทน

---

### ขั้น 2 — Expand (เพิ่มโครงสร้างใหม่ ปลอดภัยกับแอปเก่า)

รันตามลำดับนี้ทีละไฟล์ (แต่ละไฟล์คัดลอกตั้งแต่ `begin;` ถึง `commit;` หรือทั้งไฟล์ถ้าไม่มี comment นอกบล็อก):

| ลำดับ | ไฟล์ (`supabase/migrations/`) | เนื้อหาหลัก |
|---|---|---|
| 2.1 | `20261010000200_foundation.sql` | extensions, schema `app`/`private`, คอลัมน์ `users`, 2FA/challenge/rate-limit, helper `app.*`, audit, Vault wrapper, โปรไฟล์และการตั้งค่า |
| 2.2 | `20261010000300_storage.sql` | bucket 3 ตัว (`product-images`, `public-media`, `private-docs`) และ policy ของ `storage.objects` |
| 2.3 | `20261010000400_catalog_stock.sql` | `products` (คอลัมน์ใหม่ + trigger + `stock_movements` + backfill), `shop_documents`, view `v_products_with_shop`, RPC ร้านค้าและสต็อก |
| 2.4 | `20261010000500_orders_wallet_refunds.sql` | `orders` (state machine), `wallet_apply`, `refund_requests`, RPC คำสั่งซื้อ/คืนเงิน/ยอดขาย |
| 2.5 | `20261010000600_payments.sql` | `payment_settings`, `payments`, `payment_slips`, `svc_confirm_payment`, RPC แอดมินรายการชำระเงิน |
| 2.6 | `20261010000700_shipping.sql` | `carriers` (seed 5 เจ้า), `shipments`, `shipment_events`, `private.carrier_tokens`, `upsert_shipment` |
| 2.7 | `20261010000800_ai_chat.sql` | `ai_settings` (default `claude-haiku-5-5`), แชท AI, `svc_ai_*` |
| 2.8 | `20261010001000_cron_jobs.sql` | ตั้ง pg_cron 4 งาน (ดูข้อ 5) |
| 2.9 | `20261010001100_security_hardening.sql` | `svc_resolve_login_identifier` (exact match, service only), revoke EXECUTE ของ `app.wallet_apply`/`app.apply_refund`/`app.write_audit`, storage `private-docs` SELECT ต้องเป็น 2FA session, `admin_resolve_payment` ห้ามแก้ payment ที่ `paid`, `svc_confirm_payment` ส่ง `manual_review` ถ้าออเดอร์ถูกปิดไปก่อน, `svc_expire_stale_orders` reset payment ค้าง `verifying` > 5 นาที, audit trigger ของ `payment_settings`/`carriers`/`ai_settings` |
| 2.10 | `20261010001200_shop_social.sql` | RPC ของเจ้าของร้าน `seller_list_followers()` และ `seller_remove_follower(p_user_id)` (ข้ามอย่างปลอดภัยถ้าไม่มีตาราง `shop_followers` เดิม) |
| 2.11 | `20261010001300_slip_failure_handling.sql` | `svc_payment_confirm_failed` (สลิป/payment ที่ยืนยันไม่สำเร็จ → `manual_review`) |
| 2.12 | `20261010001400_ratelimit_cleanup.sql` | `svc_rate_limit_cleanup()` และ pg_cron `plk_rate_limit_cleanup` ทุกชั่วโมง |

> **ห้ามรัน `20261010000900_cutover_rls.sql` ในขั้นนี้**

> **ลำดับไฟล์:** การรันเรียงตามชื่อไฟล์ ดังนั้น `0900` (cutover) จะอยู่ระหว่าง `0800` กับ `1000` ตามชื่อ แต่ **`0900` ต้องไม่รันในขั้น 2** มันถูกรันด้วยมือในขั้น 7 เท่านั้น ส่วน `1100` และ `1200` เป็นส่วนของขั้น expand และรันหลัง `1000` ได้ตามชื่อไฟล์ ปลอดภัยกับแอปเก่า

**หมายเหตุสำคัญ**
- ไฟล์ `0500` อ้างถึงตาราง `payments`/`shipments` (ที่สร้างใน `0600`/`0700`) ด้วย `to_regclass` แบบป้องกันไว้ก่อน ดังนั้นถ้ารันไม่ครบ ฟังก์ชันบางตัวจะยังไม่ทำงานเต็มรูปแบบ ต้องรันครบ 2.1–2.8
- ไฟล์ `0200` เปิด extension `pg_cron`, `pg_net`, `supabase_vault`, `pg_trgm` ถ้า SQL ฟ้องว่าเปิดไม่ได้ ให้เปิดจาก Dashboard → Database → Extensions แล้วรันซ้ำ (VERIFY ว่าแพ็กเกจของโปรเจกต์รองรับ)
- ไฟล์ `0800` เป็น idempotent และมี `check` ของ `model_id` ใน allow-list (`claude-haiku-5-5`, `claude-sonnet-5-5`)

**ตรวจสอบหลัง expand ครบ 2.1–2.10**

```sql
-- 1) extension (คาดหวัง 5 แถว)
select extname from pg_extension
where extname in ('pgcrypto', 'pg_trgm', 'pg_cron', 'pg_net', 'supabase_vault')
order by 1;

-- 2) สต็อกต้องสอดคล้องกับสมุดบันทึก (คาดหวัง 0 แถว)
select p.id, p.stock, coalesce(sum(m.change_qty), 0) as ledger_sum
from public.products p
left join public.stock_movements m on m.product_id = p.id
group by p.id, p.stock
having coalesce(p.stock, 0) <> coalesce(sum(m.change_qty), 0);

-- 3) ค่าเริ่มต้นปลอดภัย (ai_chat ปิด, ชำระด้วย PromptPay ปิด, ไม่มี slip provider)
select ai_chat_enabled, image_limit_enabled, image_max_kb from public.system_settings where id = 1;
select model_id, daily_message_limit from public.ai_settings where id = 1;
select promptpay_enabled, slip_provider from public.payment_settings where id = 1;
-- คาดหวัง: false,true,1024 / claude-haiku-5-5,30 / false,none

-- 4) bucket (private-docs ต้อง public = false)
select id, public, file_size_limit from storage.buckets
where id in ('product-images', 'public-media', 'private-docs', 'uploads') order by id;

-- 5) cron jobs (คาดหวัง 4 แถว active = true)
select jobname, schedule, active from cron.job where jobname like 'plk_%' order by jobname;

-- 6) ชื่อ Vault (ยังว่างได้ในขั้นนี้ จะต้องมีครบ 2 แถวก่อนจบขั้น 3)
select name from vault.decrypted_secrets where name in ('plk.cron.secret', 'plk.project_url');

-- 7) โหมดสาธารณะที่แอปใช้ (ต้องคืน JSON ไม่ error)
select public.get_public_settings();

-- 8) ฟังก์ชัน svc_* ต้องไม่ถูก anon/authenticated เรียกได้ (คาดหวัง 0 แถว)
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'svc\_%'
  and (has_function_privilege('anon', p.oid, 'EXECUTE')
    or has_function_privilege('authenticated', p.oid, 'EXECUTE'));

-- 9) ฟังก์ชันที่เพิ่มใน 1100/1200 มีครบ (คาดหวัง 3 แถว)
select proname from pg_proc
where proname in ('svc_resolve_login_identifier', 'seller_list_followers', 'seller_remove_follower')
order by proname;

-- 10) ฟังก์ชัน SECURITY DEFINER ใน schema app ต้องไม่ถูก EXECUTE โดย public/anon/authenticated (ทุกแถว false)
select p.oid::regprocedure as fn,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'app' and p.proname in ('wallet_apply', 'apply_refund', 'write_audit');
```

**ทดสอบว่าแอปเก่ายังทำงานได้** (สำคัญ เพราะขั้นนี้ควรไม่กระทบ): เปิดแอปเวอร์ชันปัจจุบันบนเครื่องทดสอบ ตรวจ หน้าแรก สินค้า ตะกร้า และการเข้าสู่ระบบแบบเดิม ถ้ามีอะไรพัง ให้ดูข้อ 13 และ "ย้อนกลับ" ด้านล่าง

**Rollback ของขั้น 2 (ไม่มีปุ่มกดอัตโนมัติ)**
- หยุดงาน cron ก่อนเสมอ: `select cron.unschedule(jobname) from cron.job where jobname like 'plk_%';`
- ถ้าทริกเกอร์ตัวไหนบล็อกการทำงานของแอปเก่า ให้ `drop trigger <ชื่อ> on <ตาราง>;` เฉพาะตัวนั้นชั่วคราว แล้วแก้ไขไปข้างหน้า ทริกเกอร์ที่เกี่ยวข้องกับแอปเก่า: `products_before_write`, `products_stock_ledger` (ตาราง `products`), `orders_guard_transition` (ตาราง `orders`), `audit_*` และ `system_settings_apply_image_limit`
- **`on_auth_user_created` (บน `auth.users`) สำคัญมาก**: ถ้าทำให้สมัครสมาชิกไม่ได้ ให้ `drop trigger on_auth_user_created on auth.users;` ทันที (อยู่ใน schema `auth` ต้องสิทธิ์ผู้ดูแล, VERIFY)
- ตารางใหม่ที่ยังไม่มีแอปใช้ สามารถ `drop table` ได้โดยไม่กระทบ แต่ต้องมี backup ก่อนเสมอ

---

### ขั้น 2.13 — Migration V3 (ระบบปฏิบัติการโรงเรียน / รับสินค้าที่ประตู 7)

สเปกเต็มอยู่ที่ `supabase/DESIGN-V3.md` ข้อ F.1 ไฟล์ทั้งหมดอยู่ใน `supabase/migrations/` และรันหลังขั้น 2.12 ตามลำดับนี้

| ลำดับ | ไฟล์ | เนื้อหาหลัก |
|---|---|---|
| 2.13.1 | `20261013000100_staff_role_enum.sql` | เพิ่มค่า `staff` ใน enum `user_level` — **รันไฟล์นี้เพียงไฟล์เดียวก่อน (ดูด้านล่าง)** |
| 2.13.2 | `20261013000200_legal_consent.sql` | เอกสารกฎหมาย `legal_documents` (seed ฉบับร่าง + MOU ค่าทดสอบ), ความยินยอม `user_consents`, RPC ยอมรับเอกสาร |
| 2.13.3 | `20261013000300_account_deletion.sql` | คำขอลบบัญชี `account_deletion_requests`, ฟังก์ชัน anonymize |
| 2.13.4 | `20261013000400_settings_v3.sql` | คอลัมน์ใหม่ใน `system_settings` (เวลาตัดรอบ, จุดรับ, วันหยุด ฯลฯ), `closed_dates`, RPC ตั้งระดับผู้ใช้ (รองรับ staff) |
| 2.13.5 | `20261013000500_push_outbox.sql` | `push_tokens`, `notification_outbox` (คิวแจ้งเตือน) |
| 2.13.6 | `20261013000600_coupons.sql` | คูปอง `coupons`, การคืนเงินแบบคูปอง (`refund_method = 'coupon'`) |
| 2.13.7 | `20261013000700_pickup_core.sql` | คอลัมน์รับสินค้าใน `orders`, `pickup_events`, การจัดวันรับอัตโนมัติ |
| 2.13.8 | `20261013000710_checkout_v3.sql` | `create_order_v2` เวอร์ชันใหม่ (pickup, คูปอง, ตรวจความยินยอม) |
| 2.13.9 | `20261013000720_sales_v3.sql` | รายการและยอดขายของร้าน/แอดมิน รองรับสถานะใหม่ |
| 2.13.10 | `20261013000800_orders_integration.sql` | การคืนเงิน, ยกเลิก, พัสดุ ปรับให้รองรับการรับสินค้า |
| 2.13.11 | `20261013000900_pickup_staff_ops.sql` | RPC ของเจ้าหน้าที่ (`staff_*`) และฟังก์ชัน `svc_*` ที่ cron เรียกตอนปิดวันรับและตอนส่งแจ้งเตือนก่อนรับ |
| 2.13.12 | `20261013001000_qc.sql` | ตรวจรับสินค้า `qc_criteria`, `qc_records` |
| 2.13.13 | `20261013001100_finance_kri.sql` | กระทบยอดรายวัน `payment_reconciliations` และ KRI |
| 2.13.14 | `20261013001200_cron_jobs_v3.sql` | pg_cron 4 งานของ V3 (ดูข้อ 5) |

**ขั้นที่ 1 — M1 รันเดี่ยว (ห้ามรวมกับไฟล์อื่น)**
1. เปิด `20261013000100_staff_role_enum.sql` คัดลอกทั้งไฟล์ (มีคำสั่ง `alter type` บรรทัดเดียว ไม่มี `begin/commit`) วางใน SQL Editor แล้วกด Run
2. รอให้ Run สำเร็จ แล้วตรวจด้วย query นี้ (ต้องเห็น `staff` ในรายการ):
   ```sql
   select enum_range(null::public.user_level);
   ```
3. **commit ก่อนไปไฟล์ถัดไป** — ค่า enum ที่เพิ่งเพิ่มใน transaction เดียวกันจะยังใช้ไม่ได้ ไฟล์ 2.13.2 เป็นต้นไปใช้ค่า `staff` ในฟังก์ชัน จึงต้องรัน M1 ให้จบก่อนเสมอ
4. บันทึกวันที่และผู้รัน M1 ไว้ใน log การ deploy แล้วจึงไปขั้นที่ 2

**ขั้นที่ 2 — ไฟล์ 2.13.2 ถึง 2.13.14**
- คัดลอกทีละไฟล์ตั้งแต่ `begin;` ถึง `commit;` ตามลำดับตารางข้างบน (ทุกไฟล์ยกเว้น M1 มี `begin/commit` และรันซ้ำได้)
- ถ้า pg_cron / pg_net / vault ยังไม่เปิด ไฟล์ `20261013001200_cron_jobs_v3.sql` จะพิมพ์ WARNING แล้วข้ามงาน cron โดยไม่ทำให้ไฟล์ล้ม ให้เปิด extension จาก Dashboard แล้วรันไฟล์นี้ซ้ำ
- อย่ารัน `20261010000900_cutover_rls.sql` ระหว่างขั้นนี้ (ยังเป็นขั้น 7 เช่นเดิม) ตารางใหม่ของ V3 เปิด RLS ตั้งแต่ไฟล์สร้างตารางแล้ว จึงไม่ต้องรอขั้น 7

**ก่อนรันขั้น 2.13.2 — ผลต่อแอป V2 ที่ผู้ใช้ใช้อยู่ (สำคัญ)**
- ผู้ใช้เดิมทุกคนยังไม่มีแถวใน `user_consents` จึงถือว่ายังไม่ยอมรับ `terms`/`privacy` เวอร์ชันปัจจุบัน ผลคือ `create_order_v2` และ `submit_shop_application` จะตอบ `CONSENT_REQUIRED` จนกว่าผู้ใช้จะยอมรับในแอปที่มีหน้ายอมรับ (`ConsentGate`)
- `auth-flow` ที่ deploy ใหม่ (ขั้น 3.4b) ต้องได้รับ `accepted_terms_version` และ `accepted_privacy_version` ตอนสมัคร แอป V2 รุ่นเดิมจะสมัครสมาชิกไม่ได้
- ดังนั้นต้องมีแอป V3 พร้อมขึ้น Play Store (หรืออย่างน้อย Internal testing ที่ทีมใช้จริง) **ก่อนหรือพร้อมกับ** การรัน 2.13.2 และ deploy `auth-flow` ใหม่ (VERIFY ข้อ 13.9 #13)

**ตรวจสอบหลังขั้น 2.13 (คาดหวังตามที่ระบุ)**
```sql
-- 1) ตาราง V3 ใหม่ทุกตารางต้องเปิด RLS แล้ว (คาดหวัง 0 แถว)
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname in ('legal_documents','user_consents','account_deletion_requests','closed_dates',
                    'push_tokens','notification_outbox','coupons','pickup_events',
                    'qc_criteria','qc_records','payment_reconciliations')
  and not c.relrowsecurity;

-- 2) เอกสารเริ่มต้น 3 แถว: terms v1, privacy v1 (ฉบับร่าง), seller_mou v1 (ค่าทดสอบ)
select doc_type, version, title from public.legal_documents order by doc_type, version;

-- 3) งาน pg_cron ของ V3 (คาดหวัง 4 แถว active = true)
select jobname, schedule, active from cron.job
where jobname in ('plk_close_pickup_day','plk_pickup_reminders','plk_push_dispatch','plk_cleanup_v3')
order by jobname;

-- 4) ค่าเริ่มต้นของการรับสินค้า (คาดหวังตามค่าในข้อ 3.10 (b) และ (f))
select pickup_enabled, shipping_enabled, order_cutoff_time, pickup_start_time, pickup_deadline_time,
       weekends_closed, daily_order_cap, refund_window_hours, coupon_valid_days
from public.system_settings where id = 1;
```

**ทดสอบในเครื่อง (PGlite ไม่ใช่ Supabase จริง)** ทำได้ก่อนรันบน staging
```bash
cd supabase/tests/pglite
npm install
node run.mjs --second-pass --smoke
```
คาดหวัง: `All migration files are idempotent (second pass OK)` และตาราง `Smoke summary` ทุกไฟล์เป็น `OK` (ดูความหมายของคอลัมน์ `passed` ใน `supabase/tests/README.md`)

---

### ขั้น 3 — Edge Functions, secrets, และ Vault

**3.1 ติดตั้งและผูกโปรเจกต์ (ทำบนเครื่องของ Peak4567)**
```bash
npm i -g supabase            # หรือ npx supabase ...
supabase login
supabase link --project-ref ppuuyzsyroexgoluabon
```
ตรวจก่อนทุกครั้งว่า link ไปที่โปรเจกต์ที่ต้องการ (staging หรือ production)

**3.2 ตั้ง Edge secrets** (ทำใน shell ที่ไม่บันทึกประวัติ หรือใช้ไฟล์ env ชั่วคราวนอก repo แล้วลบ)
```bash
supabase secrets set ANTHROPIC_API_KEY=<ค่าจริง> CRON_SECRET=<สุ่ม 32+ ตัวอักษร> MIGRATION_SECRET=<สุ่ม 32+ ตัวอักษร>
```
- สร้างค่าสุ่มด้วย `openssl rand -hex 32` หรือเครื่องมือจัดการรหัสผ่าน
- `CRON_SECRET` **ต้องเท่ากับ** ค่าที่จะใส่ใน Vault ในข้อ 3.3
- `ANTHROPIC_API_KEY` ใช้ได้เฉพาะ `ai-chat` ไม่ต้องใส่ในแอป

**3.3 ตั้ง Vault** (ทำใน SQL Editor ด้วยค่าจริงที่ไม่ถูกบันทึกลงไฟล์ใน repo)
```sql
-- วิธีหลัก (ผ่านฟังก์ชัน wrapper ของโปรเจกต์)
select public.svc_secret_set('plk.cron.secret', '<ค่าเดียวกับ CRON_SECRET>');
select public.svc_secret_set('plk.project_url', 'https://ppuuyzsyroexgoluabon.supabase.co');
```
- ถ้าเรียก `svc_secret_set` จาก SQL Editor ไม่ได้ (สิทธิ์ `service_role` เท่านั้น — VERIFY) ให้ใช้ Vault โดยตรง:
  `select vault.create_secret('<ค่า>', 'plk.cron.secret', 'cron secret for pg_net');` (VERIFY ลายเซ็นฟังก์ชันของ Vault เวอร์ชันโปรเจกต์)
- หลังตั้งแล้ว SQL Editor history จะเก็บค่าไว้ ให้ลบประวัติคิวรีนั้นหรือล้างด้วยการเปลี่ยนค่าใหม่

**3.4 Deploy Edge Functions ทั้ง 9 ตัว** (`config.toml` กำหนด `verify_jwt` ของแต่ละตัวอยู่แล้ว)
```bash
supabase functions deploy auth-flow
supabase functions deploy admin-migrate
supabase functions deploy payment-qr
supabase functions deploy payment-slip-verify
supabase functions deploy admin-payment-config
supabase functions deploy shipment-track
supabase functions deploy shipment-poll
supabase functions deploy admin-shipping-config
supabase functions deploy ai-chat
```
ถ้า CLI ไม่อ่าน `verify_jwt` จาก `config.toml` ให้เพิ่ม `--no-verify-jwt` เฉพาะ `auth-flow`, `admin-migrate`, `shipment-poll` และตรวจว่า function อื่นต้องมี JWT (VERIFY)

**ตรวจสอบ**
```bash
# ควรได้ envelope JSON แบบ error ไม่ใช่ 404
curl -s -X POST "https://ppuuyzsyroexgoluabon.supabase.co/functions/v1/auth-flow" \
  -H "Content-Type: application/json" -H "apikey: <PUBLISHABLE_KEY>" \
  -d '{"action":"login_start","identifier":"nobody","password":"x"}'
# คาดหวัง: 401 {"ok":false,"error":{"code":"INVALID_CREDENTIALS",...}}

# ต้องถูกปฏิเสธเพราะไม่มี secret
curl -s -o /dev/null -w "%{http_code}\n" -X POST ".../functions/v1/shipment-poll" -d '{}'
# คาดหวัง: 401 หรือ 403

# ต้องถูกปฏิเสธเพราะไม่มี JWT (verify_jwt = true)
curl -s -o /dev/null -w "%{http_code}\n" -X POST ".../functions/v1/ai-chat" -d '{"message":"hi"}'
# คาดหวัง: 401
```

**Rollback:** `supabase functions delete <name>` หรือ deploy เวอร์ชันก่อนหน้าใหม่ (ไม่มีผลกับข้อมูล)

---

**3.4b Edge Functions ของ V3** (ทำหลังขั้น 2.13 เสร็จ)

| Function | verify_jwt | หน้าที่ |
|---|---|---|
| `auth-flow` (deploy ใหม่) | false | สมัครสมาชิกต้องส่ง `accepted_terms_version` และ `accepted_privacy_version` (ไม่ครบ ⇒ `CONSENT_REQUIRED`, ไม่ตรงเวอร์ชันปัจจุบัน ⇒ `CONSENT_OUTDATED`) |
| `push-dispatch` (ใหม่) | false (ตรวจ header `x-cron-secret` เอง) | ส่งแจ้งเตือน FCM จากคิว `notification_outbox` เรียกโดย pg_cron `plk_push_dispatch` ทุกนาที |
| `admin-account-cleanup` (ใหม่) | **true** (+ ต้องเป็นแอดมิน) | หลังแอดมินอนุมัติคำขอลบบัญชี: ลบไฟล์ `shop-docs/` และ `refunds/` ใน `private-docs` แล้วลบ `auth.users` (เรียกซ้ำได้) |

```bash
supabase functions deploy auth-flow
supabase functions deploy push-dispatch
supabase functions deploy admin-account-cleanup
```
- `config.toml` กำหนด `push-dispatch` = `verify_jwt false` และ `admin-account-cleanup` = `verify_jwt true` อยู่แล้ว ถ้า CLI ไม่อ่านค่านี้ ให้ใส่ `--no-verify-jwt` **เฉพาะ `push-dispatch`** เท่านั้น ห้ามใส่ให้ `admin-account-cleanup`

**ตรวจสอบ**
```bash
# push-dispatch ต้องปฏิเสธเมื่อไม่มี x-cron-secret (คาดหวัง 401 หรือ 403)
curl -s -o /dev/null -w "%{http_code}\n" -X POST ".../functions/v1/push-dispatch" -H "Content-Type: application/json" -d '{}'

# admin-account-cleanup ต้องปฏิเสธเมื่อไม่มี JWT (คาดหวัง 401)
curl -s -o /dev/null -w "%{http_code}\n" -X POST ".../functions/v1/admin-account-cleanup" -H "Content-Type: application/json" -d '{}'
```

**Secret ใหม่: `FCM_SERVICE_ACCOUNT`** (ค่าได้มาจาก Firebase ตามข้อ 3.10 (g))
- เก็บเป็น **Edge secret** ไม่ใช่ Vault ค่าคือ JSON ทั้งไฟล์ของ service account (มี `project_id`, `client_email`, `private_key`) เหมือนกลุ่มเดียวกับ `ANTHROPIC_API_KEY`
- Git Bash / bash:
  ```bash
  supabase secrets set FCM_SERVICE_ACCOUNT="$(cat <path-ของ-service-account.json>)"
  ```
- Windows PowerShell: การส่ง JSON ที่มีเครื่องหมาย `"` ผ่าน argument อาจถูกตัดค่า ให้ใช้ไฟล์ `.env` ชั่วคราว **นอก repo** ที่มีบรรทัดเดียวคือ `FCM_SERVICE_ACCOUNT=<JSON บรรทัดเดียว>` แล้วรัน `supabase secrets set --env-file <path-ของไฟล์นั้น>` และ**ลบไฟล์นั้นทันที** (VERIFY ว่า CLI รับค่านี้ถูกต้องโดยดูจากผลทดสอบแจ้งเตือนในข้อ 3.10 (g))
- ตรวจว่าตั้งแล้วด้วย `supabase secrets list` (จะเห็นแค่ชื่อ ไม่เห็นค่า)
- **ไม่ตั้งค่า = ไม่ error:** `push-dispatch` ตอบ `configured:false` และไม่แตะคิว แถวจะค้างเป็น `queued` และหมดอายุเองหลัง 3 วัน (`svc_outbox_cleanup`)
- ห้าม commit, ห้ามวางในแชต, ห้าม log ค่านี้ (ฟังก์ชันไม่ log อยู่แล้ว แต่ต้องไม่คัดลอกลงที่อื่น)
- ลบไฟล์ service account ที่ดาวน์โหลดมาจากเครื่องหลังตั้งค่าเสร็จ

---

### ขั้น 4 — ตั้งค่า Authentication ใน Dashboard

ตามสเปก `DESIGN-V2.md` ข้อ B.3 (ชื่อเมนูใน Dashboard อาจต่างเล็กน้อยตามเวอร์ชัน VERIFY)

| หัวข้อ | ตั้งค่า |
|---|---|
| Sessions → JWT expiry | **900** วินาที |
| Sessions → Refresh token rotation | **เปิด** |
| Sessions → Refresh token reuse interval | **10** วินาที |
| Sessions → Inactivity timeout | 30 วัน (VERIFY ว่าแพ็กเกจรองรับ) |
| Providers → Email | **เปิด** Email · **Confirm email เปิด** · OTP length **6** · OTP expiry **600** วินาที |
| Password | Minimum length **8** · Leaked password protection เปิด (ถ้าแพ็กเกจรองรับ) |
| Email Templates | **Confirm signup**, **Magic Link**, **Reset Password** ให้ใช้ข้อความภาษาไทยและแสดงเฉพาะ `{{ .Token }}` (ไม่ต้องมีลิงก์) โดย Magic Link ใช้ส่ง OTP ตอนเข้าสู่ระบบ |
| SMTP settings | **Custom SMTP ต้องเปิดก่อนใช้งานจริง** (ตัวส่งในตัวมีโควตาต่ำมาก) |
| Rate Limits | เพิ่มขีดจำกัดต่อ IP ของ "sign-ins/sign-ups" และ "token verifications" (เช่น 150 ต่อ 5 นาที) และ "emails sent" ต่อชั่วโมง (เช่น 100) เพราะ `auth-flow` เรียก GoTrue จาก IP ของ Edge เดียวกัน |

**ตรวจสอบ:** ทดสอบสมัครสมาชิกด้วยอีเมลจริงของทีมบน staging ได้รหัส 6 หลักภายในไม่กี่วินาที และรหัสหมดอายุภายใน 10 นาที

---

### ขั้น 5 — Migrate ผู้ใช้เดิมและเอกสาร (`admin-migrate`)

`admin-migrate` ตรวจสิทธิ์ 2 ทาง: header `x-migration-secret` (= `MIGRATION_SECRET`) หรือ admin JWT ทุก action เริ่มจาก **dry run** และ**ระบุ `dry_run` ทุกครั้ง** (action `users` ถือว่าเป็น `true` เมื่อไม่ระบุ แต่อย่าพึ่งค่าเริ่มต้น)

```bash
# 5.1 ผู้ใช้: dry run ก่อน
curl -s -X POST "https://ppuuyzsyroexgoluabon.supabase.co/functions/v1/admin-migrate" \
  -H "Content-Type: application/json" -H "x-migration-secret: <MIGRATION_SECRET>" \
  -d '{"action":"users","dry_run":true,"limit":200}'

# 5.1b ผู้ใช้: ของจริง (ทำซ้ำจนกว่า migrated = 0)
curl -s -X POST ".../functions/v1/admin-migrate" -H "Content-Type: application/json" \
  -H "x-migration-secret: <MIGRATION_SECRET>" -d '{"action":"users","dry_run":false,"limit":200}'

# 5.2 เอกสารร้านค้า: dry run แล้วของจริง
curl -s -X POST ".../functions/v1/admin-migrate" -H "Content-Type: application/json" \
  -H "x-migration-secret: <MIGRATION_SECRET>" -d '{"action":"documents","dry_run":true,"limit":100}'
curl -s -X POST ".../functions/v1/admin-migrate" -H "Content-Type: application/json" \
  -H "x-migration-secret: <MIGRATION_SECRET>" -d '{"action":"documents","dry_run":false,"limit":100}'

# 5.3 ตรวจความสอดคล้องของข้อมูล
curl -s -X POST ".../functions/v1/admin-migrate" -H "Content-Type: application/json" \
  -H "x-migration-secret: <MIGRATION_SECRET>" -d '{"action":"backfill_check"}'
```
ถ้า gateway ตอบ 401 ทั้งที่มี secret ให้เพิ่ม header `apikey: <PUBLISHABLE_KEY>` (VERIFY)

**สิ่งที่ action `users` ทำ**
- สร้าง `auth.users` ให้ผู้ใช้เก่าที่ยังไม่มี `auth_user_id` โดยยกค่า hash รหัสผ่านเดิม (bcrypt) ไปด้วย
- อีเมลจริงที่ไม่ซ้ำ → ใช้ต่อ, อีเมลไม่ถูกต้องหรือซ้ำ → ใช้อีเมลปลอม `legacy-<id>@users.plookpinto.invalid` และตั้ง `legacy_needs_email = true` (ผู้ใช้จะต้องใส่อีเมลจริงตอนล็อกอินครั้งแรกใน V2)
- ผู้ใช้ที่มีอีเมลจริงยังต้องยืนยันตัวตนด้วย OTP ตอนล็อกอินครั้งแรก
- คืนค่า `{migrated, linked, synthetic_email, skipped:[{id, reason}]}` ตรวจรายการ `skipped` ทุกครั้ง

**ถ้า GoTrue ไม่รับ `password_hash`** (VERIFY: ดูข้อ 13) ให้ใช้ `supabase/manual/legacy_auth_import.sql` เป็นทางสำรองเท่านั้น รันทีละคำสั่งผ่าน SQL Editor ทำหลัง backup เสมอ

**ตรวจสอบ**
```sql
select count(*) as total_users,
       count(auth_user_id) as linked_to_auth,
       count(*) filter (where legacy_needs_email) as need_email
from public.users;
-- linked_to_auth ควรเท่ากับ total_users (ยกเว้นรายการ skipped ที่รู้เหตุผลแล้ว)

select count(*) as docs_not_moved
from public.shop_documents
where storage_path is null and legacy_public_url is not null;
-- คาดหวัง 0
```

**Rollback:** `users` ทำซ้ำได้ ไม่ลบข้อมูลเดิม ถ้าต้องถอนผู้ใช้ auth ที่สร้างผิดให้ลบจาก Dashboard → Authentication เฉพาะรายการนั้น (แล้วตรวจ `public.users.auth_user_id` ให้เป็น null) `documents` ไม่ลบไฟล์เดิมใน `uploads` ไฟล์ต้นทางยังอยู่

---

### ขั้น 6 — ปล่อยแอป V2 เข้า Play Store

ทำตาม `RELEASE-ANDROID.md` (สร้าง keystore, ตั้งค่า `gradle.properties`, build AAB, อัปโหลด Play Console)

- อัปโหลดขึ้น **Internal testing** ก่อนเสมอ ทดสอบ flow หลักกับทีม
- ตั้ง `latest_version` หลังผู้ใช้ทั่วไปเริ่มได้รับเวอร์ชันนั้นแล้ว (ดูข้อ 10) ยังไม่ตั้ง `min_supported_version` จนถึงขั้น 7
- **ห้ามปล่อยแอปที่ยังมี `expo-updates`/EAS** (ไม่มีแล้วใน branch นี้ ตรวจด้วย `grep -rn expo-updates plookpinto-frontend --exclude-dir=node_modules`)

---

### ขั้น 7 — Cutover: เปิด RLS และตัดแอปเก่า

**เงื่อนไขก่อนเริ่ม (ทั้งหมดต้องจริง)**
- [ ] แอป V2 อยู่บน Play Store (production หรืออย่างน้อย rollout ที่ผู้ใช้ทั่วไปเข้าถึงได้) และผู้ใช้ส่วนใหญ่อัปเดตแล้ว (ดูจาก Play Console)
- [ ] มีแอดมินอย่างน้อย 1 คนที่ล็อกอิน V2 ได้แล้ว (ทดสอบแล้ว)
- [ ] รัน `admin-migrate` `users` (dry_run=false) รอบสุดท้ายหลังมีผู้สมัครใหม่
- [ ] backup ฐานข้อมูลในวันนั้นแล้ว (ข้อ 7)

```sql
-- แอดมินที่ล็อกอิน V2 ได้ (auth_user_id ไม่เป็น null และผ่าน signup/login ใหม่แล้ว)
select id, username, level, auth_user_id is not null as linked, signup_bound_at
from public.users where level = 'admin';
```

**ลำดับการทำ**
1. ตั้งค่า version (ทำก่อนรัน 0900 เพื่อให้แอปเก่าที่มี version gate เห็นข้อความอัปเดต)
   ```sql
   update public.system_settings
     set latest_version = '<เวอร์ชัน V2>',
         min_supported_version = '<เวอร์ชัน V2>',
         update_message = 'กรุณาอัปเดตแอป PlookPinto เป็นเวอร์ชันล่าสุดจาก Google Play'
   where id = 1;
   ```
   (`<เวอร์ชัน V2>` ต้องตรงกับ `versionName` ที่ปล่อยจริง เช่น `2.0.0` — ดู `RELEASE-ANDROID.md`)
2. รัน `supabase/migrations/20261010000900_cutover_rls.sql` (คัดลอกตั้งแต่ `begin;` ถึง `commit;`) ทันที ทำในช่วงที่ผู้ใช้น้อย
3. ดู NOTICE ที่ไฟล์นี้พิมพ์ออกมา: ส่วน `self-check` ต้องไม่มีตารางใน `public` ที่ยังไม่เปิด RLS

**ตรวจสอบ**
```sql
-- 1) ทุกตารางใน public ต้องเปิด RLS (คาดหวัง 0 แถว)
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- 2) RPC เก่าที่ไม่ปลอดภัยต้องไม่ถูกเรียกได้ (คาดหวัง false ทุกแถว)
select p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('login_user', 'register_user', 'create_order', 'create_ticket');

-- 3) ค่า version
select latest_version, min_supported_version from public.system_settings where id = 1;
```
ทดสอบจากภายนอก (ใช้ publishable key): `GET /rest/v1/users` ต้องไม่คืนข้อมูลผู้ใช้ และ `POST /rest/v1/rpc/login_user` ต้องถูกปฏิเสธ

**Rollback (ไม่แนะนำ):** ทางเลือกคือ fix-forward ถ้าจำเป็นจริง ๆ ให้ `alter table <ตาราง> disable row level security;` ตามตารางที่มีปัญหา แต่นั่นคือการเปิดข้อมูลกลับสู่สาธารณะ ควรแก้ policy ไปข้างหน้าแทน สำรองข้อมูลก่อนเสมอ

---

### ขั้น 8 — Contract (ทำด้วยมือ อย่างน้อย 1 รีลีสหลังขั้น 7)

ไฟล์ `supabase/manual/20270101000000_contract_phase.sql` **ไม่อยู่ใน** `migrations/` โดยเจตนา ทำสิ่งต่อไปนี้:
- drop `users.password_hash`
- drop คอลัมน์ URL เอกสารเดิมของร้านค้า (`id_card_url`, `selfie_url`, `farmer_registration_url`)
- drop RPC เดิม (`login_user`, `register_user`, `create_order`, `create_ticket`, `forgot_password_reset`, `adjust_wallet_balance`)
- drop `system_settings.max_upload_size`
- ลบสำเนาเอกสารยืนยันตัวตนที่ยังเป็น public ใน bucket `uploads` (ลบด้วยมือผ่าน Dashboard หรือ Storage API)

**เงื่อนไขก่อนรัน**
- [ ] ผ่านอย่างน้อย 1 รีลีสหลังขั้น 7 โดยไม่มีปัญหา
- [ ] ตรวจ Logs (Dashboard → Logs / API logs) แล้วไม่พบการเรียก RPC/คอลัมน์เก่า (`login_user`, `password_hash`) ในช่วงหลายวัน
- [ ] backup ด้วย `pg_dump` แล้ว และเก็บไฟล์ไว้อย่างน้อย 90 วัน

รันทีละคำสั่งด้วยมือ ไม่ใช้ `supabase db push`

---

## 3.9 หลังติดตั้งฝั่ง server เสร็จ ต้องทำอะไรต่อ (Post-deploy checklist)

ทำตามลำดับ ถ้าข้อไหนไม่ผ่าน ให้หยุดแก้ก่อนไปข้อถัดไป (อ้างอิงข้อ 13 ประกอบ)

- [ ] **1. Smoke test บน staging/production ทันทีหลัง deploy**
  - [ ] เรียกทั้ง 9 Edge Functions โดยไม่ใส่ auth แล้วได้ envelope error ไม่ใช่ 404 ตามเช็กในขั้น 3 (เช่น `auth-flow` ได้ 401 `INVALID_CREDENTIALS`, `shipment-poll` และ `ai-chat` ถูกปฏิเสธ)
  - [ ] รันเช็กหลัง expand ในขั้น 2 (ข้อ "ตรวจสอบหลัง expand ครบ 2.1–2.10") ทุกข้อให้ผลตรงที่คาดไว้
- [ ] **2. บัญชีแอดมินแรกใช้งานได้**
  - [ ] สมัคร/ล็อกอินด้วยรหัสผ่าน + OTP อีเมล 6 หลัก ได้สำเร็จ
  - [ ] ตรวจระดับบัญชีด้วยอีเมลของแอดมิน:
    ```sql
    select id, username, level, status, auth_user_id is not null as linked
    from public.users where lower(email) = lower('<อีเมลแอดมิน>');
    ```
    คาดหวัง `level = 'admin'`, `status = 'active'`, `linked = true` (ถ้ายังไม่ใช่ admin ให้ตั้งด้วย SQL Editor ทีละคำสั่ง ตามกฎเหล็กข้อ 2)
- [ ] **3. ตั้งค่าครั้งแรกในหน้าแอดมิน** (รายละเอียดหน้าจอในข้อ 4)
  - [ ] `admin/payment-settings` (ป้าย "ตั้งค่าการชำระเงิน"): ตั้งผู้รับพร้อมเพย์, เลือก slip provider, ใส่ API key, เปิด PromptPay แล้วกด "ทดสอบ"
  - [ ] `admin/shipping`: ใส่ API key ไปรษณีย์ไทย, เปิดเจ้าที่ต้องการ แล้วกด "ทดสอบ" ด้วยเลขพัสดุจริง
  - [ ] `admin/settings`: ตั้งค่ารูปภาพ (image limit) แล้วตรวจ bucket ตามข้อ 4
  - [ ] `admin/ai`: ตั้งโมเดลเป็น `claude-haiku-5-5` และวงเงินรายวัน/รายนาที
  - [ ] เปิด `ai_chat_enabled` ใน `admin/settings` **หลังตั้ง `ANTHROPIC_API_KEY` แล้วเท่านั้น** (ขั้น 3.2) และทดสอบแชตจริง 1 ข้อความ
- [ ] **4. End-to-end test ด้วยบัญชีจริง** (ใช้ build ที่ชี้ backend เป้าหมาย)
  - [ ] สมัคร → รับ OTP อีเมล → ล็อกอินได้
  - [ ] สมัครผู้ขาย → แอดมินอนุมัติ → เปิดเอกสารยืนยันตัวตนผ่าน signed URL ได้
  - [ ] ผู้ขายเพิ่มสินค้า และรูปที่เกิน image limit ถูกปฏิเสธ
  - [ ] ผู้ซื้อสั่งด้วย wallet และด้วย PromptPay: สแกน QR ด้วยแอปธนาคารจริง → อัปโหลดสลิป → สถานะ `paid`
  - [ ] ผู้ขายกรอกเลขพัสดุ → ผู้ซื้อเห็นการติดตาม
  - [ ] ผู้ซื้อขอคืนเงิน → แอดมินอนุมัติ → เงินเข้า wallet และสต็อกกลับคืน
  - [ ] แชต AI ตอบจากสินค้าจริงในระบบ
  - [ ] ลืมรหัสผ่านด้วย OTP อีเมล ตั้งรหัสใหม่ได้
- [ ] **5. Code: เปิด PR จาก `feature/secure-platform-v2` เข้า `main`** และ merge **เฉพาะหลังข้อ 1–4 ผ่านทั้งหมด** (ก่อนหน้านั้นแอปจะล็อกอินกับ backend เก่าไม่ได้)
  - ลิงก์เปิด PR: https://github.com/Peak4567/plookpinto/pull/new/feature/secure-platform-v2
- [ ] **6. Build และปล่อยแอป Android** ตาม `RELEASE-ANDROID.md` (ขั้น 6 ในข้อ 3) แล้วตั้ง `latest_version` ตามข้อ 10 (ยังไม่ตั้ง `min_supported_version`)
- [ ] **7. Cutover และ contract**
  - [ ] ขั้น 7 (`min_supported_version` + `cutover_rls`) ทำเมื่อแอป V2 ขึ้น Play Store แล้วและผู้ใช้ส่วนใหญ่อัปเดตแล้วเท่านั้น
  - [ ] ขั้น 8 (contract, manual) ทำอย่างน้อย 1 รีลีสหลังขั้น 7
- [ ] **8. งานดูแลต่อเนื่อง**
  - [ ] ตรวจ cron (ข้อ 5), `audit_log` และ Edge logs (ข้อ 6), backup (ข้อ 7) ตามรอบ
  - [ ] หมุน secret ที่เคยถูกแชร์หรือ commit (ข้อ 9)
  - [ ] หมุนรหัสผ่านแอดมินและรหัสฐานข้อมูล แล้วลบ `plookpinto_db_backup_*.sql` ออกจาก git history เพราะมี password hash (ข้อ 13.7)
- [ ] **9. ตั้งค่าครั้งแรกของ V3 (แอดมิน)** — ทำทุกข้อในข้อ 3.10 ก่อนเปิดให้ผู้ใช้จริงสั่งซื้อ (โดยเฉพาะเอกสารกฎหมายฉบับจริงและ MOU ก่อนเปิดรับร้านค้า)

---

### 3.10 ตั้งค่าครั้งแรกของ V3 (แอดมิน) — ทำก่อนเปิดรับออเดอร์จริง

ทำตามลำดับ ทำในแอปด้วยบัญชีแอดมินที่ผ่าน 2FA แล้ว ยกเว้นข้อ (g) ที่ต้องทำใน Firebase / Google Cloud

- [ ] **(a) เอกสารกฎหมาย** — เมนู **แอดมิน › ข้อกำหนด & นโยบาย (PDPA)** (route `admin/legal`)
  - ระบบ seed ไว้เป็นเวอร์ชัน 1 ทั้ง 3 ประเภท: `terms` และ `privacy` เป็น **ฉบับร่าง** (ชื่อขึ้นต้นด้วย "ฉบับร่าง –" และเนื้อหาระบุ "รอผู้ดูแลตรวจ") ส่วน `seller_mou` เป็น **ค่าทดสอบ (placeholder)** ชื่อ "MOU (ค่าทดสอบ)"
  - อัปโหลดไฟล์ `.md` ฉบับจริงของ `terms`, `privacy` และ `seller_mou` (ไม่เกิน 200 KB ต่อฉบับ) โดยฉบับจริงควรผ่านผู้บริหารโครงการหรือที่ปรึกษากฎหมายก่อน (ดูข้อ 13.9 #2)
  - **MOU ผู้ขายฉบับจริงต้องอัปโหลดก่อนเปิดรับสมัครร้านค้า** — ห้ามเปิดรับสมัครร้านก่อนหน้านั้นเด็ดขาด
  - ประวัติเอกสารแก้ไขหรือลบไม่ได้ (append-only) การเผยแพร่ `terms` หรือ `privacy` เวอร์ชันใหม่ทำให้ผู้ใช้ทุกคนที่ยังไม่ยอมรับเวอร์ชันนั้นต้องอ่านและยอมรับก่อนสั่งซื้อ (`ConsentGate`) จึงเผยแพร่เฉพาะเมื่อตั้งใจ
  - MOU เวอร์ชันใหม่ **ไม่ล็อก**ร้านที่เปิดอยู่แล้ว (ดู `mou_version` ของแต่ละร้านได้ในหน้าอนุมัติร้าน)
- [ ] **(b) ตั้งค่าการรับสินค้า** — เมนู **แอดมิน › ตั้งค่าระบบหลัก** (`admin/settings`) ชื่อช่องบนหน้าจออาจต่างจากชื่อคอลัมน์เล็กน้อย

  | ค่า (ชื่อคอลัมน์) | ค่าเริ่มต้นในฐานข้อมูล | หมายเหตุ / ค่าที่แนะนำ |
  |---|---|---|
  | `order_cutoff_time` เวลาตัดรอบ | 20:00 | เวลาไทย (Asia/Bangkok) จ่ายเงินตั้งแต่เวลานี้เป็นต้นไปในวันทำการ จะได้วันรับเป็นวันทำการถัดไปอีก 1 วัน (ดู DESIGN-V3 A8; เวลาที่ใช้คือเวลายืนยันการชำระเงิน ไม่ใช่เวลาโอนในสลิป ดูข้อ 13.9 #7) |
  | `pickup_start_time` เริ่มรับสินค้า | 15:30 | |
  | `pickup_deadline_time` ปิดรับสินค้า | 17:30 | ต้องมากกว่าเวลาเริ่ม หลังเวลานี้ระบบจะเปลี่ยนสินค้าที่ยังไม่รับเป็น `unclaimed` และเลื่อนออเดอร์ที่ยังไม่พร้อมไปวันถัดไป (cron `plk_close_pickup_day`) |
  | `pickup_reminder_minutes` แจ้งเตือนก่อนรับ | 15 | 1–120 นาที |
  | `pickup_location_text` จุดรับ | ประตู 7 โรงเรียนชลประทานวิทยา | ไม่เกิน 120 ตัวอักษร |
  | `daily_order_cap` จำกัดออเดอร์ต่อวัน | NULL (ไม่จำกัด) | ช่วง soft launch แนะนำ **30** (ไม่เกิน 5000) |
  | `weekends_closed` ปิดเสาร์–อาทิตย์ | true | |
  | `pickup_max_advance_days` จองล่วงหน้าสูงสุด (วัน) | 14 | 1–60 ถ้าไม่มีวันว่างภายในช่วงนี้ ระบบไม่ให้สั่งสินค้ารับเอง (`PICKUP_FULL`) |
  | `pickup_enabled` / `shipping_enabled` | true / true | ต้องเปิดอย่างน้อยหนึ่งช่องทาง |
  | `orders_paused` + `orders_paused_message` | false | หยุดรับออเดอร์ใหม่ชั่วคราว (ออเดอร์เดิมยังดำเนินต่อ, แอดมินยังสั่งได้) |

- [ ] **(c) วันหยุดโรงเรียน** — เมนู **แอดมิน › วันหยุด / วันปิดรับสินค้า** (`admin/closed-dates`): เพิ่มวันหยุดทั้งภาคเรียนล่วงหน้า วันที่อยู่ในรายการจะไม่มีการจัดวันรับสินค้า (RPC `admin_set_closed_date`)
- [ ] **(d) มอบสิทธิ์เจ้าหน้าที่** — เมนู **แอดมิน › จัดการรายชื่อผู้ใช้งาน** (`admin/users`) ตั้งระดับ `staff` ให้นักเรียนผู้ปฏิบัติงานและฝ่ายโภชนาการ (RPC `admin_set_user_level`)
  - ทุกคนต้องมีบัญชีและอีเมลของตัวเอง พร้อม OTP ของตัวเอง **ห้ามใช้บัญชีร่วมกัน** (ตามนโยบาย A1)
  - เจ้าหน้าที่ใช้ได้เฉพาะ RPC ของ `staff_*` (จัดของ, ทำเครื่องหมายพร้อมรับ, ส่งมอบด้วยรหัส, QC) และจะเห็นชื่อ-นามสกุลผู้ซื้อกับรายการสินค้าของออเดอร์รับสินค้า แต่ไม่เห็นเบอร์โทรหรือที่อยู่ (ดูข้อ 13.9 #9)
- [ ] **(e) เกณฑ์ตรวจรับสินค้า (QC)** — เมนู **แอดมิน › เกณฑ์ตรวจรับสินค้า (QC)** (`admin/qc-criteria`): ระบบเตรียม 5 หมวด (ผักใบ, ผลไม้, เนื้อสัตว์/อาหารทะเล, ไข่/นม, ทั่วไป) ชื่อเกณฑ์เป็นข้อความตัวอย่าง "เกณฑ์ตัวอย่าง — แอดมินแก้ไข" ให้แก้เป็นเกณฑ์จริงทุกหมวด (และแนบรูปตัวอย่างถ้ามี)
- [ ] **(f) การคืนเงินและคูปอง** — เมนู **แอดมิน › ตั้งค่าระบบหลัก**
  - `refund_window_hours` ระยะเวลาขอเคลมหลังรับสินค้า (ค่าเริ่มต้น **24 ชั่วโมง**) นับจาก `picked_up_at` สำหรับออเดอร์รับเอง และจาก `completed_at` สำหรับออเดอร์จัดส่ง
  - `coupon_valid_days` อายุคูปองที่ออกจากการคืนเงิน (ค่าเริ่มต้น **30 วัน**, 1–365)
  - ช่อง `refund_window_days` เดิมเลิกใช้แล้ว (คงไว้เพื่อความเข้ากันได้)
- [ ] **(g) แจ้งเตือน push (Android เท่านั้นในรอบนี้)**
  1. ใน Firebase console ใช้โปรเจกต์เดียวกับแอป (หรือสร้างใหม่) เพิ่มแอป Android ด้วย package `com.peak.plookpinto` แล้วดาวน์โหลด `google-services.json` ตามขั้นตอนใน `RELEASE-ANDROID.md` หัวข้อ 2.2
  2. Project settings → **Service accounts** → **Generate new private key** จะได้ไฟล์ JSON ค่านี้คือ `FCM_SERVICE_ACCOUNT` ให้ตั้งเป็น Edge secret ตามขั้น 3.4b (เก็บไฟล์ต้นฉบับนอก repo แล้วลบจากเครื่องหลังตั้งค่าเสร็จ)
  3. ตรวจใน Google Cloud ของโปรเจกต์นั้นว่าเปิด **Firebase Cloud Messaging API (V1)** แล้ว (VERIFY)
  4. Build แอป Android ใหม่ (ห้ามทดสอบ push ด้วย Expo Go) แล้วติดตั้งบนเครื่องจริง อนุญาตสิทธิ์การแจ้งเตือนเมื่อแอปถาม
  5. ทดสอบ: ให้เจ้าหน้าที่ทดสอบกด "พร้อมรับ" กับออเดอร์ทดสอบ (`staff_mark_ready`) แล้วตรวจว่าการแจ้งเตือนเข้าเครื่องภายในไม่กี่นาที (cron ทุกนาที) และตรวจ `notification_outbox` ว่าสถานะเป็น `sent`
- [ ] **(h) Soft launch** — ทำรายการทดสอบตามข้อ 13.9 #11 ให้ผ่านก่อนเปิดให้ผู้ใช้จริง

---

## 4. การดูแลประจำวัน (หน้าจอแอดมิน)

| หน้าจอ (แอป) | ทำอะไร | Backend ที่เรียก |
|---|---|---|
| `admin/payment-settings` | เปิด/ปิด PromptPay, ตั้งเลขพร้อมเพย์, ชื่อผู้รับ, เลขบัญชี 4 หลัก, เลือกผู้ให้บริการตรวจสลิป (`none`/`slipok`/`easyslip`), ใส่ API key (แสดงแค่ `ตั้งค่าแล้ว (…1234)`), ทดสอบผู้ให้บริการ | `admin-payment-config` |
| `admin/payments` | คิวรายการที่ต้องตรวจด้วยมือ (`manual_review`), ดูสลิป, อนุมัติ/ปฏิเสธ | RPC `admin_list_payments`, `admin_resolve_payment` |
| `admin/shipping` | เปิด/ปิดขนส่งแต่ละเจ้า, ใส่ API key, ทดสอบเลขพัสดุ | `admin-shipping-config` |
| `admin/ai` | เลือกโมเดล (`claude-haiku-5-5` ค่าเริ่มต้น หรือ `claude-sonnet-5-5`), จำนวนข้อความต่อวัน/ต่อนาที, system prompt เพิ่มเติม | ตาราง `ai_settings` (RLS admin) |
| `admin/settings` | เปิด/ปิดแชต AI (`ai_chat_enabled`), ค่ารูปภาพ (เปิด/ปิด, ขนาดสูงสุด KB, ด้านยาวสูงสุด, คุณภาพ JPEG), เวลาชำระเงิน, วงเงินเติมเงิน, อายุคืนเงิน | ตาราง `system_settings` |
| `admin/refunds`, `admin/orders`, `admin/sales` | คืนเงิน, ยกเลิก/ปิดออเดอร์, ยอดขายรวม | RPC ตามข้อ 11 |
| **V3:** `admin/legal` (ข้อกำหนด & นโยบาย PDPA) | อัปโหลดเอกสาร `.md` เป็นเวอร์ชันใหม่ ดูประวัติและเวอร์ชันปัจจุบัน | `admin_publish_legal_document`, `admin_list_legal_versions` |
| **V3:** `admin/users` (จัดการรายชื่อผู้ใช้งาน) | กำหนดระดับ `user` / `staff` / `admin` | `admin_set_user_level` |
| **V3:** `admin/closed-dates` (วันหยุด / วันปิดรับสินค้า) | เพิ่มหรือลบวันที่ไม่มีรอบรับสินค้า | `admin_set_closed_date`, `admin_remove_closed_date` |
| **V3:** `admin/qc-criteria` (เกณฑ์ตรวจรับสินค้า) | แก้หมวดหมู่และเกณฑ์ QC | `admin_upsert_qc_criteria` |
| **V3:** `admin/qc-reports` (รายงานตีกลับสินค้า) | อัตราตีกลับรายร้าน รูปถ่าย และ shortfall ที่ต้องรับทราบ | `admin_list_qc_records`, `admin_qc_shop_stats`, `admin_ack_qc_shortfall` |
| **V3:** `admin/deletion-requests` (คำขอลบบัญชี) | อนุมัติ/ปฏิเสธคำขอ แล้วกดล้างไฟล์และบัญชีหลังอนุมัติ | `admin_list_deletion_requests`, `admin_process_deletion`, Edge `admin-account-cleanup` |
| **V3:** `admin/coupons` (คูปอง) | ออกคูปองให้ผู้ใช้ ดูสถานะ และยกเลิกคูปอง | `admin_issue_coupon`, `admin_list_coupons`, `admin_void_coupon` |
| **V3:** `admin/reconciliation` (กระทบยอดรายวัน) | เทียบยอดชำระในระบบกับยอดเงินเข้าบัญชีตาม statement ของธนาคาร | `admin_get_daily_payments`, `admin_save_reconciliation`, `admin_list_reconciliations` |
| **V3:** `admin/kri` (ตัวชี้วัด KRI) | เวลาส่งมอบ สินค้าไม่ถูกรับ และอัตราตีกลับ QC | `admin_kri_dashboard` |
| **V3:** `admin/settings` (ดูข้อ 3.10 (b) และ (f)) | เวลาตัดรอบ จุดรับ จำกัดออเดอร์ต่อวัน หยุดรับออเดอร์ชั่วคราว คืนเงิน/คูปอง | ตาราง `system_settings` (V3 เพิ่มคอลัมน์) |

**เช็กลิสต์ที่ต้องทำซ้ำ**
- ทุกเดือน: ตรวจ `audit_log` ย้อนหลัง 30 วัน (ข้อ 6), ตรวจยอด `ai_usage_daily`, ตรวจ `shipments` ที่ค้างนานกว่า 14 วัน
- หลังแก้ค่ารูปภาพ: ตรวจ bucket จริงด้วย `select id, file_size_limit from storage.buckets where id = 'product-images';` ถ้าค่าไม่เปลี่ยน แปลว่า trigger `app.apply_image_limit` ไม่มีสิทธิ์แก้ `storage.buckets` (จะมี WARNING ในผลรัน) ให้ปรับผ่าน Storage API แทน (VERIFY)
- การเปิด `ai_chat_enabled` จะเริ่มเรียก Anthropic ที่คิดเงินจริง ตั้งวงเงินรายวันก่อนเปิดทุกครั้ง
- **V3 — ทุกวันทำการหลังปิดรับสินค้า (17:30):** ดูรายการ `shortfall` ที่ยังไม่รับทราบใน `admin/qc-reports`, ดูออเดอร์สถานะ `unclaimed` ใน `admin/orders`, และกระทบยอดวันนั้นใน `admin/reconciliation` (กรอกยอดเงินเข้าตาม statement แล้วบันทึก)
- **V3 — ทุกสัปดาห์:** ตรวจ `admin/kri` (เวลาส่งมอบ, อัตรารับไม่ทัน, อัตราตีกลับ QC) และคำขอลบบัญชีค้างใน `admin/deletion-requests` (กรอบเวลาการตอบกลับ — VERIFY ข้อ 13.9 #15)
- **V3 — ก่อนวันหยุดยาว:** เพิ่มวันหยุดใน `admin/closed-dates` ล่วงหน้า และถ้าต้องหยุดรับออเดอร์ใหม่ ให้เปิด `orders_paused` (ออเดอร์เดิมยังดำเนินต่อ)
- **V3 — ก่อนปิดภาคเรียน:** ตรวจว่า `daily_order_cap` และวันหยุดรายปี/ภาคเรียนถูกต้อง

---

## 5. Cron jobs (pg_cron)

| งาน | ตารางเวลา | ทำอะไร | หมายเหตุ |
|---|---|---|---|
| `plk_expire_orders` | `*/5 * * * *` (ทุก 5 นาที) | `select public.svc_expire_stale_orders();` หมดเวลาชำระเงิน → ยกเลิกออเดอร์และคืนสต็อก | ทำงานได้เลยไม่ต้องใช้ Vault |
| `plk_poll_shipments` | `0 */2 * * *` (ทุก 2 ชั่วโมง) | เรียก Edge `shipment-poll` ผ่าน `net.http_post` พร้อม header `x-cron-secret` | **ข้ามรอบถ้ายังไม่มี Vault `plk.project_url` และ `plk.cron.secret`** (มี NOTICE) |
| `plk_cleanup_auth` | `17 3 * * *` (03:17 ทุกวัน) | ลบ challenge เก่ากว่า 1 วัน, แถว 2FA session ที่ session หายไปแล้ว, rate limit เก่ากว่า 2 วัน | |
| `plk_cleanup_ai` | `27 3 * * *` (03:27 ทุกวัน) | ลบห้องแชต AI ที่ไม่มีข้อความใหม่เกิน 90 วัน | |
| **V3** `plk_close_pickup_day` | `*/5 * * * *` (ทุก 5 นาที) | `svc_close_pickup_day()`: หลัง 17:30 เปลี่ยนออเดอร์ `ready_for_pickup` ที่ไม่ถูกรับเป็น `unclaimed` และเลื่อนออเดอร์ `paid` ที่ยังไม่พร้อมไปวันรับถัดไป | ไฟล์ `20261013001200_cron_jobs_v3.sql` |
| **V3** `plk_pickup_reminders` | `*/5 * * * *` (ทุก 5 นาที) | `svc_enqueue_pickup_reminders()`: ใส่คิวแจ้งเตือนให้ผู้ซื้อที่ยังไม่กด "ถึงแล้ว" ตามเวลา `pickup_reminder_minutes` ก่อนปิดรับ | |
| **V3** `plk_push_dispatch` | `* * * * *` (ทุกนาที) | เรียก Edge `push-dispatch` ผ่าน `net.http_post` พร้อม header `x-cron-secret` (ค่าเดียวกับ Vault `plk.cron.secret`) | ข้ามรอบถ้ายังไม่มี Vault `plk.project_url` / `plk.cron.secret` (มี NOTICE) |
| **V3** `plk_cleanup_v3` | `37 3 * * *` (03:37 UTC = 10:37 น. เวลาไทย) | `svc_outbox_cleanup()`: จัดการคิวแจ้งเตือนที่ค้างเกินกำหนด (แถว `queued` เกิน 3 วันหมดอายุ) และทำความสะอาดคิวเก่า | |

```sql
-- ดูสถานะงาน
select jobid, jobname, schedule, active from cron.job order by jobname;
-- ดูประวัติการรันล่าสุด
select jobid, status, return_message, start_time from cron.job_run_details
order by start_time desc limit 20;
```
- หยุดชั่วคราว: `select cron.unschedule('plk_poll_shipments');` เปิดกลับโดยรัน `20261010001000_cron_jobs.sql` ซ้ำ
- ตัวเลขเวลาเป็น UTC ของ Postgres ไม่ใช่เวลาไทย
- งาน V3 ทั้งหมดตั้งตารางเวลาเป็น UTC และให้ฟังก์ชันแปลงเป็นเวลาไทย (Asia/Bangkok) เองภายใน จึงไม่ต้องคำนวณเวลาไทยในตารางงาน (ดู DESIGN-V3 ข้อ D.1)
- ตรวจผลรันของงาน V3 ด้วย `select jobname, status, return_message, start_time from cron.job_run_details where jobname like 'plk\_%' order by start_time desc limit 20;`

---

## 6. การตรวจสอบและ audit log

**`public.audit_log`** เก็บการกระทำสำคัญ (ไม่เก็บ OTP รหัสผ่าน หรือ secret)
- คอลัมน์หลัก: `at`, `actor_user_id`, `actor_kind` (`user`/`admin`/`system`/`service`), `action` (รูปแบบ `ขอบเขต.เหตุการณ์` เช่น `payment.confirmed`, `refund.approved`, `auth.login`), `entity_type`, `entity_id`, `ip`, `details` (jsonb)
- ทริกเกอร์ `app.audit_row_change` บันทึกการแก้ของ `system_settings`, `users`, `shops`, `products`, `promo_codes` ส่วน `payment_settings`, `carriers`, `ai_settings` **ไม่มีทริกเกอร์นี้** การเปลี่ยนแปลงของตารางเหล่านั้นบันทึกโดย Edge Function / RPC ที่เรียก `audit` เอง (ตรวจโค้ด `admin-payment-config`, `admin-shipping-config`, `admin` RPC ก่อนพึ่งพา)

```sql
-- 100 รายการล่าสุด
select at, actor_kind, action, entity_type, entity_id, details
from public.audit_log order by at desc limit 100;

-- นับตามประเภทในวันนี้ (ตรวจการโจมตีหรือการเรียกผิดปกติ)
select action, count(*) from public.audit_log
where at > now() - interval '1 day' group by action order by 2 desc;

-- ความพยายามเข้าสู่ระบบที่ล้มเหลว (ตรวจการเดารหัส)
select at, ip, details from public.audit_log
where action = 'auth.login_failed' and at > now() - interval '1 day' order by at desc;
```

**Logs อื่น:** Dashboard → Edge Functions → Logs (ข้อผิดพลาดของ Edge), Dashboard → Logs (Auth/API/Postgres), และ Dashboard → Database → Reports (ถ้ามี)

**สิ่งที่ต้องดูเป็นประจำ:** อัตราการ `RATE_LIMITED` ของ `auth-flow`, `UPSTREAM_ERROR` ของผู้ให้บริการตรวจสลิปและขนส่ง, งาน cron ที่ fail, รายการ `manual_review` ที่ค้างเกิน 24 ชั่วโมง

---

## 7. Backup

- **Supabase automatic backup:** ตรวจว่าแพ็กเกจของโปรเจกต์มี daily backup และ Point-in-time Recovery หรือไม่ (VERIFY ตามแพ็กเกจ) ตั้ง retention ที่เหมาะสม
- **Backup ก่อนทุกขั้นสำคัญ** (ขั้น 1, 2, 5, 7, 8):
  ```bash
  pg_dump --format=custom --no-owner --no-privileges \
    -f backup_<วันที่>_<ขั้น>.dump "<connection string ของ production>"
  ```
  เก็บไฟล์ไว้นอก repo และไม่ใส่ในเครื่องที่ sync ไปยังบริการคลาวด์ที่ไม่ได้ตั้งใจ
- **Storage ไม่รวมอยู่ใน pg_dump:** รูปสินค้า, รูปสาธารณะ และเอกสารใน `private-docs` ต้องสำรองแยก (ดาวน์โหลดผ่าน Dashboard หรือ Storage API) อย่างน้อยก่อนขั้น 5 และ 7 (VERIFY ความครอบคลุมของ backup อัตโนมัติ)
- **ทดสอบกู้คืน** ไม่น้อยกว่าปีละครั้ง: กู้ `backup_*.dump` ลง staging แล้วรัน `backfill_check`
- **อย่าเก็บ dump ที่มีข้อมูลผู้ใช้จริงใน repo** ดูข้อ 13 เรื่องไฟล์ `plookpinto_db_backup_20260830_0757.sql` ที่ยังถูก track ใน git

---

## 8. เพิ่มขนส่งหรือผู้ให้บริการตรวจสลิปรายใหม่

### 8.1 ขนส่งรายใหม่

**แบบ A: เจ้าที่ให้แค่เลขพัสดุกับลิงก์ตรวจสอบ (adapter `manual`)** ไม่ต้องแก้โค้ด:
1. สร้าง migration ใหม่ (ไฟล์ `supabase/migrations/<เลขเวลา>_add_carrier_<code>.sql`) ที่ `insert into public.carriers (code, name_th, adapter, is_enabled, tracking_url_template, sort_order) values (...) on conflict (code) do nothing;` โดย `code` ต้องตรงกับ `^[a-z_]{2,30}$`
2. ใช้ migration นั้นได้ทั้งแบบรันด้วยมือ (SQL Editor) หรือ commit แล้วรันด้วยมือ (ไม่มี migration auto)
3. เปิดใช้ในหน้า `admin/shipping`

**แบบ B: เจ้าที่มี API ติดตามพัสดุ (ต้องเขียน adapter)**:
1. เพิ่มค่า adapter ใหม่ในข้อจำกัด: migration ใหม่ที่ `alter table public.carriers drop constraint if exists carriers_adapter_check; alter table public.carriers add constraint carriers_adapter_check check (adapter in ('thailand_post', 'manual', '<adapter ใหม่>'));` (ชื่อ constraint ต้องตรวจจริงก่อนด้วย `\d public.carriers`, VERIFY)
2. สร้าง `supabase/functions/_shared/carriers/<adapter>.ts` ที่ implement `CarrierAdapter` (ดู `carriers/types.ts`) แล้วลงทะเบียนใน `carriers/index.ts` (`getCarrierAdapter`)
3. ทดสอบ `deno check` และ `deno test` ตามที่ `supabase/tests/README.md` (ถ้า Deno ใช้ได้)
4. deploy `shipment-track`, `shipment-poll`, `admin-shipping-config`
5. แอดมินใส่ API key ในหน้า `admin/shipping` (เก็บเป็น Vault `plk.carrier.<code>.api_key`) แล้วกดทดสอบด้วยเลขพัสดุจริง

### 8.2 ผู้ให้บริการตรวจสลิปรายใหม่

1. เพิ่มค่าใน `payment_settings.slip_provider` ด้วย migration: drop และ add constraint `payment_settings_slip_provider_check` ให้มีค่าใหม่ (VERIFY ชื่อ constraint)
2. สร้าง `supabase/functions/_shared/slip/<provider>.ts` implement `SlipProvider` แล้วลงทะเบียนใน `slip/index.ts` (`getSlipProvider`)
3. เพิ่มชื่อในรายการที่ `admin-payment-config` อนุญาต (ตรวจว่าชื่อ secret ตรงรูปแบบ `plk.slip.<provider>.api_key`)
4. deploy `payment-slip-verify` และ `admin-payment-config`
5. ทดสอบด้วยสลิปจริงของทีม (ยอดเงินเล็ก ๆ) ที่ `require_receiver_match` ตามที่ตั้งไว้ ตรวจว่าผลลัพธ์ `accepted`/`AMOUNT_MISMATCH`/`SLIP_REUSED` ตรงตามที่คาด

---

## 9. การหมุนเวียน Secret (rotate)

| Secret | วิธีหมุน | ผลกระทบระหว่างหมุน |
|---|---|---|
| `ANTHROPIC_API_KEY` | สร้าง key ใหม่ที่ Anthropic Console → `supabase secrets set ANTHROPIC_API_KEY=<ใหม่>` → ทดสอบแชต → revoke key เดิม | แชต AI ใช้ไม่ได้ระหว่างนั้นถ้า key ผิด (ไม่กระทบส่วนอื่น) |
| `CRON_SECRET` | ตั้งค่าใหม่ **ทั้งสองที่พร้อมกัน**: `supabase secrets set CRON_SECRET=<ใหม่>` และ `svc_secret_set('plk.cron.secret', '<ใหม่>')` | `plk_poll_shipments` อาจล้มสูงสุด 1 รอบ (2 ชั่วโมง) ให้ทำในเวลาเดียวกัน |
| `MIGRATION_SECRET` | หลัง migrate เสร็จ **ลบทิ้ง**: `supabase secrets unset MIGRATION_SECRET` ถ้าต้องใช้อีกให้สร้างใหม่ | ไม่มี |
| API key ตรวจสลิป (SlipOK/EasySlip) | สร้าง key ใหม่ที่ผู้ให้บริการ → ใส่ใหม่ในหน้า `admin/payment-settings` → ทดสอบ → revoke เดิม | การตรวจสลิปล้มชั่วคราว ระบบจะให้ `manual_review` / `UPSTREAM_ERROR` ไม่ตัดเงินผิด |
| API key ขนส่ง | เหมือนข้างบน ผ่าน `admin/shipping` | การติดตามพัสดุใช้แคชเดิมได้ชั่วคราว |
| `FCM_SERVICE_ACCOUNT` (V3) | สร้าง private key ใหม่ของ service account ใน Firebase/Google Cloud → `supabase secrets set FCM_SERVICE_ACCOUNT=…` (ตามขั้น 3.4b) → ส่งการแจ้งเตือนทดสอบ 1 รายการ → ลบ key เดิมใน Google Cloud (IAM → Service accounts → Keys) | การแจ้งเตือนหยุดชั่วคราวระหว่างตั้งค่า (แถวค้างเป็น `queued` และส่งต่อเมื่อมีค่าใหม่) ไม่กระทบคำสั่งซื้อ |
| DB password | Dashboard → Settings → Database → Reset password แล้วอัปเดตทุกที่ที่ใช้ connection string (รวม `pg_dump`) | ไม่กระทบแอป (แอปใช้ API key) |
| Upload keystore Android | ดู `RELEASE-ANDROID.md` (ไม่ใช่การหมุนปกติ) | — |

**หลักการ:** ค่าใหม่ต้องถูกตั้งก่อนลบค่าเดิม, บันทึกวันที่หมุนไว้, และไม่ใส่ค่าจริงลงในเอกสาร/ไฟล์ใน repo/แชต

---

## 10. นโยบายเวอร์ชันแอปและการอัปเดตผ่านสโตร์

**ไม่มี OTA อีกแล้ว** แอปไม่ใช้ `expo-updates`, ไม่มี `eas.json`, ไม่มี `runtimeVersion`, ไม่มี EAS Update การอัปเดตทุกครั้งต้องผ่าน Google Play เท่านั้น

**ระบบเช็กเวอร์ชันในแอป** (`plookpinto-frontend/src/lib/version.ts`, `AppUpdateGate.tsx`) อ่านตาราง `system_settings` แถว `id = 1` ด้วยคอลัมน์:

| คอลัมน์ | ความหมาย |
|---|---|
| `latest_version` | เวอร์ชันล่าสุดที่แนะนำ ถ้าแอปเก่ากว่านี้ แอปแสดงข้อความแนะนำให้อัปเดต (ปิดได้ต่อเวอร์ชัน) |
| `min_supported_version` | เวอร์ชันต่ำสุดที่ยังใช้งานได้ ถ้าต่ำกว่านี้แอปถูกบล็อก (บังคับอัปเดต) |
| `android_store_url` | ลิงก์ Play Store (ถ้าเว้นว่างแอปใช้ค่า default) |
| `update_message` | ข้อความภาษาไทยที่แสดง |

- ค่า `NULL` = ไม่บังคับและไม่แนะนำ (ค่าเริ่มต้นหลัง migration)
- เลขเวอร์ชันต้องตรงกับ `versionName` ใน `android/app/build.gradle` (ซึ่งแอปอ่านจากแพ็กเกจที่ติดตั้ง) และ `version` ใน `app.json` ดูรายละเอียดใน `RELEASE-ANDROID.md`

**ลำดับการตั้งค่าเวอร์ชันหลังปล่อยแอปใหม่**
1. ปล่อยแอปขึ้น Play Console (production) และรอให้ rollout ถึงผู้ใช้ส่วนใหญ่
2. ตั้ง `latest_version` (soft prompt)
3. ตั้ง `min_supported_version` **เฉพาะตอนถึงขั้น 7** เท่านั้น (ไม่ก่อน)

**นโยบายการดูแล:** รองรับเวอร์ชันล่าสุด 2 เวอร์ชัน (ปัจจุบัน + ก่อนหน้า 1) เวอร์ชันเก่ากว่านั้นให้บล็อกด้วย `min_supported_version`

**กฎความเข้ากันได้ของฐานข้อมูล (expand → contract):**
- เพิ่มคอลัมน์ใหม่แบบ nullable ได้เสมอ
- ห้าม rename/drop ตาราง คอลัมน์ หรือ RPC ที่แอปเวอร์ชันที่ยังไม่ถูกบล็อกใช้อยู่ จนกว่า `min_supported_version` จะตัดเวอร์ชันนั้นออกหมด
- เปลี่ยน behavior ของ RPC ที่กระทบ ให้สร้างชื่อใหม่ (เช่น `create_order_v2`) ไม่แก้ของเดิม

**Rollback แอป:** ใน Play Console กด "Halt rollout" หรือลด % rollout ของ track นั้น (Play ไม่มี rollback อัตโนมัติ ต้องอัปโหลด build เดิมที่มี `versionCode` สูงกว่าขึ้นไปใหม่)

---

## 11. Data dictionary (ตารางและฟังก์ชันสำคัญ)

ตัวอักษรท้ายชื่อ: **[ใหม่]** = สร้างใน V2, **[เดิม]** = มีอยู่แล้วและ V2 แก้ไข, **[เดิม/RLS รอบ cutover]** = มีอยู่แล้ว เปิด RLS ในขั้น 7

### 11.1 schema `public` — ผู้ใช้และการยืนยันตัวตน

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `users` [เดิม] | บัญชีผู้ใช้ในแอป | `id`, `username` (ไม่ซ้ำแบบ case-insensitive), `email`, `level` (`user`/`admin`), `status` (`active`/`suspended`) [ใหม่], `auth_user_id` → `auth.users` [ใหม่], `legacy_needs_email` [ใหม่], `email_verified_at`, `signup_bound_at` [ใหม่], `wallet_balance` (≥ 0), ที่อยู่ (`house_number`…`postal_code`), `password_hash` (legacy ห้ามเลือกจาก client; ลบจริงในขั้น 8) |
| `system_settings` [เดิม] | ค่าระบบ แถวเดียว `id = 1` | `is_maintenance_mode`, `allow_new_registrations`, `enable_cod`, `latest_version`/`min_supported_version`/`android_store_url`/`update_message` (นโยบายแอป), `image_limit_enabled`, `image_max_kb`, `image_max_dimension`, `image_jpeg_quality`, `payment_timeout_minutes`, `payment_grace_minutes`, `topup_min_amount`, `topup_max_amount`, `refund_window_days`, `ai_chat_enabled` [ใหม่], `max_upload_size` (เลิกใช้) |
| `audit_log` [ใหม่] | บันทึกการกระทำสำคัญ | `at`, `actor_user_id`, `actor_kind`, `action`, `entity_type`, `entity_id`, `ip`, `details` (ไม่มี secret) |
| `tickets` [เดิม/RLS รอบ cutover] | ตั๋วแจ้งปัญหา | ประเภท, หัวข้อ, ข้อความ, สถานะ (สร้างผ่าน `create_ticket_v2`) |
| `conversations`, `messages` [เดิม/RLS รอบ cutover] | แชตผู้ใช้กับแอดมิน | `sender_type` (`user`/`admin`), `is_read` |

### 11.2 สินค้า ร้านค้า และสต็อก

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `shops` [เดิม] | ร้านค้า | `id`, `user_id`, `shop_name`, `status` (`pending`/`approved`/`rejected`), `category`, `reason`, `age`, `member_count`, `id_card_url`/`selfie_url`/`farmer_registration_url` (legacy, ย้ายไปตาราง `shop_documents` แล้ว ลบจริงในขั้น 8), `updated_at` [ใหม่] |
| `shop_documents` [ใหม่] | เอกสารยืนยันตัวตนร้านค้า (private) | `shop_id`, `doc_type` (`id_card`/`selfie`/`farmer_registration`), `storage_path` (bucket `private-docs`), `legacy_public_url` (สำเนาเดิมบน `uploads` ลบในขั้น 8) |
| `products` [เดิม] | สินค้า | `id`, `shop_id` [ใหม่], `name`, `price`, `sale_price`, `stock` (≥ 0), `status` (`อนุมัติ`/`รออนุมัติ`/`ปฏิเสธ`), `sold`, `is_promoted`, `image_url`, `image_path` [ใหม่], `description` [ใหม่], `added_by` (ชื่อผู้ขาย สำหรับความเข้ากันได้) |
| `stock_movements` [ใหม่] | สมุดบันทึกการเปลี่ยนแปลงสต็อก (ทุกการเปลี่ยนสต็อกต้องผ่านที่นี่ผ่าน trigger) | `product_id`, `change_qty` (≠ 0), `balance_after`, `reason` (`initial`, `legacy_backfill`, `seller_adjust`, `admin_adjust`, `direct_edit`, `order_reserve`, `order_release`, `refund_restock`), `order_id`, `order_item_id`, `refund_request_id`, `actor_user_id`, `note` |
| `v_products_with_shop` [เดิม/แก้] | view สินค้าพร้อมชื่อร้าน (`security_invoker`) | ตามตารางข้างบน + `shop_name` |

**Invariant:** `sum(stock_movements.change_qty) = products.stock` ต่อ product (ตรวจด้วย query ขั้น 2)

### 11.3 คำสั่งซื้อ กระเป๋าเงิน และคืนเงิน

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `orders` [เดิม] | คำสั่งซื้อ | `id`, `order_no` (รูปแบบ `ORD<YYMMDD>-<6 หลัก>`), `user_id`, `status` (`awaiting_payment` → `paid` → `shipped` → `completed`; `cancelled`; `refunded`), `payment_method` (`wallet`/`promptpay`), `total_amount`, `refunded_amount`, `payment_due_at`, `paid_at`, `shipped_at`, `completed_at`, `cancelled_at`, `client_request_id` (กันกดซ้ำ), `updated_at` |
| `order_items` [เดิม] | รายการในคำสั่งซื้อ | `order_id`, `product_id`, `shop_id` [ใหม่], `qty`, `price`, `subtotal`, `refunded_qty` [ใหม่] |
| `wallet_transactions` [เดิม] | ประวัติกระเป๋าเงิน (เขียนผ่าน `app.wallet_apply` เท่านั้น) | `user_id`, `amount`, `type`, `balance_after`, `ref_type` (`order`/`refund`/`topup`/`admin`/`legacy`), `ref_id`, `actor_user_id` |
| `refund_requests` [ใหม่] | คำขอคืนเงิน | `id` (uuid), `order_id`, `user_id`, `status` (`pending`/`approved`/`rejected`/`cancelled`), `requested_amount`, `approved_amount`, `refund_method` (`wallet`/`manual_transfer`), `evidence_paths`, `restock_items`, `decided_by`, `decided_at`, `admin_note` |
| `promo_codes`, `home_banners`, `popular_products` [เดิม/RLS รอบ cutover] | โค้ดส่วนลด, แบนเนอร์, สินค้าแนะนำ | — |

### 11.4 การชำระเงิน (PromptPay และสลิป)

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `payment_settings` [ใหม่] | ค่าพร้อมเพย์และผู้ให้บริการตรวจสลิป (แถวเดียว `id = 1`) | `promptpay_enabled` (ค่าเริ่มต้น `false`), `promptpay_proxy_type` (`phone`/`national_id`/`ewallet`), `promptpay_proxy_value`, `receiver_name`, `receiver_account_last4` (array), `slip_provider` (`none`/`slipok`/`easyslip`), `slipok_branch_id`, `require_receiver_match`, `max_slip_attempts` |
| `payments` [ใหม่] | รายการชำระเงิน (ออเดอร์หรือเติมเงิน) | `id` (uuid), `purpose` (`order`/`wallet_topup`), `order_id`, `user_id`, `amount`, `status` (`pending`/`verifying`/`manual_review`/`paid`/`rejected`/`expired`/`cancelled`), `qr_payload`, `expires_at`, `paid_at`, `confirmed_by` (`slip_api`/`admin`), `confirmed_slip_id`, `slip_attempts` |
| `payment_slips` [ใหม่] | สลิปที่ผู้ใช้อัปโหลดและผลตรวจ | `id` (uuid), `payment_id`, `storage_path` (`private-docs`), `provider`, `trans_ref` (**ไม่ซ้ำ** ในผลที่รับแล้ว), `trans_at`, `amount`, `result` (`accepted`/`rejected`/`manual_review`/`late`/`error`), `reject_code`, `provider_response` (ถูกตัดข้อมูลเกินจำเป็นแล้ว) |

### 11.5 การจัดส่ง

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `carriers` [ใหม่] | ผู้ให้บริการขนส่ง (seed: `thailand_post`, `kerry`, `flash`, `jt`, `other`) | `code` (pk), `name_th`, `adapter` (`thailand_post`/`manual`), `is_enabled` (ค่าเริ่มต้น `false`), `tracking_url_template`, `settings` (jsonb ไม่มี secret), `poll_interval_minutes`, `sort_order` |
| `shipments` [ใหม่] | การจัดส่งต่อร้านต่อคำสั่งซื้อ | `order_id`, `shop_id` (null = แอดมิน/ออเดอร์เดิม), `carrier_code`, `tracking_no` (ไม่ซ้ำต่อ carrier), `status` (`pending`…`unknown`), `last_event_at`, `last_polled_at`, `delivered_at` |
| `shipment_events` [ใหม่] | ประวัติสถานะพัสดุ | `shipment_id`, `event_at`, `status`, `carrier_status_code`, `description`, `location`, `raw` |

### 11.6 AI chat

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `ai_settings` [ใหม่] | ค่าโมเดลและโควตา (แถวเดียว) | `model_id` (ค่าเริ่มต้น `claude-haiku-5-5`; check ให้เป็น `claude-haiku-5-5` หรือ `claude-sonnet-5-5` เท่านั้น), `max_tokens` (128–4096), `max_tool_rounds` (1–8), `daily_message_limit` (30), `per_minute_limit` (5), `history_messages` (12), `extra_system_prompt` |
| `ai_chat_sessions` [ใหม่] | ห้องแชตของผู้ใช้ | `id` (uuid), `user_id`, `title`, `last_message_at` |
| `ai_chat_messages` [ใหม่] | ข้อความ (เก็บเฉพาะข้อความ ไม่เก็บ tool traffic) | `session_id`, `role` (`user`/`assistant`), `content`, `product_ids`, `input_tokens`, `output_tokens` |
| `ai_usage_daily` [ใหม่] | การใช้งานรายวันต่อผู้ใช้ | `user_id`, `day`, `messages`, `input_tokens`, `output_tokens` |

### 11.7 ตารางเดิมที่แอปใช้ (ไม่มีการเปลี่ยนโครงสร้างสำคัญ)

`shop_members`, `shop_followers`, `shop_videos` (มีในแอป ไม่อยู่ใน dump เดิม) — ใช้ RLS ตามข้อ 12

### 11.8 schema `private` (ไม่เปิดผ่าน API ทุกกรณี)

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `auth_sessions_2fa` | session ที่ผ่านการยืนยัน OTP แล้ว (แหล่งความจริงของ "ยืนยันตัวตนแล้ว") | `session_id` (pk), `auth_user_id`, `method` (`login_otp`/`signup_otp`), `verified_at`, `ip`, `user_agent` |
| `auth_challenges` | ขั้นตอนการล็อกอิน/เพิ่มอีเมล (อายุ 10 นาที) | `id`, `auth_user_id`, `purpose` (`login`/`legacy_email`), `status`, `otp_sends`, `expires_at` |
| `rate_limits` | ตัวนับ rate limit | `bucket`, `window_start`, `count` (pk รวม) |
| `carrier_tokens` | แคช token ของขนส่ง | `carrier_code` (pk), `token`, `expires_at` |

### 11.9 ฟังก์ชันสำคัญ (ชื่อที่ต้องรู้)

- **helper:** `app.current_user_id()`, `app.is_admin()`, `app.current_shop_id()`, `app.my_shop_id_any()`, `app.owns_shop()`, `app.can_view_order()`, `app.session_id()`, `app.is_2fa_session()`, `app.wallet_apply()`, `app.write_audit()`
- **RPC สำหรับแอป (authenticated):** `get_my_profile`, `get_public_settings` (anon), `create_ticket_v2`, `submit_shop_application`, `get_my_shop`, `seller_adjust_stock`, `get_stock_movements`, `create_order_v2`, `cancel_my_order`, `confirm_order_received`, `get_order_detail`, `seller_list_orders`, `seller_dashboard_counts`, `request_refund`, `cancel_refund_request`, `seller_sales_summary`, `upsert_shipment`, `get_ai_settings`, `seller_list_followers` (รายชื่อผู้ติดตามร้านของตัวเอง), `seller_remove_follower(p_user_id)` (เจ้าของร้านลบผู้ติดตามออกจากร้านตัวเอง)
- **RPC แอดมิน:** `admin_set_user_status`, `admin_set_user_level`, `admin_adjust_wallet`, `admin_list_shop_applications`, `admin_review_shop`, `admin_cancel_order`, `admin_complete_order`, `admin_list_refunds`, `admin_decide_refund`, `admin_sales_summary`, `admin_list_payments`, `admin_resolve_payment`
- **service only (`service_role`, ห้ามให้ anon/authenticated เรียก):** `svc_*` เช่น `svc_expire_stale_orders`, `svc_mark_order_paid`, `svc_confirm_payment`, `svc_payment_*`, `svc_record_shipment_events`, `svc_secret_set/get/status/delete`, `svc_rate_limit_hit`, `svc_revoke_user_sessions`, `svc_ai_*`, `svc_write_audit`, `svc_resolve_login_identifier` (ค้นผู้ใช้จาก username/อีเมลแบบ exact match (case-insensitive) ให้ `auth-flow`)

---

### 11.10 V3 — เอกสารกฎหมายและความยินยอม

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `legal_documents` [ใหม่ V3] | เอกสารกฎหมายแบบเพิ่มได้อย่างเดียว (append-only) ฉบับปัจจุบันของแต่ละประเภทคือเวอร์ชันสูงสุด | `doc_type` (`terms` / `privacy` / `seller_mou`), `version` (ไม่ซ้ำคู่กับ `doc_type`), `title`, `content_md` (≤ 200 KB), `content_sha256`, `published_at`, `published_by` (NULL = seed) — trigger ห้าม UPDATE/DELETE |
| `user_consents` [ใหม่ V3] | หลักฐานการยอมรับเอกสารของผู้ใช้ (PDPA) เก็บไว้แม้ลบบัญชีแล้ว | `user_id`, `doc_type`, `version`, `content_sha256` (แฮชของข้อความที่ยอมรับ), `accepted_at`, `source` (`signup` / `reaccept` / `shop_apply` / `privacy_screen`), `ip` และ `user_agent` (เฉพาะทางที่ผ่าน Edge) |
| `shops` [เดิม + V3] | บันทึกการยอมรับ MOU ของร้าน | `mou_version`, `mou_accepted_at` |

- ฟังก์ชันภายใน: `app.current_legal_version`, `app.consents_ok`, `app.pending_consents`, `app.record_consents`
- RPC ของแอป: `get_current_legal_documents`, `get_legal_document`, `accept_legal_documents`, `get_my_consents`; ของแอดมิน: `admin_list_legal_versions`, `admin_publish_legal_document`
- service only: `svc_get_current_legal_versions`, `svc_record_consents`

### 11.11 V3 — การลบบัญชี

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `account_deletion_requests` [ใหม่ V3] | คำขอลบบัญชี (`pending` → `approved` / `rejected` / `cancelled`) | `id` (uuid), `user_id`, `auth_user_id`, `status`, `reason`, `blockers` (jsonb), `requested_at`, `decided_by`, `decided_at`, `admin_note`, `anonymized_at`, `cleanup_done_at` |
| `users` [เดิม + V3] | เพิ่ม `deleted_at`; `status` รับค่า `deleted` เพิ่ม | หลังอนุมัติ ระบบลบข้อมูลส่วนตัวใน `users` (ชื่อ, อีเมล, เบอร์, ที่อยู่, รูป) แต่คงแถวไว้เพื่อความสัมพันธ์ของข้อมูล |

- การเก็บไว้ (ไม่ลบ): `orders`, `payments`, `wallet_transactions`, `refund_requests`, `audit_log`, `user_consents` (ลบเฉพาะข้อมูลส่วนบุคคลภายในเอกสารเหล่านี้)
- เงื่อนไขที่ขัดขวางการลบ (`blockers`): ออเดอร์ที่ยังไม่จบ (`awaiting_payment`, `paid`, `ready_for_pickup`, `unclaimed`, `shipped`), คำขอคืนเงินที่ค้างอยู่, ร้านที่ `approved`/`pending`, และยอด wallet ที่ยังไม่เป็นศูนย์ตอนอนุมัติ (`WALLET_NOT_EMPTY`)
- RPC ของแอป: `request_account_deletion`, `cancel_account_deletion_request`, `get_my_deletion_request`; ของแอดมิน: `admin_list_deletion_requests`, `admin_process_deletion`
- service only: `svc_mark_deletion_cleanup_done` (ใช้โดย Edge `admin-account-cleanup`)

### 11.12 V3 — การรับสินค้า (pickup), คำสั่งซื้อ และการตั้งค่า

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `orders` [เดิม + V3 เพิ่มคอลัมน์] | รับเอง (`pickup`) หรือจัดส่ง (`shipping`) | `fulfillment_method` (ค่าเริ่มต้น `shipping`), `pickup_date`, `pickup_code` (4 หลัก ไม่ซ้ำต่อวันรับ), `ready_at`, `arrived_at`, `picked_up_at`, `unclaimed_at`, `handed_over_by`, `postponed_count`, `coupon_id`, `coupon_discount_amount` |
| `orders.status` [เดิม + V3] | สถานะใหม่ของการรับเอง | เพิ่ม `ready_for_pickup`, `picked_up` (สำเร็จของออเดอร์รับเอง), `unclaimed` (ไม่มารับ) — รวมเป็น 9 สถานะ (`awaiting_payment, paid, shipped, completed, cancelled, refunded, ready_for_pickup, picked_up, unclaimed`) |
| `orders.payment_method` [เดิม + V3] | เพิ่มค่า `free` (ยอดชำระเป็น 0) | |
| `pickup_events` [ใหม่ V3] | บันทึกเหตุการณ์ของการรับสินค้า เป็น log เพิ่มได้อย่างเดียว | `order_id`, `event` (`assigned`, `ready`, `arrived`, `picked_up`, `unclaimed`, `postponed`, `auto_postponed`, `admin_set`, `handover_failed`), `pickup_date`, `from_date`, `to_date`, `actor_user_id` (NULL = ระบบ), `reason` |
| `system_settings` [เดิม + V3] | เพิ่มคอลัมน์การรับสินค้า การคืนเงิน คูปอง และการหยุดรับออเดอร์ (ค่าอยู่ในข้อ 3.10 (b), (f)) | `pickup_enabled`, `shipping_enabled`, `order_cutoff_time`, `pickup_start_time`, `pickup_deadline_time`, `pickup_reminder_minutes`, `pickup_location_text`, `daily_order_cap`, `weekends_closed`, `pickup_max_advance_days`, `orders_paused`, `orders_paused_message`, `refund_window_hours`, `coupon_valid_days` — `refund_window_days` เลิกใช้ |
| `closed_dates` [ใหม่ V3] | วันที่ไม่เปิดรับสินค้า (วันหยุดโรงเรียน) | `closed_date` (pk), `reason`, `created_by` |

- ฟังก์ชันภายใน: `app.next_pickup_slot`, `app.assign_pickup_slot` (ล็อกด้วย advisory lock), `app.gen_pickup_code`, `app.is_open_day`, `app.bkk_today`, `app.bkk_now_time`
- RPC ของแอป: `preview_pickup_date` (ประมาณการ ไม่ผูกมัด), `create_order_v2`, `mark_order_arrived`, `list_closed_dates`, `list_my_coupons`
- RPC ของเจ้าหน้าที่ (`staff_*`): `staff_list_pickup_orders`, `staff_pack_list`, `staff_mark_ready`, `staff_handover_order`, `staff_mark_unclaimed`, `staff_postpone_order`
- RPC ของแอดมิน: `admin_set_pickup_date`, `admin_set_closed_date`, `admin_remove_closed_date`, `admin_set_user_level`
- service only: `svc_mark_order_paid` (กำหนดวันรับตอนยืนยันการชำระ), `svc_close_pickup_day`, `svc_enqueue_pickup_reminders`, `svc_expire_stale_orders`

### 11.13 V3 — การตรวจรับสินค้า (QC)

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `qc_criteria` [ใหม่ V3] | เกณฑ์ตรวจรับสินค้าแยกตามหมวด | `category`, `title`, `description`, `example_image_url`, `sort_order`, `is_active` |
| `qc_records` [ใหม่ V3] | บันทึกการตรวจรับแต่ละครั้งต่อสินค้า | `product_id`, `shop_id`, `accepted_qty`, `rejected_qty`, `reason` (`bruised`, `rotten`, `wrong_spec`, `short_weight`, `bad_temperature`, `packaging`, `expired`, `other`), `photo_paths` (1–5 รูปเมื่อมีการตีกลับ), `stock_deducted`, `shortfall_qty`, `shortfall_ack_at`, `shortfall_ack_by`, `recorded_by` |
| `stock_movements` [เดิม + V3] | เพิ่มเหตุผล `qc_reject` (ตัดสต็อกตามจำนวนที่ตีกลับ ไม่เกินสต็อกคงเหลือ) | ส่วนที่เกินเก็บเป็น `shortfall_qty` ให้แอดมินตรวจ |

- รูปถ่าย QC เก็บใน `private-docs` ที่ `<auth.uid()>/qc/`
- RPC: `list_qc_criteria`, `admin_upsert_qc_criteria`, `staff_record_qc`, `staff_list_qc_records`, `admin_list_qc_records`, `admin_ack_qc_shortfall`, `admin_qc_shop_stats`

### 11.14 V3 — การแจ้งเตือน (push)

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `push_tokens` [ใหม่ V3] | โทเค็น FCM ของอุปกรณ์ (Android ในรอบนี้) ต่อผู้ใช้ | `user_id`, `token` (ไม่ซ้ำ), `platform` (`android` / `ios`), `last_seen_at` — เขียนผ่าน RPC เท่านั้น |
| `notification_outbox` [ใหม่ V3] | คิวการแจ้งเตือนที่ `push-dispatch` จะส่งจริง | `user_id`, `kind` (`payment_confirmed`, `order_ready`, `pickup_reminder`, `pickup_postponed`, `refund_decided`, `shipment_update`, `coupon_issued`), `title`, `body` (ไม่มีรหัสรับของหรือยอดเงิน), `data` (jsonb ค่าเป็นข้อความทั้งหมด), `status` (`queued`, `sending`, `sent`, `failed`, `skipped`), `attempts`, `next_attempt_at`, `dedupe_key` |

- RPC ของแอป: `register_push_token`, `unregister_push_token`
- service only: `svc_outbox_claim`, `svc_outbox_report`, `svc_outbox_cleanup`
- trigger บน `shipments` เพิ่มคิวแจ้งเตือนเมื่อพัสดุเปลี่ยนสถานะ

### 11.15 V3 — คูปอง

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `coupons` [ใหม่ V3] | คูปองจากการคืนเงิน/ชดเชย ใช้ได้ครั้งเดียวต่อออเดอร์ | `id` (uuid), `code` (ไม่ซ้ำโดยไม่สนตัวพิมพ์), `owner_user_id`, `amount` (> 0, ≤ 100,000), `expires_at`, `used_order_id`, `used_at`, `issued_by` (NULL = ระบบ), `refund_request_id`, `voided_at`, `void_reason` |
| `refund_requests` [เดิม + V3] | `refund_method` เพิ่มค่า `coupon` | `wallet`, `manual_transfer`, `coupon` |

- มูลค่าคูปองที่เกินยอดที่ต้องชำระจะหมดไป (ไม่ทอนเป็นเงินสด)
- ฟังก์ชันภายใน: `app.issue_coupon`, `app.release_coupon` (คืนคูปองเมื่อออเดอร์ที่ยังไม่ชำระถูกยกเลิก — คูปองจากออเดอร์ที่จ่ายแล้วและถูกคืนเงินจะไม่คืน)
- RPC ของแอดมิน: `admin_issue_coupon`, `admin_list_coupons`, `admin_void_coupon`, `admin_decide_refund`

### 11.16 V3 — กระทบยอดรายวันและ KRI

| ตาราง | วัตถุประสงค์ | คอลัมน์สำคัญ |
|---|---|---|
| `payment_reconciliations` [ใหม่ V3] | กระทบยอดรายวัน: ยอดในระบบ (การชำระเงินสำเร็จตามวันที่ยืนยันตามเวลาไทย) เทียบกับยอดเงินเข้าที่แอดมินกรอกจาก statement | `recon_date` (ไม่ซ้ำ), `system_total`, `system_count`, `bank_total`, `diff` (= bank − system), `note`, `recorded_by` |

- ยอดกระทบ **ไม่รวม** การชำระด้วยกระเป๋าเงิน (wallet) เพราะเป็นการโอนภายในระบบ
- RPC: `admin_get_daily_payments`, `admin_save_reconciliation`, `admin_list_reconciliations`, `admin_kri_dashboard`
- นิยาม KRI: เวลาส่งมอบ = `picked_up_at − arrived_at` (เป้าหมาย ≤ 120 วินาที, เฉพาะออเดอร์ที่มี `arrived_at`); อัตราไม่รับ = `unclaimed` ÷ (`picked_up` + `unclaimed`) ต่อวันรับ (เป้าหมาย < 5%); อัตราตีกลับ QC = Σ`rejected` ÷ Σ(`accepted` + `rejected`)

## 12. RLS สรุป (หลังขั้น 7)

ย่อจาก `DESIGN-V2.md` ข้อ D — **S** = อ่าน, **I** = เพิ่ม, **U** = แก้, **D** = ลบ, **–** = ไม่มีสิทธิ์โดยตรง (ผ่าน RPC หรือ Edge เท่านั้น)

| ตาราง | anon | ผู้ซื้อ (ที่ยืนยันแล้ว) | ผู้ขาย (ร้านอนุมัติ) | แอดมิน | service |
|---|---|---|---|---|---|
| `users` | – | S/U เฉพาะแถวตัวเอง และเฉพาะคอลัมน์ชื่อ/เบอร์/ที่อยู่/รูป | – | S ทั้งหมด | ทั้งหมด |
| `shops` | S เฉพาะร้านอนุมัติ (คอลัมน์สาธารณะ) | S ร้านอนุมัติ + ของตัวเอง | U ร้านตัวเอง (คอลัมน์ที่กำหนด) | S/U ทั้งหมด | ทั้งหมด |
| `shop_documents` | – | – | S ของร้านตัวเอง | S | ทั้งหมด |
| `products` | S เฉพาะ `อนุมัติ` | เหมือน anon | S/I/U ของตัวเอง (คอลัมน์ที่กำหนด, trigger คุม status) | S/U/D ทั้งหมด | ทั้งหมด |
| `stock_movements` | – | – | S ของตัวเอง | S | ทั้งหมด |
| `orders` | – | S ของตัวเอง | ผ่าน RPC | S ทั้งหมด | ทั้งหมด |
| `order_items` | – | S ของตัวเอง | S เฉพาะแถวร้านตัวเอง | S | ทั้งหมด |
| `wallet_transactions` | – | S ของตัวเอง | – | S | ทั้งหมด |
| `refund_requests` | – | S ของตัวเอง (I/U ผ่าน RPC) | S ที่เกี่ยวกับสินค้าตัวเอง (อ่านอย่างเดียว) | S (U ผ่าน RPC) | ทั้งหมด |
| `payment_settings` | – | – | – | S (แก้ผ่าน Edge) | ทั้งหมด |
| `payments`, `payment_slips` | – | S ของตัวเอง | – | S | ทั้งหมด |
| `carriers` | S เฉพาะ `is_enabled` และคอลัมน์สาธารณะ | เหมือน anon | เหมือน anon | S ทั้งหมด | ทั้งหมด |
| `shipments`, `shipment_events` | – | S ของคำสั่งซื้อตัวเอง | S ของร้านตัวเอง | S | ทั้งหมด |
| `system_settings` | S | S | S | S/U | ทั้งหมด |
| `ai_settings` | – | – | – | S/U | ทั้งหมด |
| `ai_chat_sessions`, `ai_chat_messages` | – | S/D ของตัวเอง | – | ไม่มี (ความเป็นส่วนตัว) | ทั้งหมด |
| `ai_usage_daily` | – | S ของตัวเอง | – | S | ทั้งหมด |
| `audit_log` | – | – | – | S | ทั้งหมด |
| `users`, `tickets`, `conversations`, `messages`, `promo_codes`, `home_banners`, `popular_products`, `shop_members`, `shop_followers`, `shop_videos` | ดูคอลัมน์ "ตามสเปก" ใน `DESIGN-V2.md` ข้อ D | | | | |
| schema `private` | ไม่มีสิทธิ์ | | | | ผ่าน definer/service |

**Storage**
- `product-images`, `public-media`: อ่านได้ทุกคน, เขียนได้เฉพาะโฟลเดอร์ `<auth.uid()>/`, แอดมินทุกที่
- `private-docs`: อ่านได้เฉพาะเจ้าของโฟลเดอร์หรือแอดมิน **และต้องเป็นเซสชันที่ผ่าน 2FA** (ตั้งแต่ `20261010001100`), เขียนเฉพาะโฟลเดอร์ตัวเอง, ลบได้เฉพาะแอดมิน, ไม่ public (ใช้ signed URL 300 วินาที)
- `uploads` (เดิม, public): หลังขั้น 7 ปิดการเขียนจาก anon/authenticated แล้ว อ่านได้อย่างเดียวจนถึงขั้น 8

**การเสริมความปลอดภัยใน migration `20261010001100_security_hardening` และโค้ดที่เกี่ยวข้อง**
- การ login ค้นผู้ใช้ผ่าน `svc_resolve_login_identifier` แบบ exact match เท่านั้น ปิดการ inject ตัวกรองจาก identifier ดิบ (เดิม filter injection ใน `auth-flow`)
- Edge Function ตรวจรูปแบบ `identifier` ก่อนส่งเข้า RPC (`supabase/functions/auth-flow/index.ts`)
- Rate limit ของ endpoint ที่เกี่ยวกับ auth (login, recover, OTP) เป็น **fail-closed**: ถ้า rate limiter ล่ม ให้บล็อกไว้ก่อน (`_shared/ratelimit.ts`, `opts.failClosed = true`) ส่วน endpoint ทั่วไปเป็น fail-open
- เปรียบเทียบ secret (เช่น cron secret, migration secret) ด้วย `timingSafeEqual` แบบ constant-time (`_shared/http.ts`)
- `app.wallet_apply`, `app.apply_refund`, `app.write_audit` (SECURITY DEFINER) ถูก revoke EXECUTE จาก `public`/`anon`/`authenticated` ตรวจด้วย query ข้อ 10 ในการตรวจสอบหลัง expand (ขั้น 2)

---

### 12.1 RLS ของตาราง V3 (ตารางใหม่)

ย่อจาก `supabase/DESIGN-V3.md` ข้อ B.13 — ตารางเหล่านี้เปิด RLS ตั้งแต่ไฟล์ที่สร้างตาราง (ไม่ต้องรอขั้น 7) ทุกการเขียนผ่าน RPC หรือ service เท่านั้นยกเว้นที่ระบุ

| ตาราง | anon | ผู้ใช้ที่ยืนยันแล้ว | staff | แอดมิน |
|---|---|---|---|---|
| `legal_documents` | – | RPC เท่านั้น | RPC เท่านั้น | S + RPC |
| `user_consents` | – | S ของตัวเอง | S ของตัวเอง | S ทั้งหมด |
| `account_deletion_requests` | – | S ของตัวเอง | S ของตัวเอง | S ทั้งหมด |
| `closed_dates` | S | S | S | S (เขียนผ่าน RPC) |
| `push_tokens` | – | RPC เท่านั้น | RPC เท่านั้น | – |
| `notification_outbox` | – | S ของตัวเอง | S ของตัวเอง | S ทั้งหมด |
| `coupons` | – | S ของตัวเอง | S ของตัวเอง | S ทั้งหมด (เขียนผ่าน RPC) |
| `pickup_events` | – | – | RPC เท่านั้น | S |
| `qc_criteria` | – | S เฉพาะที่ `is_active` | S เฉพาะที่ `is_active` | S + RPC |
| `qc_records` | – | S เฉพาะแถวของร้านตัวเอง (ผู้ขาย) | RPC เท่านั้น | S |
| `payment_reconciliations` | – | – | – | S (เขียนผ่าน RPC) |

- Storage: `private-docs/<auth.uid()>/qc/` — เจ้าหน้าที่อัปโหลดรูป QC ได้เฉพาะในโฟลเดอร์ของตัวเอง
- service_role เรียก `svc_*` ได้ทั้งหมด ห้ามให้ anon/authenticated เรียก `svc_*` (มี test ตรวจใน `smoke_v3_12_security.sql`)

## 13. VERIFY / risk list (ยังไม่เคยยืนยันกับระบบจริง)

รายการทั้งหมดนี้ต้องตรวจก่อน go-live หรือก่อนขั้นที่ระบุ ถ้าผลไม่ตรง ให้แก้ที่จุดนั้น (ระบุไฟล์ไว้ให้)

### 13.1 Supabase Auth (GoTrue)
- [ ] JWT มี claim `session_id` และ `amr` ตามรูปแบบที่โค้ดคาดหวัง (`amr: [{method:'otp', timestamp}]`) — `supabase/functions/auth-flow/index.ts` (บรรทัด ~87, ~203, ~524) และ `app.session_id()`
- [ ] `auth.admin.createUser({ password_hash })` รับ bcrypt และ prefix `$2b$`/`$2a$` (โค้ดแปลง `$2y$` → `$2b$`) — `admin-migrate/index.ts`, ทางสำรอง `supabase/manual/legacy_auth_import.sql`
- [ ] GoTrue ยอมรับโดเมน `users.plookpinto.invalid` (ทางเลือก `legacy.plookpinto.local`)
- [ ] `updateUserById(id, {email, email_confirm:true})` เปลี่ยนอีเมลโดยไม่ส่งเมลยืนยัน
- [ ] ข้อความ error "Email not confirmed" ที่ GoTrue ส่งกลับ ใช้แยกจากรหัสผิดได้ — `auth-flow/index.ts` (บรรทัด ~288)
- [ ] สิทธิ์ของฟังก์ชัน `SECURITY DEFINER` ในการลบแถว `auth.sessions` (การเพิกถอน session เมื่อระงับผู้ใช้/รีเซ็ตรหัส) — `foundation` (บรรทัด ~715)
- [ ] `verifyOtp` ใช้ `type:'email'` ได้ หรือ fallback `type:'signup'` สำหรับการยืนยันอีเมลตอนสมัคร
- [ ] `auth.users` trigger (`on_auth_user_created`, `on_auth_user_updated`) ทำงานกับ GoTrue เวอร์ชันของโปรเจกต์
- [ ] `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` (ระบบ API key ใหม่) ถูก inject ให้ Edge — `_shared/clients.ts` และ `auth-flow/index.ts` รองรับทั้งชื่อใหม่และเก่า

### 13.2 Vault และ secret
- [ ] ลายเซ็น `vault.create_secret` / `vault.update_secret` / `vault.decrypted_secrets` ตรงกับเวอร์ชันของโปรเจกต์ — `foundation` (บรรทัด ~595)
- [ ] `svc_secret_set` เรียกได้จาก SQL Editor (role `postgres`) หรือต้องใช้ `vault.create_secret` ตรง ๆ (ข้อ 3.3)
- [ ] Vault เปิดใช้งานโดยปริยายบนโปรเจกต์ hosted (VERIFY)

### 13.3 Extensions และงานตามเวลา
- [ ] `pg_cron`, `pg_net`, `supabase_vault`, `pg_trgm`, `pgcrypto` เปิดได้บนแพ็กเกจปัจจุบัน
- [ ] `net.http_post` จาก pg_cron ไปยัง Edge Function ทำงานได้จริง และส่ง header ตามที่กำหนด
- [ ] PostgreSQL ≥ 15 สำหรับ `UNIQUE NULLS NOT DISTINCT` ใน `shipments` — `20261010000700_shipping.sql` (บรรทัด ~95) ถ้าต่ำกว่านี้ต้องเปลี่ยนเป็น unique index บน `coalesce(shop_id, 0)`
- [ ] `pg_trgm` อยู่ใน search_path ที่ `svc_ai_search_products` ใช้ — `20261010000800_ai_chat.sql` (บรรทัด ~249)

### 13.4 ข้อมูลเดิมและ schema เดิม (ความเสี่ยงสูง)
- [ ] `products.sale_price` มีอยู่จริงในฐานข้อมูล production (แอปใช้แต่ dump เดิมไม่มี) — `catalog_stock` (บรรทัด ~166)
- [ ] `orders.order_no` ไม่ซ้ำในข้อมูลเดิม ถ้าซ้ำ unique index จะสร้างไม่สำเร็จ — `orders_wallet_refunds` (บรรทัด ~145) ต้องแก้ข้อมูลก่อน (รายงานเป็น VERIFY ไม่แก้อัตโนมัติ)
- [ ] `legacy create_order` หักเงิน wallet เสมอ (สมมติฐานของการ map `payment_method='wallet'` ให้ออเดอร์เดิม) — `orders_wallet_refunds` (บรรทัด ~58)
- [ ] โครงสร้าง `wallet_transactions` เดิมตรงกับคอลัมน์ที่ไฟล์คาด — `orders_wallet_refunds` (บรรทัด ~296)
- [ ] คอลัมน์ `shops.selfie_url`, `address`, `age`, `member_count`, ตาราง `shop_members`/`shop_followers`/`shop_videos` มีอยู่จริงตามที่แอปใช้ ก่อนรัน cutover ให้ export schema จริง (`pg_dump --schema-only`) แล้วเก็บไว้ใน repo หรือที่ปลอดภัย
- [ ] คอลัมน์ `market_commission_rate`, `require_shop_verification`, `auto_approve_products` ที่ migration 0500 เพิ่มให้ ไม่ชนกับของเดิม
- [ ] legacy `create_order` ของแอปเก่ายังทำงานได้หลังขั้น 2 (การเขียนสต็อกของมันจะถูกบันทึกเป็น `direct_edit` ใน ledger ซึ่งยอมรับได้)

### 13.5 Storage
- [ ] `app.apply_image_limit` มีสิทธิ์อัปเดต `storage.buckets.file_size_limit` (ถ้าไม่ได้ จะเป็นแค่ WARNING ต้องปรับผ่าน Storage API)
- [ ] รูปแบบ URL สาธารณะของ bucket `uploads` ที่ `admin-migrate documents` ใช้แยก path (คาดว่า `.../storage/v1/object/public/uploads/<path>`)
- [ ] ขนาดไฟล์และ MIME ที่กำหนดในแต่ละ bucket ถูกบังคับจริงโดย Storage

### 13.6 ผู้ให้บริการภายนอก
- [ ] **SlipOK:** base URL และ path `https://api.slipok.com/api/line/apikey/{branchId}`, header `x-authorization`, field `files` หรือ `file`, รหัส error `1010`/`1011`/`1012`/`1013`, โครงสร้างผลลัพธ์, และการปกปิดเลขบัญชี — `_shared/slip/slipok.ts`
- [ ] **EasySlip:** URL `https://developer.easyslip.com/api/v1/verify`, header `Authorization: Bearer`, field `file`, รหัส `duplicate_slip`/`invalid_image`/`slip_not_found`, โครงสร้างผลลัพธ์ — `_shared/slip/easyslip.ts`
- [ ] **ไปรษณีย์ไทย:** endpoint token/track, รูปแบบ `expire`, รหัสสถานะ (`101`–`501`), ปี พ.ศ. ในวันที่ (ลบ 543 เมื่อปี > 2400), จำนวน barcode ต่อคำขอ ≤ 100 — `_shared/carriers/thailandpost.ts`
- [ ] **PromptPay payload:** ค่า CRC และ byte layout ตรงกับแอปธนาคารจริง **สแกน QR ที่สร้างจริงด้วยแอปธนาคารก่อนเปิดใช้** — `_shared/promptpay.ts`, `promptpay.test.ts`
- [ ] **Anthropic SDK:** `npm:@anthropic-ai/sdk` ยังไม่ถูก pin เวอร์ชัน (ควร pin) และพารามิเตอร์ `output_config`, `betas`, `fallbacks` ตรงกับ SDK ที่ deploy จริง — `_shared/anthropic.ts` (บรรทัด ~21, ~168) ทดสอบด้วย `ai-chat` ที่โมเดลทั้งสองก่อนเปิดใช้
- [ ] `supabase-js` ใน `_shared/deps.ts` ปัจจุบันปักที่ `2.45.4` ขณะที่แอปใช้ `^2.112.4` ตรวจความเข้ากันได้ของ RPC/ข้อผิดพลาด

### 13.7 การตั้งค่าและความปลอดภัยของ repo
- [ ] **ไฟล์ dump ฐานข้อมูลยังถูก track ใน git:** `plookpinto_db_backup_20260830_0757.sql` ที่รากโปรเจกต์ (มีข้อมูลผู้ใช้) ต้องลบออกจาก index และ history (เช่น `git filter-repo`) และหมุนรหัสฐานข้อมูล
- [ ] `plookpinto-backend/.env` (ถ้ายังอยู่ใน history) ต้องหมุน credential และลบออกจาก history
- [ ] ไฟล์ `supabase/tests/pglite/01_legacy_public.sql` มี seed จาก dump เดิม ตรวจว่าไม่มีข้อมูลส่วนตัวจริงก่อน push
- [ ] `.gitignore` ของ root ยังไม่ครอบคลุม `*.keystore` (มีแค่ `*.jks`/`*.p12`) อ่าน `RELEASE-ANDROID.md`
- [ ] `supabase/config.toml` ปัจจุบันระบุ `project_id` ของ production (สำหรับ staging ให้ระวังตอน deploy)

### 13.8 การทดสอบที่ยังไม่ได้ทำ
- PGlite harness (`supabase/tests/README.md`) ผ่านการรัน migration ทั้งหมดตามลำดับ (และรันซ้ำเพื่อตรวจ idempotency) และ smoke test แล้ว แต่ **ไม่ได้** ทดสอบ GoTrue, Storage จริง, Vault จริง, pg_cron/pg_net จริง หรือ API ภายนอกใด ๆ
- `deno check` / `deno test` ของ Edge Functions ต้องรันเองบนเครื่องของ Peak4567 หรือ CI (ดูคำสั่งใน `supabase/tests/README.md`)

---

### 13.9 VERIFY ของ V3 (จาก `supabase/DESIGN-V3.md` ข้อ I — ตรวจก่อนเปิดรับจริง)

1. **`ALTER TYPE … ADD VALUE`** ต้องรันเดี่ยวและ commit ก่อนไฟล์อื่น (ขั้น 2.13.1) — ยืนยันบน SQL Editor จริงด้วย `select enum_range(null::public.user_level);` (บน PGlite ผ่านแล้ว)
2. **เนื้อหากฎหมาย** (เจ้าของโครงการ / ที่ปรึกษากฎหมายของโรงเรียน ไม่ใช่งานวิศวกรรม): ข้อความของ `terms` และ `privacy` ฉบับร่าง; ระยะเวลาเก็บรักษาข้อมูลออเดอร์ สลิป audit และหลักฐานความยินยอม เทียบกับสิทธิ์ขอให้ลบข้อมูลตาม PDPA; การเก็บ IP และ user agent ใน `user_consents`; ความรับผิดหากลูกค้าป่วยหลังรับประทานสินค้าที่ซื้อ (คำถามเปิดในแผนต้นทาง ตอนนี้เป็น placeholder ในร่างข้อกำหนด); การยินยอมของผู้ปกครองสำหรับนักเรียนที่เป็น staff; **MOU ฉบับจริง** ทั้งหมดนี้ต้องแก้ก่อนเปิดรับจริง
   - Google Play กำหนดให้มีช่องทางขอลบบัญชี**นอกแอป** (หน้าเว็บหรืออีเมล) ที่ประกาศใน Data safety — การลบในแอปอย่างเดียวอาจไม่พอ (VERIFY)
3. **การลบบัญชี:** SQL แตะตารางเก่าที่ชื่อคอลัมน์อาจต่างจาก dump เดิม (`conversations`, `messages`, `tickets`, `shop_followers`, `ai_chat_sessions`, `payment_slips`) ทุกคำสั่งมี guard แล้ว แต่ต้องทดสอบบน staging การลบ `auth.users` ทำโดย Edge `admin-account-cleanup` ไม่ใช่ SQL
4. **Push:** endpoint FCM HTTP v1 และขั้นตอน OAuth JWT (ดู `supabase/DESIGN-V3.md` ข้อ D.2) และรหัส error ของ FCM; Android ต้องมี `google-services.json` และ build native ใหม่ (ดู `RELEASE-ANDROID.md` ข้อ 2.2); สิทธิ์ `POST_NOTIFICATIONS` (Android 13 ขึ้นไป) ต้องขอผ่าน runtime permission; `getDevicePushTokenAsync()` คืน FCM token บน Android เท่านั้น (iOS/APNs อยู่นอกขอบเขตรอบนี้); Expo Go และเว็บรับ push ระยะไกลไม่ได้; ชื่อฟิลด์ `NotificationBehavior` ของ SDK 56 (`shouldShowBanner`, `shouldShowList`)
5. **pg_cron ทำงานเป็น UTC** และตารางเวลา `* * * * *` (ทุกนาที) ต้องใช้ได้กับแพ็กเกจของโปรเจกต์; `pg_net` จาก cron ไปยัง `push-dispatch` ใช้ Vault เดิม `plk.project_url` / `plk.cron.secret`
6. **expo-document-picker บน Android:** ไฟล์ `.md` มักมี MIME เป็น `application/octet-stream` (จึงใช้ `*/*` และตรวจนามสกุลเอง); URI จาก `copyToCacheDirectory: true` ต้องอ่านได้ด้วย `expo-file-system/legacy`; จัดการ UTF-8 BOM; ทดสอบเอกสารขนาด 200 KB บนเครื่อง Android รุ่นเก่า (การแสดงผลด้วย `MarkdownView`)
7. **เวลาตัดรอบ:** ใช้เวลายืนยันการชำระเงิน (`payments.paid_at`) ไม่ใช่เวลาโอนในสลิป สลิปที่แอดมินอนุมัติหลัง 20:00 จะถูกนับเป็นวันถัดไป ต้องยืนยันกับโรงเรียนหรือเปลี่ยนไปใช้ `payment_slips.trans_at` ใน `svc_mark_order_paid`; จำกัดออเดอร์นับเป็นออเดอร์ ไม่ใช่จำนวนชิ้น; การเลื่อนวันเต็มเกิดขึ้นเงียบ ๆ (ผู้ซื้อเห็นวันรับสุดท้ายหลังชำระ) ต้องยืนยัน UX กับโรงเรียน
8. **สต็อกและ QC:** `stock` คือจำนวนที่ขายได้ (หักการจองแล้ว) การตีกลับที่เกินสต็อกจะเกิด shortfall ให้แอดมินตาม ต้องยืนยันว่าผู้ขายไม่คาดว่าการรับของจะเพิ่มสต็อกอัตโนมัติ
9. **ความเป็นส่วนตัวของ staff:** นักเรียน staff เห็นชื่อ-นามสกุลผู้ซื้อและรายการสินค้าของทุกออเดอร์รับสินค้า ต้องยืนยันกับโรงเรียนและนโยบายความเป็นส่วนตัว (ส่วน 4 และ 9 ของร่าง); staff ไม่เห็นเบอร์โทรหรือที่อยู่
10. **คูปองและการบัญชี:** มูลค่าที่เกินยอดที่ต้องชำระจะหายไป และการคืนเงินเป็นคูปองไม่อยู่ในรายงาน `payments` หรือ wallet (หนี้สินคูปองต้องบันทึกเอง); การกระทบยอดเทียบเฉพาะเงินเข้าบัญชีกับ `payments`
11. **Soft launch checklist** (ทำบน staging ก่อน แล้ว production): ตั้ง `daily_order_cap` = 30; จ่ายก่อนและหลัง 20:00 และในวันศุกร์ ได้วันรับตามที่คาดไว้; เจ้าหน้าที่กด "พร้อมรับ" → push เข้าเครื่อง Android จริง; ผู้ปกครองกด "ถึงแล้ว" → รายการของเจ้าหน้าที่แสดง badge → ส่งมอบด้วยรหัส → KRI มีเวลาส่งมอบ; ไม่มารับ → หลัง 17:30 เป็น `unclaimed`; ตีกลับสินค้าพร้อมรูป → สต็อกลดและรายงานแสดงรูป; คืนเงินเป็นคูปอง → ใช้ได้ครั้งเดียวตอน checkout; กระทบยอดของวันนั้นและบันทึกแล้ว; ขอลบบัญชี → อนุมัติ → เข้าสู่ระบบไม่ได้
12. รายการ VERIFY ของ V2 ในข้อ 13.1–13.8 ยังค้างเหมือนเดิม
13. **ลำดับ deploy แอป V3 กับ `auth-flow` และ M2:** ผู้ใช้เดิมยังไม่มีความยินยอม และ `auth-flow` ใหม่ต้องได้รับเวอร์ชันเอกสาร ต้องทดสอบบน staging ด้วยแอป V2 เดิมว่าสมัคร/สั่งซื้อ/ล็อกอินเป็นอย่างไร (ดูขั้น 2.13) และยืนยันว่าแอป V3 ได้ผ่านก่อนเปิดให้ผู้ใช้จริง
14. **`FCM_SERVICE_ACCOUNT` ผ่าน `supabase secrets set --env-file`** (กรณี PowerShell) ว่า CLI รับค่า JSON ที่มี `"` และ `\n` ถูกต้อง โดยตรวจด้วยการส่ง push ทดสอบจริง (ขั้น 3.4b และ 3.10 (g))
15. **กรอบเวลาการตอบคำขอลบบัญชี** (มีผลต่อกฎหมาย): ระบบไม่ได้บังคับเวลาตอบกลับ ต้องกำหนดกรอบกับที่ปรึกษากฎหมาย
16. **Android build และ prebuild:** `android/` ถูก commit แล้ว และยังไม่ได้ยืนยันว่าต้องรัน `expo prebuild` เพื่อนำ `google-services.json` และ plugin เข้าไป (ดู `RELEASE-ANDROID.md` ข้อ 2.2) บันทึกผลไว้ในรายการนี้เมื่อทำแล้ว

---

## 14. Go-live checklist

**ก่อนขั้น 1 (production)**
- [ ] staging ผ่านขั้น 1–8 ครบและผ่าน flow ข้อ 14 ที่สำคัญ
- [ ] backup production แล้ว (ข้อ 7) เก็บนอก repo
- [ ] ข้อ 13.4 ข้อที่เกี่ยวกับ schema เดิม ตรวจแล้ว (โดยเฉพาะ `sale_price`, `order_no`)
- [ ] รายการ VERIFY ที่เกี่ยวกับ Auth (13.1) ทดสอบแล้วบน staging

**ก่อนขั้น 4 (Auth)**
- [ ] Email template ภาษาไทยและ SMTP จริงตั้งแล้ว
- [ ] ทดสอบ register → OTP ได้จริงด้วยอีเมลของทีม

**ก่อนขั้น 5 (migrate)**
- [ ] `MIGRATION_SECRET` ตั้งแล้ว และจะลบหลังเสร็จ
- [ ] dry run ผ่าน และตรวจรายการ `skipped` แล้ว

**ก่อนขั้น 6 (ปล่อยแอป)**
- [ ] หลัง deploy server ทำ post-deploy checklist ใน 3.9 ครบทุกข้อ (ก่อน merge PR)
- [ ] ทดสอบ flow บน Internal testing: สมัคร, OTP, ล็อกอินด้วย username และอีเมล, ลืมรหัส, ผู้ใช้เก่าที่ต้องเพิ่มอีเมล
- [ ] ทดสอบซื้อด้วย wallet, ซื้อด้วย PromptPay (QR สแกนด้วยแอปธนาคารจริง ยอดตรงกัน), ยืนยันสลิป, คืนเงิน, ติดตามพัสดุ
- [ ] `ai_chat_enabled` ยังเป็น `false`

**ก่อนขั้น 7 (cutover)**
- [ ] เงื่อนไขครบตามข้อ 3 ขั้น 7
- [ ] `admin-migrate users` รอบสุดท้ายแล้ว
- [ ] backup แล้วในวันนั้น

**หลังขั้น 7**
- [ ] smoke test จาก publishable key (ข้อ 3 ขั้น 7 "ทดสอบจากภายนอก")
- [ ] ตรวจ `audit_log` และ Edge logs ชั่วโมงแรก
- [ ] ลบ `MIGRATION_SECRET`
- [ ] ตั้ง `ai_chat_enabled` และวงเงิน AI หลังมั่นใจแล้ว (ไม่ตั้งทันที)
- [ ] ตั้งค่า PromptPay และ slip provider (ตรวจสลิปจริงด้วยยอดเล็ก) ก่อนเปิดรับชำระเงิน

**V3 — ก่อนขั้น 2.13 (migration V3)**
- [ ] backup production แล้ว (ข้อ 7)
- [ ] `node run.mjs --second-pass --smoke` ผ่านบนเครื่อง และ staging รันขั้น 2.13 ครบ 14 ไฟล์
- [ ] `20261013000100_staff_role_enum.sql` จะรันเดี่ยวก่อนเสมอ และตรวจ `enum_range` แล้ว
- [ ] ทดสอบแอป V2 เดิมบน staging แล้วว่ายังสมัคร/สั่งซื้อ/ล็อกอินได้ หรือมีแอป V3 พร้อมแล้ว (ข้อ 13.9 #13)

**V3 — ก่อนปล่อยแอป V3 และเปิดรับออเดอร์จริง**
- [ ] เอกสาร `terms`, `privacy` และ MOU ฉบับจริงถูกอัปโหลดแล้ว (ข้อ 3.10 (a)); ไม่มีร่างหรือค่าทดสอบเหลือ
- [ ] `google-services.json` อยู่ที่ที่กำหนด, build Android ใหม่, ทดสอบ push บนเครื่องจริง, `POST_NOTIFICATIONS` ทำงาน (`RELEASE-ANDROID.md` ข้อ 2.2)
- [ ] `FCM_SERVICE_ACCOUNT` ตั้งแล้ว และ `notification_outbox` เป็น `sent` จริง
- [ ] มีเจ้าหน้าที่ staff อย่างน้อย 1 คน (บัญชีของตัวเอง) ทดสอบ QC, พร้อมรับ และส่งมอบด้วยรหัสได้
- [ ] ตั้งค่าข้อ 3.10 (b)–(f) ครบ และเพิ่มวันหยุดของภาคเรียนใน `admin/closed-dates`
- [ ] ตั้ง `daily_order_cap` = 30 ตอน soft launch และ `orders_paused` = false เฉพาะหลังทุกข้อข้างบนผ่าน
- [ ] ผ่าน Soft launch checklist (ข้อ 13.9 #11)

**ก่อนขั้น 8 (contract)**
- [ ] ข้อ 3 ขั้น 8 เงื่อนไขครบ

---

## 15. สถานะงานความปลอดภัยเดิม (จากคู่มือ V1)

| รายการเดิม | ระดับ | สถานะใน V2 |
|---|---|---|
| ไม่มีระบบยืนยันตัวตนจริง (login แบบ homemade, anon อ่านตารางได้ตรง) | CRITICAL | แก้ใน V2: Supabase Auth + 2FA + RLS (ยังไม่ได้ทดสอบบนระบบจริง) |
| `adjust_wallet_balance` เรียกได้จาก anon | CRITICAL | แก้แล้วใน hotfix (ขั้น 1) และลบทิ้งใน contract |
| `forgot_password_reset` ส่งรหัสใหม่กลับให้ client | CRITICAL | แก้แล้วใน hotfix; แทนด้วย `recover_start` / `recover_complete` (OTP อีเมล) |
| `.env` และไฟล์ dump ถูก commit ขึ้น GitHub | CRITICAL | **ยังค้าง** — ข้อ 13.7 (หมุนรหัส + ลบจาก history) |
| รูปบัตรประชาชน/เซลฟี่ อยู่ใน bucket public | HIGH | แก้ใน V2 (`private-docs`); สำเนาเดิมใน `uploads` ลบในขั้น 8 |
| ยกเลิกออเดอร์ไม่คืนเงินและสต็อก | HIGH | แก้ใน V2 (ออเดอร์ state machine, `cancel_my_order`, `admin_cancel_order`, ledger) |
| `system_settings` เขียนได้จาก anon | MEDIUM | แก้ใน cutover (ขั้น 7) |
| ไม่มี `users.status` (แบนผู้ใช้ไม่ได้) | MEDIUM | แก้แล้ว: `status` + `admin_set_user_status` |
| การสร้างเลขออเดอร์อาจซ้ำ | MEDIUM | แก้เป็น sequence (`order_no_seq`) ต้องตรวจข้อมูลเดิมตามข้อ 13.4 |
| ไม่มี categories/reviews จริง | MEDIUM | **ยังค้าง** (ยังเป็น mock) ไม่อยู่ในขอบเขต V2 |
