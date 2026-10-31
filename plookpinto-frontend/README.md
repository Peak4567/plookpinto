# PlookPinto Mobile App (แอปพลิเคชันมือถือ)

แอปพลิเคชันมือถือสำหรับ **ผู้บริโภค (Buyers)** และ **เกษตรกร/ร้านค้า (Farmers/Shops)** พัฒนาด้วย **React Native** และ **Expo Router** รองรับทั้ง Android และ iOS

---

## 🚀 การติดตั้งและเริ่มพัฒนา (Getting Started)

### 1. ติดตั้ง Dependencies
```bash
npm install
```

### 2. ตั้งค่า Environment Variables (ถ้าต้องการปรับแต่ง)
คัดลอกไฟล์ `.env.example` เป็น `.env`:
```bash
cp .env.example .env
```
- `EXPO_PUBLIC_PAYMENT_API_URL`: URL ชี้ไปยังเซิร์ฟเวอร์ชำระเงิน (Backend)
- `EXPO_PUBLIC_SUPABASE_URL`: Supabase URL
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`: Supabase Publishable Anon Key

### 3. รันแอปพลิเคชันในเครื่อง
```bash
npx expo start
```
- กด `a` เพื่อเปิดบน Android Emulator / อุปกรณ์จริง
- กด `i` เพื่อเปิดบน iOS Simulator
- สแกน QR Code ด้วยแอป **Expo Go** หรือ **Development Build**

---

## 📂 โครงสร้างโฟลเดอร์หลัก
- `src/app/(tabs)/`: หน้าจอแท็บหลักของผู้ใช้ (หน้าแรก, ร้านค้า, ตะกร้าสินค้า, โปรไฟล์)
- `src/app/`: หน้าจอการทำงานเฉพาะทาง เช่น สมัครเปิดร้าน, จัดการออเดอร์, ยืนยัน OTP, ชำระเงิน
- `src/lib/`: ไคลเอนต์ Supabase, การจัดเก็บ Token เข้ารหัส และยูทิลิตี้ระบบ

👉 **ดูรายละเอียดระบบและการทำงานทั้งหมดได้ที่**: [APP-SYSTEMS.md](../APP-SYSTEMS.md)
