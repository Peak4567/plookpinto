# Pinto Agri-Hub (PlookPinto Web Admin)

ระบบบริหารจัดการหลังบ้านแบบรวมศูนย์สำหรับโครงการ **PlookPinto** พัฒนาด้วย **Next.js 15 (App Router)**, **Tailwind CSS**, และ **Supabase SSR** ภายใต้คอนเซปต์ **Flat Dark Theme (#101010)**

---

## 🚀 การติดตั้งและเริ่มพัฒนา (Getting Started)

### 1. ติดตั้ง Dependencies
```bash
npm install
```

### 2. ตั้งค่า Environment Variables
คัดลอกไฟล์ `.env.local.example` เป็น `.env.local`:
```bash
cp .env.local.example .env.local
```
ตรวจสอบและใส่ค่าคีย์เชื่อมต่อ Supabase:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (สำหรับฟังก์ชันเซิร์ฟเวอร์ที่ต้องใช้สิทธิ์พิเศษ)

### 3. รันเซิร์ฟเวอร์ Development
```bash
npm run dev
```
เปิดเบราว์เซอร์ที่ [http://localhost:3000](http://localhost:3000)

### 4. รันชุดทดสอบ (Unit & Integration Tests)
```bash
npm test
```

---

## 📂 โครงสร้างโฟลเดอร์หลัก
- `src/app/(dashboard)/`: หน้าจอหลัก 9 โมดูล (Overview, Users, Stores, Orders, Products, Slips, Reports, Chat, Settings)
- `src/app/actions/`: Next.js Server Actions สำหรับเชื่อมต่อฐานข้อมูล Supabase แบบ Live
- `src/components/`: คอมโพเนนต์ UI ตามหลัก Flat Design (Header, Sidebar, Tables, Badges)
- `src/__tests__/`: ชุดทดสอบระบบ 232 ข้อ

👉 **ดูรายละเอียดสถาปัตยกรรมและหน้าจอทั้งหมดได้ที่**: [WEB-ADMIN-SYSTEMS.md](../WEB-ADMIN-SYSTEMS.md) และ [Pintodashboard.md](../Pintodashboard.md)
