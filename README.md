# PlookPinto (ปลูกปิ่นโต)

แพลตฟอร์มการซื้อขายและกระจายผลผลิตทางการเกษตรคุณภาพสูงจากสวนเกษตรกรไทยสู่ผู้บริโภค พร้อมระบบตรวจสอบมาตรฐานผลผลิตและการชำระเงินผ่าน Escrow

---

## 🧭 ภาพรวมระบบและเอกสารหลัก (System Overview & Knowledge Hub)

โปรเจกต์นี้รองรับทั้งการอ่านบน **GitHub** และการเปิดเป็น **Obsidian Vault** เพื่อดู Graph View ความเชื่อมโยงของระบบ:

- 🧭 **แผนที่ศูนย์กลางระบบ (Map of Content)**: [MOC.md](MOC.md)
- 📱 **ระบบแอปพลิเคชันมือถือ (Mobile App)**: [APP-SYSTEMS.md](APP-SYSTEMS.md) *(React Native + Expo Router สำหรับผู้ซื้อและเกษตรกร)*
- 💻 **ระบบเว็บแอดมินหลังบ้าน (Pinto Agri-Hub)**: [WEB-ADMIN-SYSTEMS.md](WEB-ADMIN-SYSTEMS.md) *(Next.js 15 Web Admin สำหรับเจ้าหน้าที่และผู้บริหาร)*
- 📚 **พจนานุกรมคำศัพท์ทางการของระบบ (Domain Glossary)**: [GLOSSARY.md](GLOSSARY.md)
- 🤖 **คู่มือแนวทางการพัฒนาสำหรับ AI Agent**: [AGENTS.md](AGENTS.md)

---

## 🚀 คู่มือการปฏิบัติงานจริงและการขึ้นระบบ (Operational Runbooks)

- 🔴 **เช็กลิสต์ด่วนสำหรับเจ้าของระบบ**: [OWNER-TODO.md](OWNER-TODO.md) *(รีเซ็ตรหัสผ่าน DB, แก้ปัญหาหน้าต่างแอปแจ้งอัปเดตค้าง, หมุน API Key)*
- ⚡ **คู่มือการขึ้นระบบ Auth และรัน 28 Migrations**: [AUTH-DEPLOY-STEPS.md](AUTH-DEPLOY-STEPS.md) *(ลำดับการติดตั้ง Supabase Auth, OTP, RLS Cutover บนฐานข้อมูลจริง)*
- 📲 **ข้อกำหนดระบบยืนยันตัวตน OTP (SMS & Email)**: [OTP.md](OTP.md)

---

## 🔧 เอกสารการเชื่อมต่อทางเทคนิค (Technical Integration)

- 🔐 **การออกแบบระบบล็อกอินใหม่**: [docs/AUTH-MIGRATION-DESIGN.md](docs/AUTH-MIGRATION-DESIGN.md)
- 💳 **คู่มือติดตั้งเซิร์ฟเวอร์ชำระเงิน (KBank / PromptPay Escrow)**: [docs/PAYMENT_SERVER_SETUP.md](docs/PAYMENT_SERVER_SETUP.md)
- 📋 **แผนการพอร์ตระบบเวอร์ชัน 3**: [docs/PORT-V3-PLAN.md](docs/PORT-V3-PLAN.md)
- 🔌 **ข้อตกลง API สัญญาณและ RPC Registry**: [docs/INTEGRATION-NOTES.md](docs/INTEGRATION-NOTES.md)

---

## 💻 การติดตั้งและเริ่มรันระบบในเครื่อง (Getting Started)

### 1. ฝั่งเว็บแอดมิน (Pinto Agri-Hub)
```bash
cd plookpinto-admin
npm install
npm run dev
# เปิดเบราว์เซอร์ที่ http://localhost:3000
```

### 2. ฝั่งแอปพลิเคชันมือถือ (Mobile App)
```bash
cd plookpinto-frontend
npm install
npx expo start
```

### 3. ฝั่งเซิร์ฟเวอร์ชำระเงิน (Payment Server)
```bash
cd plookpinto-backend
npm install
npm run dev
```
