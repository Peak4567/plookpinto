# 📱 PlookPinto Mobile Frontend (Expo / React Native)

แอปพลิเคชันมือถือ PlookPinto พัฒนาด้วย React Native (Expo SDK 57), Expo Router, TailwindCSS (NativeWind) และ Supabase

---

## ⚡ รันโปรเจกต์แบบคำสั่งเดียว (Single Command)
แนะนำให้เปิด Terminal ที่โฟลเดอร์ Root (`/plookpinto`) แล้วรัน:
```bash
npm start
```
*(คำสั่งนี้จะติดตั้ง node_modules ให้ทุกโฟลเดอร์ และสตาร์ททั้ง Backend API และ Frontend Expo ให้อัตโนมัติทันที)*

---

## 🛠️ รันเฉพาะ Frontend อย่างเดียว
หากต้องการรันเฉพาะ Frontend (โดยรัน Backend แยกต่างหาก):
```bash
npm install
npm start
```

### ตัวเลือกการทดสอบ:
* **มือถือจริง (Expo Go)**: สแกน QR code บนหน้าจอผ่านแอป Expo Go (ต่อ Wi-Fi เดียวกัน ระบบจะต่อ Backend อัตโนมัติ)
* **Web Browser**: กดปุ่ม `w` ใน Terminal หรือพิมพ์ `npm run web`
* **Android Emulator**: กดปุ่ม `a` ใน Terminal หรือพิมพ์ `npm run android`
* **iOS Simulator**: กดปุ่ม `i` ใน Terminal หรือพิมพ์ `npm run ios`

---

## ⚙️ การตั้งค่า Environment (`.env`)
ดูตัวอย่างการตั้งค่าได้ที่ไฟล์ [`.env.example`](.env.example):
```env
# URL หลังบ้าน (ปล่อยว่างไว้เพื่อให้ระบบตรวจหา IP อัตโนมัติ)
EXPO_PUBLIC_API_URL=

# Supabase URL & Key สำหรับ Query และ Storage
EXPO_PUBLIC_SUPABASE_URL=https://ppuuyzsyroexgoluabon.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q
```
> คู่มือระบบและภาพรวมทั้งหมดอยู่ที่ [README.md หลักของโปรเจกต์](../README.md)
