# PlookPinto

แอปตลาดสินค้าเกษตรบนมือถือ (Expo / React Native) พร้อม Supabase เป็นฝั่งหลังบ้าน

## โครงสร้างโมโนรีโป

| โฟลเดอร์ | สถานะ | หมายเหตุ |
|---|---|---|
| `plookpinto-frontend/` | ใช้งานจริง | แอป Expo SDK 56 + expo-router เชื่อม Supabase ด้วย publishable key ตรง ๆ ไม่มี server คั่นกลาง |
| `supabase/` | ใช้งานจริง | migration SQL, Edge Functions, config, ชุดทดสอบ (V2) |
| `plookpinto-backend/` | **เลิกใช้แล้ว** | โค้ด Express รุ่นเก่า ไม่ต้องรันหรือ deploy |

## เอกสาร

- [`SETUP-BACKEND.md`](./SETUP-BACKEND.md) — คู่มือ deploy และดูแลฝั่งหลังบ้าน Supabase V2 (สำหรับเจ้าของโปรเจกต์)
- [`RELEASE-ANDROID.md`](./RELEASE-ANDROID.md) — สร้าง keystore, build AAB, อัปโหลด Google Play
- [`supabase/DESIGN-V2.md`](./supabase/DESIGN-V2.md) — สเปกและสัญญา API ฉบับเต็มของ V2 (แหล่งอ้างอิงหลัก)
- [`supabase/tests/README.md`](./supabase/tests/README.md) — วิธีรันชุดทดสอบ migration (PGlite) และ Edge Functions ในเครื่อง

หลังติดตั้งหลังบ้านเสร็จ ดู SETUP-BACKEND.md หัวข้อ 3.9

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

## ฐานข้อมูลและ migration

- migration อยู่ที่ `supabase/migrations/` ต้องรันด้วยมือใน Supabase Dashboard → SQL Editor ตามลำดับที่ระบุใน `SETUP-BACKEND.md` (repo นี้ไม่มีการ deploy schema อัตโนมัติ)
- ไฟล์ใน `supabase/manual/` ห้ามรันอัตโนมัติ ดูคำเตือนในไฟล์และใน `SETUP-BACKEND.md`
- schema ของ Supabase จริงไม่ได้อยู่ใน repo นี้ทั้งหมด ดูความเสี่ยงที่เกี่ยวข้องใน `SETUP-BACKEND.md` ข้อ 13

> ความลับ (API key, รหัสฐานข้อมูล, keystore, `.env`) ห้าม commit ลง repo ทุกกรณี
