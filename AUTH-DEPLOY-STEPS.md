# ขั้นตอนติดตั้งระบบล็อกอินใหม่ (Supabase Auth + OTP + RLS) บน branch escrow

ไฟล์นี้สรุปสิ่งที่ต้องทำต่อตามลำดับ สำหรับผู้ดูแลหลังบ้าน (Peak4567) รายละเอียดเชิงเทคนิคอยู่ในเอกสารที่ลิงก์ไว้แต่ละข้อ

- **Branch:** `feature/bank-payment-escrow`
- **เอกสารออกแบบ:** [`docs/AUTH-MIGRATION-DESIGN.md`](docs/AUTH-MIGRATION-DESIGN.md)
  - หัวข้อ K = คำตอบของเจ้าของโปรเจกต์ ใช้เป็นข้อสรุปสุดท้าย
  - หัวข้อ J = สิ่งที่ต้องตรวจกับระบบจริง
- **สัญญา API และ RPC:** [`docs/INTEGRATION-NOTES.md`](docs/INTEGRATION-NOTES.md)
- **payment server:** [`docs/PAYMENT_SERVER_SETUP.md`](docs/PAYMENT_SERVER_SETUP.md)
- **ชุดทดสอบ:** [`supabase/tests/README.md`](supabase/tests/README.md)

---

## ขั้นที่ 0 — ข้อควรรู้ก่อนเริ่ม
- ⚠️ **migration ของ escrow กับระบบล็อกอินใหม่ต้องขึ้นระบบจริงพร้อมกันทั้งชุด**
  - `20261015000000_order_fulfillment.sql` ลบแล้วสร้าง `create_order` ใหม่ ห้ามขึ้นไฟล์นี้ (หรือ `20261016*`) บน production ตัวเดียว
- ⚠️ **การสลับระบบ (cutover) ทำให้แอปเวอร์ชันเก่าใช้ไม่ได้ทันที** ต้องเตรียมแอปเวอร์ชันใหม่บน Play Store ให้พร้อมก่อน แล้วค่อยบังคับอัปเดต
- **ทดสอบบน staging ก่อนทุกครั้ง** อย่าลองครั้งแรกบน production
- ผลทดสอบในเครื่องตอนส่งงาน:
  - ฐานข้อมูล (PGlite): 106 ข้อผ่าน
  - payment server: 55 ข้อผ่าน
  - Edge Function: ผ่าน `deno check`
  - แอป: `tsc` เหลือ error เดิมของ branch 3 จุด
  - **ยังไม่เคยรันกับ Supabase จริง และยังไม่เคยลองบนมือถือ**

## ⚡ ทางลัด — ใช้ได้ตอนนี้ เพราะแอปยังไม่เคยใช้งานจริง (มีแต่บัญชีจำลอง)
เมื่อไม่มีผู้ใช้จริงและไม่มีแอปเก่าค้างในมือใคร ก็ข้ามได้หลายขั้น ได้แก่ การทยอยขึ้นระบบ (ขั้น 3/8/10 แยกช่วง), การย้ายบัญชีผู้ใช้เดิม (ขั้น 5), การบังคับอัปเดตแอปเก่า และแผนย้อนกลับ ทำตามนี้บน Supabase ตัวทดลองได้เลย:

1. **ตั้งค่า Dashboard ตามขั้นที่ 2** ข้ามไม่ได้ ได้แก่ SMTP, Confirm email, Secure email change, OTP และ JWT
2. **ล้างบัญชีจำลองเดิม** ถ้าไม่อยากเก็บไว้ ถ้าเก็บไว้ บัญชีพวกนี้จะล็อกอินไม่ได้ และขั้นเก็บกวาดจะไม่ยอมรัน เพราะยังไม่ได้ผูกกับ Supabase Auth
   ```sql
   -- ตรวจก่อนว่ามีแต่ข้อมูลทดลองจริง ๆ แล้วค่อยลบ (ลบออเดอร์/ร้านที่อ้างถึงผู้ใช้ก่อน ถ้ามี FK)
   select id, username, level from public.users where auth_user_id is null;
   ```
3. **รัน SQL ทั้งหมดรวดเดียว** ตามลำดับ:
   - `supabase/migrations/*.sql` ทั้ง 10 ไฟล์ (ตามลำดับชื่อ)
   - `supabase/cutover/20261017000900_auth_cutover_rls.sql` (ท้ายไฟล์ตรวจตัวเอง ถ้ามีอะไรเปิดค้างจะหยุดและแจ้ง)
   - `supabase/manual/20270101000000_auth_contract.sql` (รันได้ทันที ถ้าไม่มีบัญชีที่ยังไม่ผูก Auth เหลืออยู่ — ไม่รีบก็ข้ามไปก่อนได้)
4. **Deploy** Edge Function ทั้ง 3 ตัว (ขั้นที่ 4) และ payment server (ขั้นที่ 6)
5. **สร้างแอดมินคนแรก**: สมัครผ่านแอป (ยืนยัน OTP ให้ครบ) แล้วรันใน SQL Editor:
   ```sql
   update public.users set level = 'admin' where username = 'ชื่อผู้ใช้ของคุณ';
   ```
   จากนั้นแอดมินคนนี้ตั้งสิทธิ์ทีมงานหรือแอดมินให้คนอื่นผ่านหน้าแอปได้เอง
6. **Build แอป** (ขั้นที่ 7) ใช้แบบ development build หรือ APK ทดสอบได้ ยังไม่ต้องขึ้น Play Store
7. **ทดสอบตามเช็กลิสต์ขั้นที่ 9** ข้ามข้อ "ผู้ใช้เก่าล็อกอิน" กับข้อ "แอปเวอร์ชันเก่าถูกบังคับอัปเดต" ได้

> เมื่อไรที่เริ่มมีผู้ใช้จริงแล้ว และต้องอัปเดตระบบครั้งถัดไป ให้กลับไปใช้ขั้นตอนเต็มด้านล่าง (สำรองข้อมูล, ทยอยขึ้น, แผนย้อนกลับ)

## ขั้นที่ 1 — ทดสอบในเครื่อง (ไม่ต้องใช้ Supabase)
```bash
cd supabase/tests/pglite
npm install
node run.mjs --second-pass --smoke --cutover --contract
```
ต้องได้ `OK` ทุกไฟล์ (smoke_00 ถึง smoke_30 รวม 106 PASSED)

```bash
cd plookpinto-backend
npm install
npm test
npm run typecheck
```

## ขั้นที่ 2 — ตั้งค่าในหน้า Supabase Dashboard (ก่อนรัน migration)
1. **Authentication › Email:**
   - เปิด "Confirm email"
   - **เปิด "Secure email change"** (ระบบจะส่งยืนยันไปทั้งอีเมลเก่าและอีเมลใหม่ ใช้เป็นการแจ้งเตือนอีเมลเดิม)
   - OTP ยาว 6 หลัก หมดอายุ 600 วินาที
2. **Custom SMTP:** ต้องตั้ง เพราะบริการส่งอีเมลในตัวของ Supabase ถูกจำกัดจำนวนหนักมาก
   - ปรับเทมเพลตภาษาไทยให้แสดง `{{ .Token }}`
   - ใช้เทมเพลต Magic Link สำหรับ OTP ตอนล็อกอิน
3. **JWT:**
   - ตั้งอายุ JWT 900 วินาที
   - เปิด Refresh token rotation (reuse interval 10 วินาที)
   - จดว่าโปรเจกต์ใช้ JWKS (asymmetric) หรือ HS256 secret แล้วใส่ใน env ของ payment server (ขั้นที่ 6)
4. ตรวจว่ามี extension **pg_cron** (ถ้าไม่มี งานตั้งเวลาจะข้ามไปเฉย ๆ ไม่ทำให้ระบบพัง)

## ขั้นที่ 3 — รัน migration (ช่วงขยายระบบ ยังไม่กระทบแอปเดิม)
**สำรองฐานข้อมูลก่อน** แล้วรันตามลำดับชื่อไฟล์ใน `supabase/migrations/`:
1. `20261015000000_order_fulfillment.sql` (ระบบ escrow)
2. `20261016000100_app_version_policy.sql` (บังคับอัปเดตแอป)
3. `20261016000200_stock_ledger_image_limits.sql` (บันทึกสต็อก, จำกัดขนาดรูป)
4. `20261017000100_auth_hotfix.sql`
   - ไฟล์นี้รันบน production เดิมได้ทันทีแบบเดี่ยว ๆ
   - ซ่อน `password_hash` และปิดฟังก์ชันลืมรหัสแบบเก่า
5. `20261017000200_auth_foundation.sql`
6. `20261017000300_auth_identity_rpcs.sql`
7. `20261017000400_auth_identity_rpcs_staff_admin.sql`
8. `20261017000450_auth_shop_user_rpcs.sql`
9. `20261017000500_auth_storage.sql`
10. `20261017000600_auth_cron.sql`

ทุกไฟล์รันซ้ำได้ (idempotent) ถ้ารันพลาดกลางทาง แก้แล้วรันใหม่ได้

## ขั้นที่ 4 — Deploy Edge Functions
```bash
supabase functions deploy auth-flow
supabase functions deploy admin-migrate
supabase functions deploy verify-shipment
```
- ค่า `verify_jwt` อยู่ใน `supabase/config.toml`: `auth-flow`=false, `admin-migrate`=false, `verify-shipment`=true
- `verify-shipment` ใช้ secret `THAILANDPOST_API_KEY` ตัวเดิม

## ขั้นที่ 5 — ย้ายบัญชีผู้ใช้เดิมเข้า Supabase Auth
1. รัน `admin-migrate` action `users` แบบ **dry_run** ก่อน (ค่าเริ่มต้นเป็น dry_run) แล้วอ่านรายงาน
   - ผู้ใช้ที่อีเมลว่างหรือซ้ำ จะได้อีเมลชั่วคราว `legacy-<id>@users.plookpinto.invalid` และถูกให้เพิ่มอีเมลจริงตอนล็อกอินครั้งแรก
2. รันจริง แล้วตรวจผล:
   ```sql
   select count(*) from users where auth_user_id is null;  -- ต้องเป็น 0
   ```
3. ถ้า GoTrue ไม่รับแฮชรหัสผ่านเดิม ให้ใช้ `supabase/manual/legacy_auth_import.sql` แทน (ดูหัวข้อ J.1 ข้อ 2)
4. ⚠️ **ให้แอดมินอย่างน้อย 1 คนล็อกอินระบบใหม่จนผ่าน OTP ให้สำเร็จก่อน cutover** ไม่อย่างนั้นอาจไม่มีใครเข้าหน้าแอดมินได้

## ขั้นที่ 6 — Deploy payment server (Express) เวอร์ชันใหม่
- ตั้ง env ตาม `plookpinto-backend/.env.example` โดยค่าที่ **บังคับใช้บน production** คือ:
  - `DATABASE_URL`
  - `SUPABASE_URL` (ใช้ดึง JWKS) หรือ `SUPABASE_JWT_SECRET` (ถ้าโปรเจกต์ยังใช้ HS256)
  - `PAYMENT_WEBHOOK_TOKEN`
  - `PUBLIC_BASE_URL`
  - `CORS_ORIGINS`
- ค่าที่แนะนำให้ตั้งด้วย:
  - `WEBHOOK_ALLOWED_IPS` (IP ของธนาคาร)
  - `TRUST_PROXY` (ถ้าอยู่หลัง Caddy หรือ proxy อื่น)
- ห้ามตั้ง `ALLOW_MOCK_PAY=true` บน production (เซิร์ฟเวอร์จะไม่ยอมเปิด)
- ให้ธนาคารส่ง webhook token ทาง header `x-webhook-token` (หลีกเลี่ยง `?token=` เพราะจะไปติดอยู่ใน log)
- API Express เส้นเก่า (`/api/*` ที่ไม่ใช่ payments) ถูกลบแล้ว แอปไม่ได้ใช้

## ขั้นที่ 7 — Build แอปเวอร์ชันใหม่
- แอปเพิ่มแพ็กเกจ native (`expo-image-manipulator`, `expo-crypto`) จึงต้อง build ใหม่ ใช้ Expo Go ทดสอบไม่ได้ครบ
- เพิ่ม versionCode / versionName แล้วอัปโหลดขึ้น Play Store (ให้ผ่านรีวิวก่อนถึงวัน cutover)

## ขั้นที่ 8 — สลับระบบ (Cutover)
1. รัน `supabase/cutover/20261017000900_auth_cutover_rls.sql`
   - ไฟล์นี้อยู่นอกโฟลเดอร์ `migrations/` เพื่อกันไม่ให้ `db push` รันเองโดยไม่ตั้งใจ
   - ท้ายไฟล์มีตัวตรวจตัวเอง ถ้ายังมีตารางเปิด ฟังก์ชันเก่าเรียกได้ หรือคอลัมน์ลับรั่ว ไฟล์จะ **หยุดและแจ้ง error ทันที**
2. ตั้งค่า `system_settings.min_supported_version` เป็นเวอร์ชันใหม่ เพื่อบังคับแอปเก่าให้อัปเดต
3. รัน `admin-migrate users` อีกรอบ เผื่อมีคนสมัครระหว่างนั้น
4. ถ้ามีปัญหา ย้อนกลับด้วย `supabase/cutover/rollback_auth_cutover.sql`
   - ระหว่างย้อนกลับ ระบบยังปลอดภัย ฟังก์ชันเก่าที่รับ `user_id` ไม่เปิดคืน

## ขั้นที่ 9 — ทดสอบบนมือถือจริงหลัง cutover (staging ก่อน แล้วค่อย production)
- [ ] สมัครสมาชิก → ได้รับ OTP ทางอีเมล → เข้าใช้งานได้
- [ ] ผู้ใช้เก่าล็อกอินได้ ถ้าไม่มีอีเมลจะถูกให้เพิ่มอีเมลก่อน
- [ ] ล็อกอินซ้ำบนเครื่องเดิมภายใน 30 วัน ต้องไม่ถาม OTP ส่วนเครื่องใหม่ต้องถาม
- [ ] ลืมรหัสผ่าน → OTP → ตั้งรหัสใหม่ → เครื่องที่จำไว้ทั้งหมดถูกยกเลิก
- [ ] เปลี่ยนบัญชีรับเงินของร้าน ต้องยืนยัน OTP ก่อน และทำได้ไม่เกินวันละ 5 ครั้ง
- [ ] เปลี่ยนอีเมล → อีเมลใหม่ได้ OTP และอีเมลเดิมได้รับแจ้ง
- [ ] "ออกจากระบบทุกอุปกรณ์" แล้วเครื่องอื่นหลุดออกจากระบบ
- [ ] สั่งซื้อ → จ่าย QR (ตรวจยอดกับธนาคาร) → เงินพักไว้ → กดรับของ → เงินโอนให้ร้าน
- [ ] คนนอกเรียก payment server โดยไม่มี token ต้องได้ 401
- [ ] คนที่ไม่ใช่แอดมินเข้าหน้าแอดมินไม่ได้ ส่วนทีมงานเข้าได้เฉพาะหน้าทีมงาน
- [ ] ลงหรือแก้สินค้าแล้ว สถานะกลับเป็น "รออนุมัติ" อัตโนมัติ
- [ ] แอปเวอร์ชันเก่าถูกบังคับให้อัปเดต

## ขั้นที่ 10 — เก็บกวาด (Contract) อย่างน้อย 1 รอบ release หลัง cutover
- รัน `supabase/manual/20270101000000_auth_contract.sql` **เมื่อแน่ใจว่าไม่มีแอปเก่าเหลือใช้งานแล้ว**
- ไฟล์จะลบ `password_hash` และฟังก์ชันเก่าทิ้งถาวร
- ถ้ายังมีผู้ใช้ที่ย้ายเข้า Supabase Auth ไม่ครบ ไฟล์จะหยุดเอง

## ขั้นที่ 11 — งานถัดไป (ยังไม่ได้ทำใน branch นี้)
ย้ายฟีเจอร์จาก `feature/school-ops-v3` ที่ต้องปรับให้เข้ากับ escrow:
- รับของที่ประตู 7 (ตัดรอบ, วันปิด, จำกัดออเดอร์, รหัส 4 หลัก) และรวมงานทีมงาน
- QC ตรวจรับสินค้า
- PDPA ยอมรับข้อตกลง + อัปโหลด .md + MOU และขอลบบัญชี
- แจ้งเตือน push, กล่องแจ้งเตือนในแอป และประกาศจากแอดมิน
- รีวิวสินค้า
- คูปอง (ต้องตัดสินเรื่อง "ส่วนลดเป็นต้นทุนโรงเรียน" ก่อน)
- แชท AI, ตัวชี้วัด (KRI) และติดตามพัสดุ (แสดงผลอย่างเดียว)

**ไม่ย้าย** (ขัดกับหลักของ escrow): ตรวจสลิป, wallet และขอคืนเงินแบบแอดมินพิจารณา
