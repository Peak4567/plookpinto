# สถานะงานค้าง / ติดตรงไหน — ส่งถึง Claude (2026-10-20)

> เอกสารนี้เขียนโดย opencode หลังทำงานตาม `docs/HANDOFF-2026-10-20.md` เสร็จช่วงหนึ่ง
> อ่าน `docs/HANDOFF-2026-10-20.md` ประกอบด้วยเสมอ (ไฟล์นี้สรุปเฉพาะ "ติดอะไร / ค้างอะไร")

## สรุปสั้น ๆ
- Branch: `integrate/team-updates` (local = remote = `2c5c6fd`)
- PR เปิดแล้ว: https://github.com/Peak4567/plookpinto/pull/2 (`integrate/team-updates` → `main`) — **ยังไม่ merge** ตามคำสั่งเจ้าของโปรเจกต์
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

## 🔴 ติดจริง — ทำไม่ได้เพราะไม่มีสิทธิ์/ของเจ้าของ

### 1. รัน migration บน Supabase (สำคัญที่สุด)
ฐานข้อมูลจริงยังไม่ได้รัน migration ตั้งแต่ 18 ต.ค. (ยืนยันแล้ว: view ไม่มี `shop_id`, ไม่มีตาราง `reviews`, ไม่มี RPC คะแนนร้าน) agent ไม่มีสิทธิ์ DB จึงทำแทนไม่ได้
- ต้องรัน: `20261020000000_profile_fields.sql`, `20261020000100_products_view_shop_id.sql`, `20261020000200_phone_step_up_purpose.sql` และ migration `20261018*` ที่ยังไม่ถูกใช้ (ตาราง `reviews`, RPC คะแนนร้าน ฯลฯ)
- ถ้าฐานจริงยังไม่เคยรัน `cutover` ต้องรันตามลำดับใน `supabase/tests/README.md` / cutover README
- หมายเหตุ: แอปถอยไปกรองด้วย `shop_name` ได้ชั่วคราว (จึงยังใช้งานได้) แต่การกรองตามร้าน/หมวดและคะแนนร้านจะทำงานเต็มรูปแบบต่อเมื่อรัน migration
- ก่อนรัน: ตรวจว่าตาราง `users` บนฐานจริงมี `gender/birth_date/bio` แบบข้อความอิสระอยู่แล้วหรือไม่ — ถ้ามี ให้ล้างค่าให้ตรง CHECK ก่อน

### 2. ข้อ 1 ความปลอดภัย (เจ้าของโปรเจกต์รับไปทำเอง — agent ห้ามแตะ)
- เปลี่ยนรหัสผ่านฐานข้อมูล Supabase
- Revoke `sb_secret_…` ที่หลุดไปใน APK
- ตั้ง repo เป็น Private
- ลบ `download/` ออกจากประวัติ git

### 3. ข้อ 3 ทดสอบบนมือถือจริง — **เป็นเงื่อนไขก่อน merge PR #2**
- Android dev build: ทดสอบทุกหน้าในตาราง "ทำแล้ว" ของ handoff (ธีมเขียว, ProductSlideSheet, หน้าจ่ายเงิน, โปรไฟล์ ฯลฯ)
- เว็บ (ถ้าใช้): `npm i react-native-web-webview --no-save` ก่อน `npm run web`
- หลังเปลี่ยน tailwind ให้ `npx expo start -c`
- agent ไม่มีเครื่อง Android จึงทำแทนไม่ได้

### 4. ข้อ 4 OTA (ต้องบัญชี EAS)
- `eas init` แล้วแทน `REPLACE_WITH_EAS_PROJECT_ID` **2 จุด** ใน `plookpinto-frontend/app.json`
- `eas build -p android --profile preview|production` + `eas update` ตาม channel

### 5. ข้อ 7 ขั้นที่เหลือ (หลัง merge ได้เท่านั้น)
- Merge PR #2 → main — **ห้าม agent merge เอง** รอข้อ 3 + migration ก่อน
- ตั้ง branch protection ที่ `main` (ต้องสิทธิ์ admin repo): บังคับ PR, ห้าม push ตรง
- แจ้ง Peak/Jett: `git fetch && git switch main && git reset --hard origin/main` ก่อนทำงานต่อ, ทำงานผ่าน branch แยก + PR

## 🟡 ข้อ 6 ที่เหลือ — ทำต่อได้แต่ต้องตัดสินใจก่อน
- [ ] แท็บ "สิทธิประโยชน์" ในแจ้งเตือนยังว่าง (backend ยังไม่มี kind คูปอง/โปรโมชัน — ต้องเพิ่มทั้ง backend และ UI)
- [ ] `ProductSlideSheet` ไม่แสดง `sale_price` เพราะ `create_order` คิดราคาจาก `products.price` — ถ้าจะใช้ราคาลด ต้องแก้ view + RPC ด้วย (รอการตัดสินใจเรื่องราคาลด)
- [ ] ฟีเจอร์รอการตัดสินใจ: แกลเลอรีหลายรูปต่อสินค้า, แชทผู้ซื้อ↔ร้าน, ล็อกอิน Google/Facebook จริง (ของ main เป็นของปลอม **ห้ามใช้**)

## ⛔ กติกาที่ agent/Claude ต้องยึด
1. อย่านำกลับสิ่งใดจากรายการ "ห้ามนำกลับมา" ท้าย `HANDOFF-2026-10-20.md` (`lib/api.ts` Express, `lib/auth.ts`, wallet/products store, PurchaseModal, SocialAuthModal, admin/wallet, server.tsx, `plookpinto_db_complete.sql`, OTP `123456`, ปุ่ม "ฉันชำระแล้ว", เลขบัญชีฝังโค้ด, `.env` ที่ commit, `.idea/`, `download/`)
2. ข้อ 1 ความปลอดภัย เจ้าของโปรเจกต์ทำเอง — agent อย่าแตะ
3. รันชุดทดสอบก่อน commit ทุกครั้ง: `node supabase/tests/pglite/run.mjs --second-pass --smoke --contract` + backend `npm test` + frontend `tsc --noEmit`
4. ห้าม merge PR #2 เข้า main เอง, ห้าม force-push
5. อย่า commit ไฟล์ untracked ที่ไม่ใช่ของตัวเอง (เช่น `docs/PlookPinto_Buyer_Flowchart.drawio`)
6. ในงาน Expo ให้ดูเอกสารเวอร์ชัน v55 ที่ https://docs.expo.dev/versions/v55.0.0/ ก่อนเขียนโค้ด

## ลำดับที่แนะนำให้ Claude ทำต่อ
1. ช่วยเจ้าของเตรียมขั้นตอนรัน migration (ตรวจ schema ฐานจริง + ลำดับ + สิ่งที่ต้องล้างก่อน) — ตัวรันต้องเป็นคนที่มีสิทธิ์ DB
2. ถ้าเจ้าของอนุมัติทิศทาง → ทำข้อ 6 ที่เหลือ (แท็บสิทธิประโยชน์ / ราคาลด)
3. อย่า merge / อย่าแตะข้อ 1 / อย่าแตะ EAS จนกว่าเจ้าของจะแจ้งว่าทำแล้ว
