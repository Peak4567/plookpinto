---
title: "PlookPinto Master Knowledge Hub (MOC)"
type: hub
status: active
tags:
  - moc
  - index
  - architecture
created: 2026-10-30
updated: 2026-10-31
related:
  - "[[APP-SYSTEMS]]"
  - "[[WEB-ADMIN-SYSTEMS]]"
  - "[[GLOSSARY]]"
---

# 🧭 PlookPinto Master Knowledge Hub (ศูนย์กลางโครงข่ายระบบ)

ยินดีต้อนรับสู่ศูนย์กลางระบบ **PlookPinto (ปลูกปิ่นโต)** — แพลตฟอร์มการซื้อขายและกระจายผลผลิตทางการเกษตรคุณภาพสูงจากสวนเกษตรกรไทยสู่ผู้บริโภค พร้อมระบบตรวจสอบมาตรฐานผลผลิตและการชำระเงินผ่าน Escrow

---

## 🗺️ แผนผังภาพรวมระบบ (Core Architecture Map)

```mermaid
graph TD
    MOC["[[MOC|🧭 ศูนย์กลางระบบ PlookPinto]]"]

    %% Pillar 1: Mobile App
    subgraph AppSide ["📱 ฝั่งแอปพลิเคชันมือถือ (Mobile App)"]
        APP["[[APP-SYSTEMS|📱 ระบบแอปพลิเคชันมือถือ]]"]
        APP_B["🛒 ระบบผู้ซื้อ & ตะกร้าสินค้า"]
        APP_F["🌾 ระบบร้านค้าเกษตรกร & สต็อก"]
        APP_E["💳 ชำระเงิน QR Escrow & จุดรับสินค้า"]
        APP --> APP_B
        APP --> APP_F
        APP --> APP_E
    end

    %% Pillar 2: Web Admin
    subgraph WebSide ["💻 ฝั่งเว็บแอดมิน (Pinto Agri-Hub)"]
        WEB["[[WEB-ADMIN-SYSTEMS|💻 ระบบเว็บแอดมิน]]"]
        WEB_D["📊 แดชบอร์ด & Live KRI Inbound Chart"]
        WEB_S["🔍 ตรวจสอบร้านค้า (Shop Review)"]
        WEB_P["💰 ตรวจสลิป & รอบโอนเงิน Payouts"]
        WEB_H["🛡️ ตรวจสุขภาพ DB & สิทธิ์ Matrix RBAC"]
        WEB --> WEB_D
        WEB --> WEB_S
        WEB --> WEB_P
        WEB --> WEB_H
    end

    %% Central Knowledge & Operations
    GLOSSARY["[[GLOSSARY|📚 พจนานุกรมคำศัพท์ทางการ]]"]
    TODO["[[OWNER-TODO|🔴 เช็กลิสต์ด่วนสำหรับเจ้าของ]]"]
    DEPLOY["[[AUTH-DEPLOY-STEPS|⚡ คู่มือขึ้นระบบจริง]]"]

    MOC ==> APP
    MOC ==> WEB
    MOC --> GLOSSARY
    MOC --> TODO
    MOC --> DEPLOY
```

---

## 1. 📱 ระบบแอปพลิเคชันมือถือ (Mobile App)
👉 **ดูรายละเอียดทั้งหมดที่**: [[APP-SYSTEMS|เอกสารสรุประบบแอปพลิเคชันมือถือ (APP-SYSTEMS)]]

พัฒนาด้วย **React Native + Expo Router** สำหรับผู้ซื้อและเกษตรกร:
- **สำหรับผู้ซื้อ (Buyers)**: ค้นหาผลผลิตเกษตร, ตะกร้าสินค้า, ชำระเงินผ่าน PromptPay QR (ระบบ Escrow ปลอดภัย), เลือกรับผลผลิตที่โรงเรียน (จุดรับสินค้าประตู 7) หรือส่งไปรษณีย์ไทย
- **สำหรับเกษตรกร (Farmers)**: สมัครเปิดร้านยื่นเอกสารฟาร์ม, จัดการผลผลิตและสต็อก Real-time, สแกนบาร์โค้ดพัสดุ, ผูกบัญชีธนาคารรับเงินส่วนแบ่ง

---

## 2. 💻 ระบบเว็บแอดมิน (Pinto Agri-Hub Web Admin)
👉 **ดูรายละเอียดทั้งหมดที่**: [[WEB-ADMIN-SYSTEMS|เอกสารสรุประบบเว็บแอดมิน (WEB-ADMIN-SYSTEMS)]]

พัฒนาด้วย **Next.js 15 (App Router) + Tailwind CSS + Supabase SSR** ในธีม Flat Darklock (#101010):
- **Dashboard & Live KRI Chart**: มอนิเตอร์ผลผลิตเข้าตามสัปดาห์/เดือน/ปี พร้อมระบบ Sparse Bucket Padding กันแท่งกราฟแหว่ง
- **Shop Review**: ตรวจสอบมาตรฐานฟาร์ม (GAP, Organic) ก่อนอนุมัติเปิดร้าน
- **Slips & Payouts**: หน้าจอ Dual-pane ตรวจสลิปโอนเงิน และระบบสร้างรอบโอนเงิน Payout ให้เกษตรกร
- **Database Diagnostics**: หน้าจอตรวจเช็ก Latency และสถานะตารางสดของ Supabase
- **Matrix RBAC**: ควบคุมสิทธิ์ละเอียดระหว่าง Super Admin, Admin และ Staff

---

## 3. 🚀 เอกสารและคู่มือปฏิบัติการจริง
- [[GLOSSARY|พจนานุกรมคำศัพท์ทางการของโดเมน PlookPinto]]: นิยามศัพท์มาตรฐานของระบบ
- [[OWNER-TODO|เช็กลิสต์งานเร่งด่วนสำหรับเจ้าของระบบ]]: รายการงานที่ต้องทำบน Supabase Dashboard จริง
- [[AUTH-DEPLOY-STEPS|คู่มือการขึ้นระบบ Auth และรัน 28 Migrations]]: ลำดับการ Cutover และติดตั้งระบบจริง
