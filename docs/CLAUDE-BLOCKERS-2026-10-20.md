# สถานะงานค้าง / ติดตรงไหน — ส่งถึง Claude (2026-10-20)

> เอกสารนี้เขียนโดย opencode หลังทำงานตาม `docs/HANDOFF-2026-10-20.md` เสร็จช่วงหนึ่ง
> อ่าน `docs/HANDOFF-2026-10-20.md` ประกอบด้วยเสมอ (ไฟล์นี้สรุปเฉพาะ "ติดอะไร / ค้างอะไร")

---

## 🚀 สำหรับคนต่อไป: ลง repo แล้วทำต่อได้ทันที

### 1) ดึง repo + ตั้งค่า git identity
```bash
git clone https://github.com/Peak4567/plookpinto.git
cd plookpinto
git fetch
git switch integrate/team-updates   # หรือ main — ตอนนี้เนื้อหาเดียวกันแล้ว

# identity ที่เจ้าของกำหนดสำหรับ commit ใน repo นี้ (ตั้งแบบ local เท่านั้น)
git config user.name "Sarunyakorn Thepsuntorn"
git config user.email "walid4549698@gmail.com"
```
- ถ้าเคย commit ผิด author ไปแล้วใน branch ตัวเอง แก้ด้วย:
  `git commit --amend --reset-author --no-edit` แล้ว `git push --force-with-lease origin <branch>`
  **ทำได้เฉพาะ feature branch ของตัวเองเท่านั้น — ห้าม force-push ที่ main เด็ดขาด**

### 2) ติดตั้ง dependencies
```bash
cd plookpinto-frontend && npm install
cd ../plookpinto-backend && npm install
```
- เฉพาะถ้าจะรันเว็บ: `npm i react-native-web-webview --no-save` ก่อน `npm run web` (react-native-youtube-iframe ต้องใช้)
- หลังเปลี่ยนไฟล์ tailwind ให้รัน `npx expo start -c`

### 3) ตั้งค่า environment
- **frontend**: ต้องมีค่า Supabase (URL + anon key) — ดูวิธีใน `README.md` และ `AUTH-DEPLOY-STEPS.md`
- **backend**: `cd plookpinto-backend && cp .env.example .env` แล้วกรอกค่าจริง — **ห้าม commit `.env`**

### 4) รันชุดทดสอบ (บังคับก่อน commit ทุกครั้ง)
```bash
node supabase/tests/pglite/run.mjs --second-pass --smoke --contract   # ต้องได้ 283 TEST PASSED
cd plookpinto-backend && npm test                                     # ต้องได้ 55/55
cd ../plookpinto-frontend && npx tsc --noEmit                         # ต้องผ่านสะอาด
```

### 5) เริ่มทำงานต่อ
อ่านหัวข้อ "งานค้าง" ด้านล่าง เรียงตามลำดับความสำคัญ อย่าลืมกติกาท้ายไฟล์

---

## สรุปสั้น ๆ (สถานะล่าสุด 20 ต.ค.)
- Branch: `integrate/team-updates` — **งานถูก push ขึ้น `main` แล้วตามคำสั่งเจ้าของโปรเจกต์** (fast-forward, ไม่มี force-push)
- เจ้าของเปลี่ยนคำสั่งจากเดิม "รอ PR" → "push เข้า main เลย" — commit ใน repo นี้ใช้ identity `Sarunyakorn Thepsuntorn <walid4549698@gmail.com>`
- PR #2 (`integrate/team-updates` → `main`) จะถูก GitHub แสดงสถานะ merged อัตโนมัติหลัง push เข้า main (ตรวจสอบสถานะได้ในหน้า PR)
- ผลทดสอบล่าสุด: PGlite **279 TEST PASSED** (`node supabase/tests/pglite/run.mjs --second-pass --smoke --contract`), backend **55/55** (`npm test`), frontend `tsc` **ผ่านสะอาด**
- Working tree สะอาด (มีไฟล์ untracked `docs/PlookPinto_Buyer_Flowchart.drawio` ที่ agent ไม่ได้แตะ)

## งานที่เสร็จแล้ว (ไม่ต้องทำซ้ำ)
| งาน | ไฟล์ |
|---|---|
| ข้อ 2 บั๊กโหลดสินค้า (view ไม่มี `shop_id` → `42703`) | `supabase/migrations/20261020000100_products_view_shop_id.sql`, `supabase/tests/pglite/smoke_51_products_view_shop_id.sql`, `plookpinto-frontend/src/lib/api/products.ts` + 3 หน้าที่ใช้ loader |
| เปลี่ยนเบอร์บังคับ OTP (`phone` ออกจาก UPDATE grant) + admin RPC | `supabase/cutover/20261017000900_auth_cutover_rls.sql`, `20261020000200_phone_step_up_purpose.sql`, `lib/api/profile.ts`, `admin/users/index.tsx` |
| Step-up purpose `phone_change` | `20261020000200_phone_step_up_purpose.sql`, `supabase/functions/auth-flow/index.ts`, `hooks/useStepUp.tsx`, `account/change-phone.tsx` |
| โปรไฟล์ เพศ/วันเกิด/แนะนำตัว | `20261020000000_profile_fields.sql`, `smoke_50_profile_fields.sql`, `account/manage-account.tsx`, `types/api.ts` |
| รวม `ORDER_STATUS_TAB` + ไอคอนหมวดเกษตร | `lib/shipping.ts`, `account/index.tsx`, `history/index.tsx`, `admin/categories/index.tsx` |
| เลิก track `.idea/` (รายการห้ามนำกลับมา) | `.gitignore`, commit `8958c6c` |
| แก้ type error เดิม `income/index.tsx` | commit `2c5c6fd` |

## 🔧 แก้เพิ่มโดย Claude (branch `fix/post-merge-hardening`, 20 ต.ค.)
- **ตรวจฐานข้อมูลจริงแบบอ่านอย่างเดียว:** ยังไม่ได้รัน migration ชุดนี้เลยสักไฟล์ (ไม่ใช่แค่ชุด 18 ต.ค.) → ล็อกอิน Supabase Auth / สั่งซื้อ / จ่ายเงินของแอปปัจจุบันยังใช้กับฐานจริงไม่ได้ จนกว่าจะรันครบตาม `AUTH-DEPLOY-STEPS.md` (อัปเดตเป็น 28 ไฟล์แล้ว)
- **บั๊กที่จะทำให้ migration ล้มบนฐานจริง:** ฐานจริงมี `users.gender`/`birth_date` เป็น `VARCHAR(20)` จาก SQL เก่า → `20261020000000_profile_fields.sql` เพิ่ม `app.normalize_profile_field_columns()` แปลงชนิด + ล้างค่าที่ใช้ไม่ได้ก่อนสร้าง CHECK (ทดสอบใน `smoke_52_legacy_profile_columns.sql`)
- **ฐานที่เคยรัน cutover รุ่นเก่า:** `20261020000200` เพิ่ม `app.revoke_direct_phone_update()` ถอน column grant `UPDATE(phone)` ที่ค้าง (smoke_50 TEST10)
- **หน้าต่างอัปเดตบนเว็บ:** `AppUpdateGate` ไม่เช็กสโตร์/OTA บนเว็บแล้ว (บนเว็บไม่มีสโตร์ และหน้าต่างเดิมบังการกดทั้งหน้าจอ)
- ⚠️ ค่าใน `system_settings` ของฐานจริงมี `latest_version` สูงกว่าเวอร์ชันแอป (`1.0.0`) → ผู้ใช้มือถือจะเห็นหน้าต่าง "มีแอปเวอร์ชันใหม่ในสโตร์" ทุกครั้ง แก้ค่าในฐานข้อมูลก่อนปล่อยแอป

## 🔴 ติดจริง — ทำไม่ได้เพราะไม่มีสิทธิ์/ของเจ้าของ

### 1. รัน migration บน Supabase (สำคัญที่สุด — ยังไม่ได้ทำ)
ฐานข้อมูลจริงยังไม่ได้รัน migration ตั้งแต่ 18 ต.ค. (ยืนยันแล้ว: view ไม่มี `shop_id`, ไม่มีตาราง `reviews`, ไม่มี RPC คะแนนร้าน) agent ไม่มีสิทธิ์ DB จึงทำแทนไม่ได้
- ต้องรัน: `20261020000000_profile_fields.sql`, `20261020000100_products_view_shop_id.sql`, `20261020000200_phone_step_up_purpose.sql` และ migration `20261018*` ที่ยังไม่ถูกใช้ (ตาราง `reviews`, RPC คะแนนร้าน ฯลฯ)
- ถ้าฐานจริงยังไม่เคยรัน `cutover` ต้องรันตามลำดับใน `supabase/tests/README.md` / cutover README
- หมายเหตุ: แอปถอยไปกรองด้วย `shop_name` ได้ชั่วคราว (จึงยังใช้งานได้) แต่การกรองตามร้าน/หมวดและคะแนนร้านจะทำงานเต็มรูปแบบต่อเมื่อรัน migration
- ก่อนรัน: ตรวจว่าตาราง `users` บนฐานจริงมี `gender/birth_date/bio` แบบข้อความอิสระอยู่แล้วหรือไม่ — ถ้ามี ให้ล้างค่าให้ตรง CHECK ก่อน

### 2. ข้อ 1 ความปลอดภัย (เจ้าของโปรเจกต์รับไปทำเอง — agent ห้ามแตะ)
- เปลี่ยนรหัสผ่านฐานข้อมูล Supabase
- Revoke `sb_secret_…` ที่หลุดไปใน APK
- ~~ตั้ง repo เป็น Private~~ ✅ ทำแล้ว (ตรวจ 20 ต.ค.: `isPrivate=true`)
- ลบ `download/` ออกจากประวัติ git

### 3. ข้อ 3 ทดสอบบนมือถือจริง — ควรทำเร็ว ๆ นี้
- Android dev build: ทดสอบทุกหน้าในตาราง "ทำแล้ว" ของ handoff (ธีมเขียว, ProductSlideSheet, หน้าจ่ายเงิน, โปรไฟล์ ฯลฯ)
- เว็บ (ถ้าใช้): `npm i react-native-web-webview --no-save` ก่อน `npm run web`
- หลังเปลี่ยน tailwind ให้ `npx expo start -c`
- agent ไม่มีเครื่อง Android จึงทำแทนไม่ได้

### 4. ข้อ 4 OTA (ต้องบัญชี EAS)
- `eas init` แล้วแทน `REPLACE_WITH_EAS_PROJECT_ID` **2 จุด** ใน `plookpinto-frontend/app.json`
- `eas build -p android --profile preview|production` + `eas update` ตาม channel

### 5. ข้อ 7 ขั้นที่เหลือ (งานขึ้น main แล้ว — คงเหลือต่อไปนี้)
- ~~Merge ขึ้น main~~ → **ทำแล้ว** (push แบบ fast-forward ตามคำสั่งเจ้าของ; PR #2 จะแสดง merged อัตโนมัติ)
- [ ] ตั้ง branch protection ที่ `main` (ต้องสิทธิ์ admin repo): บังคับ PR, ห้าม push ตรง
- [ ] แจ้ง Peak/Jett: `git fetch && git switch main && git reset --hard origin/main` ก่อนทำงานต่อ, ทำงานผ่าน branch แยก + PR

## 🟡 ข้อ 6 ที่เหลือ — ทำต่อได้แต่ต้องตัดสินใจก่อน
- [ ] แท็บ "สิทธิประโยชน์" ในแจ้งเตือนยังว่าง (backend ยังไม่มี kind คูปอง/โปรโมชัน — ต้องเพิ่มทั้ง backend และ UI)
- [ ] `ProductSlideSheet` ไม่แสดง `sale_price` เพราะ `create_order` คิดราคาจาก `products.price` — ถ้าจะใช้ราคาลด ต้องแก้ view + RPC ด้วย (รอการตัดสินใจเรื่องราคาลด)
- [ ] ฟีเจอร์รอการตัดสินใจ: แกลเลอรีหลายรูปต่อสินค้า, แชทผู้ซื้อ↔ร้าน, ล็อกอิน Google/Facebook จริง (ของ main เป็นของปลอม **ห้ามใช้**)

## ⛔ กติกาที่ agent/Claude ต้องยึด
1. อย่านำกลับสิ่งใดจากรายการ "ห้ามนำกลับมา" ท้าย `HANDOFF-2026-10-20.md` (`lib/api.ts` Express, `lib/auth.ts`, wallet/products store, PurchaseModal, SocialAuthModal, admin/wallet, server.tsx, `plookpinto_db_complete.sql`, OTP `123456`, ปุ่ม "ฉันชำระแล้ว", เลขบัญชีฝังโค้ด, `.env` ที่ commit, `.idea/`, `download/`)
2. ข้อ 1 ความปลอดภัย เจ้าของโปรเจกต์ทำเอง — agent อย่าแตะ
3. รันชุดทดสอบก่อน commit ทุกครั้ง: `node supabase/tests/pglite/run.mjs --second-pass --smoke --contract` + backend `npm test` + frontend `tsc --noEmit`
4. **ห้าม force-push ที่ main เด็ดขาด** — push ตรงขึ้น main เฉพาะเจ้าของโปรเจกต์ (identity `walid4549698@gmail.com`); คนอื่น/agent ทำงานบน branch แยก + เปิด PR; force-with-lease ใช้ได้เฉพาะ feature branch ตัวเอง
5. อย่า commit ไฟล์ untracked ที่ไม่ใช่ของตัวเอง (เช่น `docs/PlookPinto_Buyer_Flowchart.drawio`)
6. ในงาน Expo ให้ดูเอกสารเวอร์ชัน v55 ที่ https://docs.expo.dev/versions/v55.0.0/ ก่อนเขียนโค้ด

## ลำดับที่แนะนำให้ Claude ทำต่อ
1. ช่วยเจ้าของเตรียมขั้นตอนรัน migration (ตรวจ schema ฐานจริง + ลำดับ + สิ่งที่ต้องล้างก่อน) — ตัวรันต้องเป็นคนที่มีสิทธิ์ DB
2. ถ้าเจ้าของอนุมัติทิศทาง → ทำข้อ 6 ที่เหลือ (แท็บสิทธิประโยชน์ / ราคาลด)
3. อย่าแตะข้อ 1 ความปลอดภัย / อย่าแตะ EAS จนกว่าเจ้าของจะแจ้งว่าทำแล้ว
4. หลัง migration บนฐานจริงเสร็จ → ทดสอบแอปอีกรอบกับ Supabase จริง (หน้าแรก/หน้าร้าน/จ่ายเงิน)
