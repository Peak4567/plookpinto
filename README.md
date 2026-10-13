# PlookPinto

แอปตลาดสินค้าเกษตรบนมือถือ (Expo / React Native) พร้อม Supabase เป็นฝั่งหลังบ้าน

## โครงสร้างโมโนรีโป

| โฟลเดอร์ | สถานะ | หมายเหตุ |
|---|---|---|
| `plookpinto-frontend/` | ใช้งานจริง | แอป Expo SDK 56 + expo-router เชื่อม Supabase ด้วย publishable key ตรง ๆ ไม่มี server คั่นกลาง |
| `supabase/` | ใช้งานจริง | migration SQL, Edge Functions, config, ชุดทดสอบ (V2 + V3) |
| `plookpinto-backend/` | **เลิกใช้แล้ว** | โค้ด Express รุ่นเก่า ไม่ต้องรันหรือ deploy |

## เอกสาร

- [`SETUP-BACKEND.md`](./SETUP-BACKEND.md) — คู่มือ deploy และดูแลฝั่งหลังบ้าน Supabase V2 + V3 (สำหรับเจ้าของโปรเจกต์)
  - V3: ขั้น 2.13 (migration), ขั้น 3.4b (Edge Functions และ `FCM_SERVICE_ACCOUNT`), ข้อ 3.10 (ตั้งค่าครั้งแรกของแอดมิน), ข้อ 11.10–11.16 (data dictionary), ข้อ 13.9 (VERIFY)
- [`RELEASE-ANDROID.md`](./RELEASE-ANDROID.md) — สร้าง keystore, build AAB, อัปโหลด Google Play (V3: ข้อ 2.2 การแจ้งเตือน push)
- [`supabase/DESIGN-V2.md`](./supabase/DESIGN-V2.md) — สเปกและสัญญา API ฉบับเต็มของ V2
- [`V3-STEPS.md`](./V3-STEPS.md) — **เริ่มที่นี่**: ขั้นตอนติดตั้ง ตั้งค่า และทดสอบ V3 ทีละขั้น
- [`supabase/DESIGN-V3.md`](./supabase/DESIGN-V3.md) — สเปกและสัญญา API ฉบับเต็มของ V3 (ระบบปฏิบัติการโรงเรียน, แหล่งอ้างอิงหลักของ V3)
- [`supabase/tests/README.md`](./supabase/tests/README.md) — วิธีรันชุดทดสอบ migration (PGlite) รวม smoke test ของ V3 และ Edge Functions ในเครื่อง

หลังติดตั้งหลังบ้านเสร็จ ดู SETUP-BACKEND.md หัวข้อ 3.9 และ 3.10 (V3)

## ฟีเจอร์ V3 — ระบบปฏิบัติการโรงเรียน (สาขาย่อย `feature/school-ops-v3`)

รอบ V3 ขยายแอปสำหรับการทดลองใช้ในโรงเรียนชลประทานวิทยา โดยมีจุดรับสินค้าที่ "ประตู 7" และนักเรียนกับฝ่ายโภชนาการเป็นผู้ปฏิบัติงาน
- **บทบาท `staff` (เจ้าหน้าที่หน้างาน)** สำหรับนักเรียนและฝ่ายโภชนาการ เข้าถึงเฉพาะหน้างานรับสินค้าและตรวจรับสินค้า
- **รับสินค้าที่ประตู 7:** เลือกรับเองหรือจัดส่ง, จัดวันรับอัตโนมัติ (ตัดรอบ 20:00), รหัสรับ 4 หลักสำหรับส่งมอบ, ปิดวันรับ 17:30, วันหยุดโรงเรียน
- **ตรวจรับสินค้า (QC):** บันทึกผ่าน/ตีกลับพร้อมรูปถ่าย ตัดสต็อกตามจำนวนที่ตีกลับ และรายงานรายร้าน
- **เอกสารกฎหมายและความยินยอม:** ข้อกำหนดการใช้งาน, นโยบายความเป็นส่วนตัว (PDPA), MOU ผู้ขาย พร้อมประวัติการยอมรับ
- **ลบบัญชี:** ผู้ใช้ส่งคำขอ → แอดมินอนุมัติ → ลบข้อมูลส่วนบุคคล (คงออเดอร์ การชำระเงิน และหลักฐานการยินยอมไว้ เฉพาะข้อมูลส่วนบุคคลในนั้นถูกลบ)
- **คูปอง:** ออกจากการคืนเงิน/ชดเชย ใช้ได้ครั้งเดียวตอนชำระเงิน
- **การแจ้งเตือน (push):** ผ่าน FCM บน Android (ต้อง build จริง ไม่ใช้ Expo Go)
- **กระทบยอดรายวันและ KRI:** เทียบยอดชำระในระบบกับยอดเงินเข้าบัญชี และดูตัวชี้วัดเวลาส่งมอบ/อัตราตีกลับ

> ก่อนเปิดใช้จริง ต้องแทนเอกสารกฎหมายฉบับร่างและ MOU ค่าทดสอบด้วยฉบับจริง ดู SETUP-BACKEND.md ข้อ 3.10 (a)

## วิธีรันแอปสำหรับพัฒนา

ต้องมี Node.js ตามที่ `plookpinto-frontend/package.json` ระบุ

```bash
cd plookpinto-frontend
npm ci
npx expo start
```

- บิลด์และติดตั้งบน Android ด้วย `npm run android` (ต้องมี Android SDK และอุปกรณ์/emulator)
- การ build release สำหรับขึ้นสโตร์ดูที่ `RELEASE-ANDROID.md`
- ไม่มีการอัปเดตแบบ OTA: การอัปเดตแอปทุกครั้งต้องผ่าน Google Play
- V3 เพิ่มโมดูลเนทีฟ (`expo-notifications`, `expo-document-picker`) ต้องสร้าง build Android ใหม่ด้วย `npx expo run:android` และ **ทดสอบ push ไม่ได้บน Expo Go** ดู `RELEASE-ANDROID.md` ข้อ 2.2 (ต้องมี `google-services.json` ก่อน)

## ฐานข้อมูลและ migration

- migration อยู่ที่ `supabase/migrations/` ต้องรันด้วยมือใน Supabase Dashboard → SQL Editor ตามลำดับที่ระบุใน `SETUP-BACKEND.md` (repo นี้ไม่มีการ deploy schema อัตโนมัติ)
- V3 มี 14 ไฟล์ ชื่อขึ้นต้น `20261013` ไฟล์ `20261013000100_staff_role_enum.sql` ต้องรันเดี่ยวก่อนไฟล์อื่นเสมอ (ดู `SETUP-BACKEND.md` ขั้น 2.13)
- ไฟล์ใน `supabase/manual/` ห้ามรันอัตโนมัติ ดูคำเตือนในไฟล์และใน `SETUP-BACKEND.md`
- schema ของ Supabase จริงไม่ได้อยู่ใน repo นี้ทั้งหมด ดูความเสี่ยงที่เกี่ยวข้องใน `SETUP-BACKEND.md` ข้อ 13

> ความลับ (API key, รหัสฐานข้อมูล, keystore, `.env`) ห้าม commit ลง repo ทุกกรณี
