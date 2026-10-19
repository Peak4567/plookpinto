# 🌱 PlookPinto (ปลูกปิ่นโต) - Developer & Onboarding Guide

แพลตฟอร์มเชื่อมโยงผลผลิตทางการเกษตรคุณภาพจากเกษตรกรสู่ผู้บริโภค ประกอบด้วย:
- **Frontend**: Mobile App ด้วย React Native (Expo SDK 57), Expo Router, TailwindCSS (NativeWind)
- **Backend**: RESTful API ด้วย Node.js, Express, TypeScript (`tsx`)
- **Database**: PostgreSQL / Supabase พร้อม Storage สำหรับอัปโหลดรูปภาพและวิดีโอ

---

## ⚡ เริ่มต้นใช้งานด่วน (One-Command Quick Start)

สำหรับ Developer ที่เพิ่ง Clone โปรเจกต์นี้มาจาก GitHub สามารถเปิดและรันทุกอย่างได้ด้วย **คำสั่งเดียว**:

```bash
npm start
```

> 💡 **คำสั่งเดียวทำอะไรให้บ้าง?**
> 1. ตรวจจับอัตโนมัติว่าเพิ่งเปิดครั้งแรกหรือไม่ หากยังไม่มี `node_modules` ระบบจะติดตั้ง Dependencies ให้ครบทุกโฟลเดอร์ (**Root**, **Backend**, **Frontend**) อัตโนมัติ
> 2. สตาร์ท **Express Backend API** (Port 8001) และ **Frontend Expo** ขึ้นมาพร้อมกัน
> 3. เชื่อมต่อฐานข้อมูล Cloud Supabase ให้อัตโนมัติ ไม่ต้องลง PostgreSQL หรือตั้งค่า `.env` ใดๆ เพิ่มเติม สามารถ Login / Register ใช้งานได้ทันที!
> 
> *หรือหากต้องการรันและเปิดบน **Web Browser** ทันที:*
> ```bash
> npm run web
> ```

---

### 2. ตรวจสอบการเชื่อมต่อฐานข้อมูล (Database)
โปรเจกต์รองรับทั้ง **Cloud Supabase** (ค่าเริ่มต้น พร้อมใช้ทันที) และ **Local PostgreSQL (Docker)**:

ทดสอบว่าเชื่อมต่อฐานข้อมูลสำเร็จหรือไม่:
```bash
npm run db:test
```

#### เลือกวิธีใช้งานฐานข้อมูลที่คุณต้องการ:

* **ทางเลือก A: ใช้ Cloud Supabase (แนะนำสำหรับเริ่มต้นเร็วที่สุด)**
  * ในไฟล์ `plookpinto-backend/.env` ได้ใส่ค่า `DATABASE_URL` ของ Supabase ไว้ให้แล้ว
  * ไม่จำเป็นต้องติดตั้งโปรแกรม Database เพิ่มเติมในเครื่อง

* **ทางเลือก B: รัน PostgreSQL ในเครื่องด้วย Docker (แนะนำสำหรับ Offline/Local Dev)**
  1. เปิด Docker Desktop ในคอมของคุณ
  2. สั่งรัน Database 1-Click:
     ```bash
     npm run docker:up
     ```
  3. สลับ `DATABASE_URL` ใน `plookpinto-backend/.env`:
     ```env
     DATABASE_URL=postgresql://postgres:postgres@localhost:5432/plookpinto_db
     ```
  4. จัดการฐานข้อมูลผ่าน Web UI ได้ที่: [http://localhost:8080](http://localhost:8080) (Adminer)

* **ทางเลือก C: ติดตั้งลง Local PostgreSQL ของคุณเอง**
  รันคำสั่งเพื่อสร้างตาราง ฟังก์ชัน และข้อมูลตัวอย่างอัตโนมัติ:
  ```bash
  npm run db:init
  ```

---

### 3. รันโปรเจกต์ (Start Development)
รันทั้ง Backend API (Port 8001) และ Frontend Expo พร้อมกัน:
```bash
npm run dev
```

หรือหากต้องการทดสอบผ่าน **Web Browser** ทันที:
```bash
npm run dev:web
```

---

## 🔑 ข้อมูลบัญชีสำหรับทดสอบระบบ (Test Accounts)

| สิทธิ์ (Role) | ชื่อผู้ใช้งาน (Username) | รหัสผ่าน (Password) | สิทธิ์การเข้าถึง |
| :--- | :--- | :--- | :--- |
| **Admin** | `Peak` | `plookpinto1234` | แดชบอร์ดแอดมิน, อนุมัติร้านค้า, จัดการผู้ใช้, จัดการสินค้า |
| **User** | `Test` | `password123` | ซื้อสินค้า, เติมเงิน Wallet, เปิดร้านค้าเกษตรกร, แชท |

---

## 🛠️ รายละเอียดปัญหาที่ได้รับการแก้ไข (Changelog & Architecture)

### 1. แก้ปัญหา "Login / Register / DB ไม่เชื่อมต่อเวลาส่งโปรเจกต์"
* **ปัญหาเดิม**:
  1. Frontend มีการ Hardcode ไอพีเป็น `http://10.0.2.2:8001` กระจายอยู่ในหลายหน้า ซึ่งไอพีนี้เป็น Loopback alias ของ **Android Emulator เท่านั้น** ทำให้เมื่อนำโปรเจกต์ไปเปิดบน **Web**, **iOS Simulator** หรือ **มือถือจริง (Expo Go)** จะเกิดข้อผิดพลาด Network Request Failed
  2. หน้า Login และ Register เดิมเรียกผ่าน `supabase.rpc('login_user')` โดยตรง แต่ Backend มี Express API `/api/login` และ `/api/register` แยกอยู่ ทำให้เวลา Dev ท่านอื่นต่อ Local DB หรือ Supabase หยุดชั่วคราว การ Login/Register จะหลุดทันที
  3. ไฟล์ SQL Backup เดิม (`plookpinto_db_backup_...sql`) ขาดฟังก์ชัน `login_user`, `register_user`, `forgot_password_reset` และขาดตารางใหม่ (Notifications, Shop Members, Shop Videos)
* **วิธีแก้ปัญหาที่ทำเรียบร้อยแล้ว**:
  1. **Dynamic Host Resolution (`src/lib/api.ts`)**: สร้างตัวจับคู่ URL อัจฉริยะที่จะตรวจหา Host IP อัตโนมัติ (Web -> localhost, Android Emulator -> 10.0.2.2, Physical Mobile -> LAN IP ของคอมพิวเตอร์ผ่าน Expo Constants) ทำให้ Dev ไม่ต้องมาแก้ IP ในโค้ดเอง
  2. **Resilient Auth Service (`src/lib/auth.ts`)**: พัฒนาระบบยืนยันตัวตนแบบ Dual-Layer ที่เรียก Express Backend API ก่อน และมี Supabase RPC เป็น Fallback ทำงานได้ราบรื่น 100% ไม่ว่าจะรันแบบ Local หรือ Cloud
  3. **Auto Schema Migration (`server.tsx`)**: เมื่อเปิด Backend เซิร์ฟเวอร์จะตรวจสอบและสร้าง Extension `pgcrypto`, Enums, ตารางทั้ง 18 ตาราง, Views และ RPC Functions ให้ครบถ้วนอัตโนมัติบนฐานข้อมูลปลายทาง
  4. **ไฟล์ Schema ล่าสุด (`plookpinto_db_complete.sql`)**: อัปเดตโครงสร้างฐานข้อมูลฉบับสมบูรณ์พร้อม Seed Data ที่ทดสอบแล้ว

---

## 📱 วิธีทดสอบบนอุปกรณ์ต่างๆ (Device Testing Guide)

### 1. ทดสอบบนมือถือจริงผ่าน Expo Go (แนะนำ)
1. ติดตั้งแอป **Expo Go** จาก App Store หรือ Google Play Store
2. ให้คอมพิวเตอร์และมือถือเชื่อมต่อ **Wi-Fi วงเดียวกัน**
3. รัน `npm run dev` แล้วใช้กล้องมือถือสแกน **QR Code** บน Terminal
> ระบบจะดึง IP เครื่องของคุณเชื่อมต่อไปยัง Backend Port 8001 อัตโนมัติโดยไม่ต้องตั้งค่าใดๆ

### 2. ทดสอบบนเว็บเบราว์เซอร์ (Web)
```bash
npm run dev:web
```
เปิดเบราว์เซอร์ไปที่ [http://localhost:8081](http://localhost:8081)

### 3. ทดสอบบน Android Emulator
1. เปิด Android Studio และ Start Virtual Device (AVD)
2. รัน `npm run dev` แล้วกดปุ่ม `a` ใน Terminal

### 4. ทดสอบบน iOS Simulator (macOS เท่านั้น)
1. เปิด Simulator ใน Xcode
2. รัน `npm run dev` แล้วกดปุ่ม `i` ใน Terminal

---

## 📁 โครงสร้างโปรเจกต์ (Project Structure)

```text
plookpinto/
├── docker-compose.yml              # Docker Compose สำหรับรัน Local PostgreSQL + Adminer
├── package.json                    # Monorepo Scripts (setup, dev, db commands)
├── plookpinto_db_complete.sql      # โครงสร้างตารางและฟังก์ชัน SQL สมบูรณ์แบบ 100%
│
├── plookpinto-backend/             # Express API Server (Port 8001)
│   ├── .env.example                # ตัวอย่างการตั้งค่า Environment Backend
│   ├── .env                        # ไฟล์ Environment พร้อม Supabase Connection
│   ├── scripts/
│   │   ├── test-db.js              # สคริปต์ทดสอบการเชื่อมต่อฐานข้อมูล
│   │   └── init-db.js              # สคริปต์ Import Schema และ Seed Data
│   └── src/
│       ├── controllers/            # Logic การทำงานแต่ละโมดูล (Auth, Shop, Order, Wallet, etc.)
│       ├── routes.tsx              # รวม Endpoint URL ทั้งหมด
│       └── server.tsx              # Express Entrypoint & Auto Schema Migration
│
└── plookpinto-frontend/            # Expo React Native App
    ├── .env.example                # ตัวอย่างการตั้งค่า Environment Frontend
    ├── .env                        # ไฟล์ Environment Frontend
    └── src/
        ├── app/(tabs)/             # หน้าระบบต่างๆ (Home, Cart, History, Wallet, Admin, Auth)
        ├── components/             # Reusable UI Components
        └── lib/
            ├── api.ts              # Dynamic API Host Resolver & Asset URL normalizer
            ├── auth.ts             # Resilient Auth Service (Login, Register, Forgot Password)
            └── supabase.ts         # Supabase Client สำหรับ Query & Storage
```

---

## 📋 คำสั่งที่มีให้ใช้งาน (NPM Scripts Reference)

| คำสั่ง | คำอธิบาย |
| :--- | :--- |
| `npm run setup` | ติดตั้ง Dependencies ทั้งระบบ (Root + Frontend + Backend) |
| `npm run dev` | รัน Backend และ Frontend Expo พร้อมกัน |
| `npm run dev:web` | รัน Backend และเปิด Frontend บนเว็บเบราว์เซอร์ |
| `npm run dev:backend` | รันเฉพาะ Backend API |
| `npm run dev:frontend` | รันเฉพาะ Frontend Expo |
| `npm run db:test` | ทดสอบการเชื่อมต่อฐานข้อมูลและตรวจสอบความพร้อมของตาราง |
| `npm run db:init` | ติดตั้งโครงสร้างฐานข้อมูล Schema และข้อมูลเริ่มต้นลง DB |
| `npm run docker:up` | สตาร์ท PostgreSQL + Adminer ด้วย Docker ในเครื่อง |
| `npm run docker:down` | หยุดการทำงานของ Docker Container |

---

## ❓ การแก้ปัญหาที่พบบ่อย (Troubleshooting)

1. **พอร์ต 8001 ถูกใช้งานอยู่ (Port 8001 already in use)**
   * รันคำสั่งตรวจสอบและปิดโปรเซสเดิม:
     ```bash
     lsof -ti :8001 | xargs kill -9
     ```
2. **มือถือจริง Expo Go ไม่สามารถดึงข้อมูล API หลังบ้านได้**
   * ตรวจสอบว่ามือถือและคอมพิวเตอร์ต่อ Wi-Fi เดียวกันหรือไม่
   * ตรวจสอบว่า Firewall หรือ Antivirus ไม่ได้บล็อก Port 8001
   * สามารถระบุ IP ของคอมพิวเตอร์แบบเจาะจงได้ใน `plookpinto-frontend/.env`:
     ```env
     EXPO_PUBLIC_API_URL=http://192.168.1.XX:8001/api
     ```
3. **ต้องการ Reset รหัสผ่านแอดมินหรือผู้ใช้**
   * รันคำสั่ง `npm run db:init` เพื่อรีเซ็ตรหัสผ่านเริ่มต้นกลับมาเป็นค่ามาตรฐาน

---

## 📚 เอกสารสถาปัตยกรรมเพิ่มเติม (Architecture Docs)
- ระบบล็อกอินขั้นสูงและการตั้งค่า Supabase Auth + OTP: [AUTH-DEPLOY-STEPS.md](AUTH-DEPLOY-STEPS.md)
- เอกสารการออกแบบการย้ายระบบ Auth: [docs/AUTH-MIGRATION-DESIGN.md](docs/AUTH-MIGRATION-DESIGN.md)
- เอกสาร Payment Server: [docs/PAYMENT_SERVER_SETUP.md](docs/PAYMENT_SERVER_SETUP.md)
