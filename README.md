# plookpinto

PlookPinto คือแอปตลาดสินค้าเกษตรบนมือถือ (Expo / React Native)

## โครงสร้างโปรเจกต์

- **`plookpinto-frontend/`** — ตัวแอปจริง (Expo SDK 56 + expo-router) เชื่อม
  Supabase ตรงด้วย anon key ไม่มี backend server คั่นกลาง
- **`plookpinto-backend/`** — โค้ด Express รุ่นเก่า **เลิกใช้แล้ว ไม่ต้องรัน
  หรือ deploy**
- **`supabase/migrations/`** — ไฟล์ SQL migration ที่ต้องรันด้วยมือใน
  Supabase Dashboard → SQL Editor (ไม่มี Supabase CLI/schema อัตโนมัติใน repo
  นี้)

## วิธีรันแอป (dev)

```bash
cd plookpinto-frontend
npm ci
npx expo start
```

## งานฝั่งหลังบ้าน / Supabase / การออกเวอร์ชันแอป

ดูรายละเอียดทั้งหมด (การรัน migration, การตั้งค่า EAS/Expo, Google Play,
คู่มือออกเวอร์ชัน, และรายการงานด้านความปลอดภัยที่ค้างอยู่) ได้ที่
[`SETUP-BACKEND.md`](./SETUP-BACKEND.md)
