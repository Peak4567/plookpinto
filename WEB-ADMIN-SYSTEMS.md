---
title: "ระบบเว็บแอดมิน Pinto Agri-Hub (Web Admin Overview)"
type: spec
status: active
tags:
  - web
  - admin
  - dashboard
  - nextjs
created: 2026-10-31
related:
  - "[[MOC]]"
  - "[[APP-SYSTEMS]]"
  - "[[GLOSSARY]]"
---

# 💻 ระบบเว็บแอดมิน Pinto Agri-Hub (Pinto Agri-Hub Web Admin)

ศูนย์กลางการควบคุมและบริหารจัดการระบบ PlookPinto สำหรับ**ผู้บริหารและเจ้าหน้าที่ (Admins & Staff)** พัฒนาด้วย **Next.js 15 (App Router) + Tailwind CSS + Supabase SSR** ภายใต้คอนเซปต์ **Flat Dark Design (#101010)**

---

## 🧭 โครงสร้าง 9 โมดูลหลักในเว็บแอดมิน

```mermaid
graph TD
    Hub["💻 Pinto Agri-Hub Web Admin"]

    subgraph Operation ["📊 การติดตามและจัดการผลผลิต"]
        M1["1. แดชบอร์ดภาพรวม & Live KRI Chart"]
        M2["2. ตรวจสอบร้านค้า (Shop Review)"]
        M3["3. จัดการผลผลิต (Produce Catalog)"]
        M4["4. คำสั่งซื้อ & โลจิสติกส์ (Orders)"]
    end

    subgraph Financial ["💰 การเงินและการตรวจสอบ"]
        M5["5. ตรวจสอบสลิปธนาคาร (Slips)"]
        M6["6. รอบการโอนเงิน (Payout Batches)"]
    end

    subgraph SecurityControl ["🛡️ สิทธิ์ ความปลอดภัย และระบบ"]
        M7["7. จัดการผู้ใช้ & สิทธิ์ (Matrix RBAC)"]
        M8["8. แชทและการร้องเรียน (Chat & Issues)"]
        M9["9. ตรวจสุขภาพฐานข้อมูล (DB Diagnostics)"]
    end

    Hub --> Operation
    Hub --> Financial
    Hub --> SecurityControl
```

---

## 1. 📊 โมดูลการปฏิบัติการและผลผลิต (Operations & Produce)

1. **แดชบอร์ดภาพรวม (Overview Dashboard & Live KRI Chart)**:
   - **Live KRI Inbound Chart**: กราฟแสดงปริมาณผลผลิตการเกษตรที่ส่งเข้ามายังระบบแบบ Real-time
   - สามารถเลือกดูตามช่วงเวลาได้: **สัปดาห์นี้ (Weekly), เดือนนี้ (Monthly), ปีนี้ (Yearly)**
   - ระบบ **Sparse Bucket Padding** ช่วยเติมเต็มวัน/เดือนที่ไม่มีออเดอร์ให้เป็น 0 ทำให้กราฟเรียงตัวสวยงามไม่แหว่ง
2. **ระบบตรวจสอบและอนุมัติร้านค้า (Shop Review & Farm Audits)**:
   - ตรวจสอบเอกสารสิทธิ์ที่ดิน, ใบรับรองมาตรฐานเกษตร (GAP, PGS, Organic Thailand)
   - หน้าจออนุมัติ (Approve) หรือปฏิเสธ (Reject) พร้อมระบุเหตุผลให้เกษตรกรทราบ
3. **ระบบแคตตาล็อกผลผลิต (Produce Catalog)**:
   - ควบคุมประเภทผลผลิต กำหนดหมวดหมู่ผลไม้/พืชผัก และควบคุมมาตรฐานสินค้า
4. **ระบบจัดการคำสั่งซื้อ (Order & Logistics Management)**:
   - ตรวจสอบสถานะคำสั่งซื้อทั้งหมด การจัดเตรียมสินค้า และสถานะการจัดส่ง
   - ติดตามการรับสินค้าที่โรงเรียน (จุดรับสินค้าประตู 7)

---

## 2. 💰 โมดูลการเงินและการตรวจสอบสลิป (Finance & Slips)

1. **ระบบตรวจสลิปโอนเงิน (Slip Verification Inspector)**:
   - หน้าจอตรวจสอบสลิปการชำระเงินของผู้ซื้อแบบ Dual-Pane
   - เปรียบเทียบยอดเงินในสลิปกับยอดคำสั่งซื้อจริงเพื่ออนุมัติปล่อยเงินเข้าสู่ระบบ Escrow
2. **ระบบรอบโอนเงินให้เกษตรกร (Payout Batches & Financial Reports)**:
   - สรุปยอดเงินคำสั่งซื้อที่เสร็จสิ้นสมบูรณ์
   - สร้างรอบการโอนเงิน (Payout Batch) สำหรับตัดจ่ายเงินค่าผลผลิตเข้าบัญชีธนาคารของเกษตรกรอย่างถูกต้อง

---

## 3. 🛡️ โมดูลความปลอดภัยและระบบหลังบ้าน (Governance & Diagnostics)

1. **ระบบจัดการผู้ใช้และสิทธิ์แบบเมทริกซ์ (Granular Matrix RBAC)**:
   - แยกสิทธิ์การเข้าถึงชัดเจน: **Super Admin** (ดูแลทุกอย่าง), **Admin** (ดูแลการเงิน/อนุมัติร้าน), **Staff** (ตรวจรับสินค้า/QC)
   - มีระบบล็อกความปลอดภัยป้องกันไม่ให้ปลด Super Admin คนสุดท้าย
2. **ระบบแชทและจัดการข้อร้องเรียน (Chat & Issues)**:
   - แชทติดต่อสื่อสารโดยตรงกับร้านค้าเกษตรกรเพื่อสอบถามข้อมูลผลผลิต
   - ติดตามและรับเรื่องร้องเรียนกรณีผลผลิตเสียหายหรือตกหล่น
3. **ระบบตรวจสอบสุขภาพฐานข้อมูลแบบสด (Database & Supabase Health Diagnostics)**:
   - หน้าจอพิเศษที่ `/settings/database` ตรวจสอบสถานะการเชื่อมต่อ Supabase สด
   - วัดค่า Latency (มิลลิวินาที) แบบ Real-time และตรวจสถานะตารางหลักทั้ง 18 ตาราง
