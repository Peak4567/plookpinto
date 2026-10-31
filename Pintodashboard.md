# Pinto Agri-Hub: เอกสารสรุปสถาปัตยกรรมระบบ โฟลว์ข้อมูล และชุดสไลด์นำเสนอเว็บแอดมิน
> **PlookPinto Centralized Agricultural Web Admin Portal**  
> เอกสารฉบับนี้จัดทำขึ้นเพื่ออธิบายโครงสร้างทางวิศวกรรมซอฟต์แวร์ กลไกการไหลของข้อมูล (Data Flow) ฐานข้อมูลทั้งหมด และรายละเอียดหน้าจอการทำงาน เพื่อใช้เป็นคู่มืออ้างอิงและใช้จัดเตรียมสไลด์นำเสนอต่ออาจารย์ที่ปรึกษา / คณะกรรมการ

---

## สารบัญ (Table of Contents)
1. [ภาษาและเทคโนโลยีที่ใช้ในการพัฒนา (Programming Languages & Tech Stack)](#1-ภาษาและเทคโนโลยีที่ใช้ในการพัฒนา-programming-languages--tech-stack)
2. [สถาปัตยกรรมระบบและกลไกการทำงาน (System Architecture & Mechanics)](#2-สถาปัตยกรรมระบบและกลไกการทำงาน-system-architecture--mechanics)
3. [ผังฐานข้อมูลและข้อมูลที่ใช้งานทั้งหมด (Database Architecture & 18 Tables)](#3-ผังฐานข้อมูลและข้อมูลที่ใช้งานทั้งหมด-database-architecture--18-tables)
4. [แผนผังการไหลของข้อมูล (Data Flow Diagrams)](#4-แผนผังการไหลของข้อมูล-data-flow-diagrams)
5. [รายละเอียดการทำงานของหน้าเว็บทั้ง 15 หน้า (Detailed Web Modules Walkthrough)](#5-รายละเอียดการทำงานของหน้าเว็บทั้ง-15-หน้า-detailed-web-modules-walkthrough)
6. [โครงสร้างหัวข้อสำหรับจัดทำสไลด์นำเสนอ (Slide Deck Outline)](#6-โครงสร้างหัวข้อสำหรับจัดทำสไลด์นำเสนอ-slide-deck-outline)

---

## 1. ภาษาและเทคโนโลยีที่ใช้ในการพัฒนา (Programming Languages & Tech Stack)

ระบบ Pinto Agri-Hub Web Admin พัฒนาขึ้นด้วยเทคโนโลยีเว็บยุคใหม่ (Modern Web Technologies) ที่เน้นประสิทธิภาพ ความปลอดภัยของข้อมูล และความเร็วในการตอบสนอง:

| หมวดหมู่ | เทคโนโลยี / ภาษา | เวอร์ชัน / รายละเอียด | หน้าที่และบทบาทในระบบ |
|:---|:---|:---:|:---|
| **ภาษาหลัก (Languages)** | **TypeScript** | v5.x | ภาษาหลักที่ใช้พัฒนาทั้งฝั่ง Frontend และ Backend Actions มีระบบ Static Typing ป้องกันข้อผิดพลาด Runtime Type Error 100% |
| | **SQL (PostgreSQL)** | v15+ | ภาษาสอบถามข้อมูลสำหรับออกแบบตาราง, Foreign Keys, Indexes, Constraints, Triggers และ RLS บน Supabase |
| | **HTML5 & CSS3** | Modern Standards | โครงสร้างหน้าเว็บ Semantic Markup และการจัดการสไตล์ |
| **เว็บเฟรมเวิร์ก (Framework)** | **Next.js (App Router)** | v16.4.3 | ฟูลสแตกเฟรมเวิร์ก ทำงานด้วย **Turbopack** Engine รองรับ Server Components, Server Actions และระบบ Dynamic Route Matching |
| | **React** | v19.0.0 | ไลบรารีส่วนติดต่อผู้ใช้ (UI Library) รองรับ Concurrent Rendering, Hooks (`useState`, `useEffect`) และ State Transitions |
| **ฐานข้อมูล & แบ็กเอนด์** | **Supabase (BaaS)** | Cloud Platform | โฮสต์ฐานข้อมูล PostgreSQL แท้ รองรับ REST API, Auth GoTrue, Storage Buckets และ Realtime Telemetry |
| **การจัดรูปแบบ & สไตล์ (Styling)** | **Tailwind CSS** | v4.x | Utility-First CSS สำหรับออกแบบดีไซน์ซิสเต็ม Flat Dark Theme ควมคุมความเข้มของสีและกริดแบบ responsive |
| | **Lucide React** | v1.16.x | ชุดไอคอนเวกเตอร์ SVG น้ำหนักเบา คมชัดทุกความละเอียด |
| **การทดสอบ & ตรวจสอบ** | **Node.js Native Test Runner** | Node.js v24 (`node:test`, `node:assert/strict`) | ชุดทดสอบ Unit & Integration Test ในตัว รันได้รวดเร็วโดยไม่ต้องพึ่งพา Jest หรือ Vitest ขนาดใหญ่ |
| | **TypeScript Compiler (`tsc`)** | Strict Mode | ตรวจสอบความถูกต้องของ Type ทั้งโปรเจกต์ (`npx tsc --noEmit`) |

---

## 2. สถาปัตยกรรมระบบและกลไกการทำงาน (System Architecture & Mechanics)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                       PINTO AGRI-HUB WEB ADMIN                          │
│                      (Next.js 16.4.3 App Router)                        │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │
                    Next.js Server Actions (Node.js Engine)
         (src/app/actions: users, orders, slips, finance, health, etc.)
                                     │
                   HTTPS Encrypted REST / RPC Protocols
                                     │
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                        SUPABASE POSTGRESQL CLUSTER                      │
│                  (Project ID: ppuuyzsyroexgoluabon)                     │
│  - 18 Relational Tables with Foreign Keys & Strict Check Constraints   │
│  - PostgreSQL DDL Grants (anon, authenticated, service_role)            │
│  - Real-time Cold-Chain Telemetry & Audit Logs                          │
└─────────────────────────────────────────────────────────────────────────┘
```

### กลไกการทำงานหลัก (Key Mechanisms):
1. **Server Actions แทนการสร้าง REST API ซ้ำซ้อน**:
   - ระบบไม่จำเป็นต้องสร้าง Express หรือ NestJS แยกเป็น API Layer ต่างหาก แต่ใช้ **Next.js Server Actions** (`"use server"`) ซึ่งรันโค้ดบน Node.js ฝั่ง Server ปลอดภัยจาก Browser
   - สื่อสารกับ Supabase ผ่าน Client ที่เข้ารหัส TLS/SSL ป้องกันการรั่วไหลของ Connection String หรือ Credential
2. **ระบบสิทธิ์แบบ Granular Matrix RBAC**:
   - ไม่ได้ใช้ระบบสิทธิ์แบบ Role String เดี่ยวๆ แต่แบ่งเป็น 4 บทบาทหลัก (Super Admin, Audit Manager, Finance, Support Staff)
   - แต่ละบทบาทมีการกำหนดสิทธิ์ 4 มิติ (`can_read`, `can_write`, `can_approve`, `can_delete`) ครอบคลุม 11 โมดูลในระบบ
3. **Hybrid User Provisioning**:
   - ระบบรองรับการทำงานทั้งสองโหมด: หากมี `SUPABASE_SERVICE_ROLE_KEY` จะสร้างบัญชีใน Supabase Auth + ตาราง `public.users` พร้อมกัน แต่หากไม่มี จะสร้างและบันทึกลงตาราง `public.users` ได้โดยตรง เพื่อความยืดหยุ่นในสภาพแวดล้อมที่ต่างกัน
4. **ดีไซน์ซิสเต็ม Flat Dark Elevation (ADR 0008)**:
   - ใช้โทนสีถ่าน Charcoal (`#101010`) ไร้เงาสะท้อน (`shadow-none`) ทั้งระบบ โดยสร้างมิติความลึกด้วยระดับสีพื้นผิว 5 ชั้น (Layer 0 Canvas ถึง Layer 4 Active/Hover)

---

## 3. ผังฐานข้อมูลและข้อมูลที่ใช้งานทั้งหมด (Database Architecture & 18 Tables)

ฐานข้อมูลของ Pinto Agri-Hub ถูกออกแบบเชิงสัมพันธ์ (Relational Database Schema) ครอบคลุม **18 ตาราง** ดังต่อไปนี้:

```
                                [users]
                                   │
         ┌─────────────────────────┼─────────────────────────┐
         │ 1:N                     │ 1:1                     │ 1:N
         ▼                         ▼                         ▼
      [orders]                  [shops]                  [tickets]
         │                         │                         │
         ├──────────────┐          └───────────┐             │
         │ 1:N          │ 1:1                  │ 1:N         │
         ▼              ▼                      ▼             ▼
   [order_items]    [payments]             [products]  [conversations]
                        │                                    │
                        ▼                                    ▼
                    [payouts]                            [messages]
```

### รายละเอียดโครงสร้างตารางทั้ง 18 ตาราง:

| ลำดับ | ชื่อตาราง (Table Name) | รายละเอียดข้อมูลที่จัดเก็บ | ฟิลด์สำคัญ (Key Columns) |
|:---:|:---|:---|:---|
| 1 | `users` | บัญชีผู้ใช้งานระบบทั้งหมด (ผู้ซื้อ, เกษตรกร, แอดมิน, เจ้าหน้าที่) | `id`, `username`, `email`, `level`, `admin_role_id`, `status`, `wallet_balance` |
| 2 | `shops` | ข้อมูลร้านค้าและฟาร์มเกษตรกร พร้อมคำขอรับรองมาตรฐาน | `id`, `user_id`, `shop_name`, `status`, `category`, `address`, `reason` |
| 3 | `products` | แคตตาล็อกผลผลิตเกษตรปลอดภัย สต็อกสินค้า และราคา | `id`, `name`, `price`, `stock`, `status`, `added_by`, `sold` |
| 4 | `orders` | รายการคำสั่งซื้อผลผลิต ที่อยู่จัดส่ง และสถานะเงิน Escrow | `id`, `order_no`, `user_id`, `total_amount`, `status`, `shipping_address`, `seller_username` |
| 5 | `order_items` | รายการผลผลิตย่อยในแต่ละออเดอร์ พร้อมราคาและจำนวน | `id`, `order_id`, `product_id`, `product_name`, `qty`, `price`, `subtotal` |
| 6 | `payments` | ประวัติการชำระเงิน ตรวจสลิป ยอดโอน และเลขอ้างอิง PromptPay | `id`, `user_id`, `amount`, `status`, `provider`, `provider_ref`, `paid_at` |
| 7 | `payouts` | รอบโอนเงินให้เกษตรกรหลังหักค่าธรรมเนียมและผ่าน QC | `id`, `order_id`, `recipient_user_id`, `amount`, `status`, `bank_code`, `account_no` |
| 8 | `tickets` | เคสข้อพิพาท คำร้องเรียนสินค้าเสียหาย และการขอชดเชย | `id`, `ticket_no`, `user_id`, `order_id`, `type`, `subject`, `message`, `status` |
| 9 | `kri_threshold_rules` | เกณฑ์ควบคุมคุณภาพ KRI (อุณหภูมิห้องเย็น, ความหวาน Brix, คืนสินค้า) | `key`, `category`, `title`, `value` (JSONB) |
| 10 | `shipment_cold_chain_logs` | บันทึกเซ็นเซอร์อุณหภูมิของรถขนส่งห้องเย็นแบบเรียลไทม์ | `id`, `logistics_code`, `waybill_number`, `sensor_temp`, `status`, `recorded_at` |
| 11 | `conversations` | ห้องสนทนาฝ่ายบริการลูกค้าและแชทกับเกษตรกร | `id`, `user_id`, `status`, `needs_admin`, `updated_at` |
| 12 | `messages` | ข้อความแชทโต้ตอบระหว่างแอดมินกับเกษตรกร/ร้านค้า | `id`, `conversation_id`, `sender_type`, `message`, `is_read`, `created_at` |
| 13 | `system_settings` | การตั้งค่านโยบายเวอร์ชันระบบ และสวิตช์โหมดบำรุงรักษา | `id`, `latest_version`, `min_supported_version`, `is_maintenance_mode` |
| 14 | `ai_settings` | คอนฟิกผู้ช่วย AI อัจฉริยะ (Model ID, Temperature, System Prompt) | `id`, `model_id`, `temperature`, `max_tokens`, `extra_system_prompt` |
| 15 | `legal_documents` | เอกสารข้อกำหนดการใช้งาน นโยบายความเป็นส่วนตัว และ MOU เกษตรกร | `id`, `doc_type`, `version`, `title`, `content_md`, `published_at` |
| 16 | `home_banners` | แบนเนอร์ประชาสัมพันธ์และโปรโมชันหน้าแรก | `id`, `image_url`, `is_active`, `created_at` |
| 17 | `admin_roles` | ตารางบทบาทแอดมิน (Super Admin, Audit, Finance, Support) | `id`, `name`, `department`, `created_at` |
| 18 | `admin_role_permissions` | ตารางจับคู่สิทธิ์ 4 มิติ รายโมดูลของแต่ละบทบาท | `role_id`, `module_key`, `can_read`, `can_write`, `can_approve`, `can_delete` |

---

## 4. แผนผังการไหลของข้อมูล (Data Flow Diagrams)

### โฟลว์ที่ 1: วงจรชีวิตคำสั่งซื้อและการตรวจสอบสลิปเงินโอน (Order & Escrow Payment Lifecycle)
แสดงกระบวนการตั้งแต่ผู้ซื้อสั่งสินค้า จนกระทั่งเงินถูกส่งต่อไปยังบัญชีของเกษตรกรอย่างปลอดภัย:

```mermaid
sequenceDiagram
    autonumber
    actor Buyer as ผู้ซื้อ (Buyer)
    participant Orders as orders / order_items
    participant Payments as payments (PromptPay)
    actor Admin as เจ้าหน้าที่แอดมิน (Web Admin)
    participant Payouts as payouts (รอบโอน)
    actor Farmer as เกษตรกร (Farmer)

    Buyer->>Orders: สั่งซื้อผลผลิตสด (Status: pending_payment)
    Buyer->>Payments: โอนเงิน PromptPay พร้อมแนบสลิป
    Note over Orders,Payments: ระบบหน่วงเงินไว้ในระบบ Escrow
    Admin->>Payments: ตรวจสอบยอดเงินและสลิปที่หน้า /slips
    Admin->>Orders: กดยืนยันชำระเงิน (ปรับ Status เป็น paid)
    Note over Orders: ศูนย์ KRI ขนส่งสินค้าด้วยรถห้องเย็น 2-4°C
    Buyer->>Orders: ได้รับสินค้าและผ่านการตรวจสอบ QC
    Orders->>Payouts: บันทึกยอดเงินสุทธิเข้าคิวรอโอน (seller_payout)
    Admin->>Payouts: ตรวจสอบและกดอนุมัติรอบโอนที่หน้า /reports
    Payouts->>Farmer: โอนเงินเข้าบัญชีธนาคารเกษตรกรสำเร็จ
```

---

### โฟลว์ที่ 2: วงจรการตรวจรับรองฟาร์มและมาตรฐานเกษตร (Farm Audit & Verification Lifecycle)
แสดงขั้นตอนที่เกษตรกรยื่นขอเปิดร้าน จนแอดมินอนุมัติให้สามารถวางจำหน่ายผลผลิตได้:

```mermaid
flowchart TD
    A["เกษตรกรยื่นคำขอเปิดร้านพร้อมเอกสารรับรอง GAP/Organic"] --> B[("บันทึกข้อมูลลงตาราง public.shops (Status: pending)")]
    B --> C["ระบบ Sidebar Telemetry ดึงยอดแจ้งเตือน Farm Audits: +1"]
    C --> D["แอดมินคลิกเมนู Farm Audits (/stores/audits)"]
    D --> E{"แอดมินตรวจสอบเอกสารและแปลงปลูก"}
    E -- "ข้อมูลถูกต้อง ผ่านมาตรฐาน" --> F["กดปุ่ม 'อนุมัติ' (Approve)"]
    F --> G[("อัปเดต shops.status = 'approved'")]
    G --> H["ร้านค้าเปิดจำหน่ายผลผลิตได้ทันทีในระบบ"]
    E -- "เอกสารไม่สมบูรณ์ หรือไม่ผ่านเกณฑ์" --> I["กดปุ่ม 'ปฏิเสธ' พร้อมกรอกเหตุผล"]
    I --> J[("อัปเดต shops.status = 'rejected' และบันทึก reason")]
    J --> K["แจ้งเตือนเกษตรกรเพื่อแก้ไขเอกสารยื่นใหม่"]
```

---

### โฟลว์ที่ 3: ระบบตรวจจับอุณหภูมิห้องเย็นและการเคลมสินค้า (Cold-Chain Telemetry & Dispute Claim)
แสดงการเชื่อมต่อระหว่างเซ็นเซอร์ IoT, การแจ้งเตือนบน Header, และการเปิดเคสเคลมสินค้า:

```mermaid
flowchart LR
    S["เซ็นเซอร์รถห้องเย็น IoT"] -->|"ส่งอุณหภูมิทุก 5 นาที"| L[("shipment_cold_chain_logs")]
    L -->|"ตรวจพบอุณหภูมิ > 8°C"| K["KRI Alert Engine"]
    K -->|"แจ้งเตือนบนกระดิ่ง Header"| H["Header Notification Bell"]
    
    Buyer["ผู้ซื้อได้รับสินค้าช้ำ/เสียหาย"] -->|"เปิดข้อพิพาทผ่านแอป"| T[("public.tickets (type: claim)")]
    T -->|"แสดงผลที่หน้าเคสข้อพิพาท"| I["หน้า Issue Claims (/chat/issues)"]
    I -->|"แอดมินตรวจสอบประวัติอุณหภูมิย้อนหลัง"| L
    I -->|"แอดมินกดรับเรื่องและดำเนินการชดเชย"| R["อนุมัติเคลม / คืนเงิน Escrow"]
```

---

## 5. รายละเอียดการทำงานของหน้าเว็บทั้ง 15 หน้า (Detailed Web Modules Walkthrough)

| หน้าเว็บ / เส้นทาง URL | บทบาทและหน้าที่การทำงาน (Functionality) | องค์ประกอบหน้าจอ (UI Elements) | ตารางฐานข้อมูลที่เชื่อมโยง |
|:---|:---|:---|:---|
| **1. Overview** (`/`) | หน้าแรกสรุปภาพรวมการดำเนินงานของแพลตฟอร์มทั้งระบบ | การ์ด KPI 4 ตัวบนสุด, กราฟแนวโน้ม, สรุปสถานะฟาร์มรอตรวจ | `shops`, `products`, `orders`, `users`, `shipment_cold_chain_logs` |
| **2. Platform Users** (`/users`) | ศูนย์กลางจัดการบัญชีผู้ซื้อ เกษตรกร เจ้าหน้าที่ และผู้ดูแลระบบ | ตารางผู้ใช้, ช่องค้นหาอัจฉริยะ, ตัวกรองระดับ/สถานะ, ปุ่มสร้างผู้ใช้ใหม่ | `users`, `admin_roles`, `admin_role_permissions` |
| **3. Stores & Farms** (`/stores`) | จัดการข้อมูลร้านค้าเกษตรกร สัญญา Fair-Trade และสถานะร้าน | ตารางรายชื่อฟาร์ม, สลับสถานะเปิดร้าน/พักสวน, ปรับแก้ค่าคอมมิชชั่น | `shops`, `products`, `users` |
| **4. Farm Audits** (`/stores/audits`) | ศูนย์ตรวจสอบและอนุมัติมาตรฐานฟาร์ม (GAP / Organic Thailand) | การ์ดรายการคำขอรอตรวจ, เลขที่ใบรับรอง, ปุ่มอนุมัติ, ป๊อปอัปปฏิเสธพร้อมเหตุผล | `shops`, `users` |
| **5. Produce Orders** (`/orders`) | จัดการรายการสั่งซื้อผลผลิต ติดตามสถานะจัดส่ง และผู้รับสินค้า | ตารางคำสั่งซื้อ, ตัวกรองสถานะ (รอชำระ, ส่งแล้ว, สำเร็จ), เลข Waybill | `orders`, `order_items`, `users` |
| **6. Produce Catalog** (`/products`) | ทะเบียนคลังผลผลิตสด มาตรฐานการจัดเก็บ และสต็อกคงเหลือ | ตารางสินค้า, หมวดหมู่, สภาพห้องเย็น (2-4°C / 10°C), สถานะสต็อกใกล้หมด | `products`, `shops` |
| **7. Payment Slips** (`/slips`) | ตรวจสอบสลิปการโอนเงิน PromptPay ของออเดอร์ก่อนอนุมัติจัดส่ง | บัตรสลิปโอนเงิน, ยอดโอนเทียบยอดคำสั่งซื้อ, ปุ่มตรวจสอบและยืนยันการชำระ | `orders`, `payments`, `users` |
| **8. Finance & Reports** (`/reports`) | สรุปยอดขายรวม (GMV) กำไรสุทธิ และอนุมัติรอบโอนเงินให้เกษตรกร | แดชบอร์ดการเงิน, ตารางรอบโอนเงิน (Payout Batches), ป้ายสถานะรถห้องเย็น | `payments`, `payouts`, `shipment_cold_chain_logs` |
| **9. KRI & Logistics** (`/kri`) | ตั้งค่าเกณฑ์ความเสี่ยงและการควบคุมคุณภาพ Cold-Chain | แผงปรับอุณหภูมิห้องเย็น, เกณฑ์ความหวาน Brix, กำหนดเวลาส่งมอบและเคลม | `kri_threshold_rules` |
| **10. Store Chat** (`/chat/stores`) | ระบบแชทสดให้ความช่วยเหลือและติดต่อสื่อสารกับเกษตรกร | รายชื่อห้องสนทนาแยกตามฟาร์ม, ประวัติการส่งข้อความ, กล่องพิมพ์ตอบกลับ | `conversations`, `messages`, `users`, `shops` |
| **11. Issue Claims** (`/chat/issues`) | ศูนย์รับเรื่องร้องเรียน ข้อพิพาทผลผลิตเสียหาย และการเคลมสินค้า | ตารางคำร้องเรียน, ระดับความเร่งด่วน, ปุ่มรับเรื่อง, ปรับสถานะ Open / Resolved | `tickets`, `orders`, `users` |
| **12. System Settings** (`/settings`) | ตั้งค่าระบบทั่วไป กฎเกณฑ์เวอร์ชันแอป และโหมดปิดปรับปรุง | แดชบอร์ดตั้งค่าระบบ, ฟิลด์กำหนดเวอร์ชันล่าสุด/ขั้นต่ำ, ปุ่มบันทึก | `system_settings` |
| **13. AI Assistant Settings** (`/settings/ai`) | ปรับแต่งพารามิเตอร์โมเดล AI ผู้ช่วยเกษตรกรอัจฉริยะ | ตัวเลือกโมเดล (Gemini), ปรับอุณหภูมิความสร้างสรรค์, กล่องแก้ไข System Prompt | `ai_settings` |
| **14. CMS Legal Documents** (`/settings/cms`) | จัดการข้อกำหนด เงื่อนไขการใช้งาน (Terms) และบันทึกข้อตกลง MOU | ตัวเลือกประเภทเอกสาร, ตัวแก้ไข Markdown Editor, ตัวอย่างแสดงผล | `legal_documents` |
| **15. Database Diagnostics** (`/settings/database`) | แดชบอร์ดตรวจสอบสุขภาพการเชื่อมต่อ Supabase แบบเรียลไทม์ | การ์ด Latency, รายการตรวจสอบ 12 ตารางหลัก (Checklist), คอนโซลคัดลอก SQL แก้ไข | Supabase Diagnostics API |

---

## 6. โครงสร้างหัวข้อสำหรับจัดทำสไลด์นำเสนอ (Slide Deck Outline)

ตารางสรุปโครงสร้างหัวข้อสไลด์ 14 หน้า สำหรับนำไปจัดทำสไลด์นำเสนอต่ออาจารย์ที่ปรึกษา / คณะกรรมการ:

| สไลด์ที่ | หัวข้อสไลด์ (Slide Title) | ประเด็นและเนื้อหาสำคัญที่นำเสนอ (Key Points & Content) | หน้าเว็บที่เกี่ยวข้อง |
|:---:|:---|:---|:---:|
| **1** | **หน้าปกโครงการ (Title & Cover)** | • ชื่อระบบ: Pinto Agri-Hub (Centralized Operations & Web Admin Portal)<br>• ข้อมูลผู้จัดทำ: ชื่อ-นามสกุล, รหัสนักศึกษา, สาขาวิชา, ภาควิชา<br>• ข้อมูลอาจารย์ที่ปรึกษาโครงการ | - |
| **2** | **ที่มาและปัญหา (Problem Statement)** | • ปัญหาผลผลิตเกษตรสดเสียหายระหว่างการขนส่ง (Cold-Chain Gap)<br>• ความท้าทายในการตรวจสอบย้อนกลับมาตรฐาน GAP / Organic Thailand<br>• ปัญหาเกษตรกรถูกตัดคนกลางกดราคา และได้รับเงินล่าช้า | - |
| **3** | **ภาษาและเทคโนโลยีที่ใช้ (Tech Stack)** | • **Languages**: TypeScript, SQL (PostgreSQL), HTML5, CSS3<br>• **Frameworks**: Next.js 16.4.3 (App Router, Turbopack Engine), React 19<br>• **Database & Backend**: Supabase Cloud PostgreSQL 15+, REST API<br>• **Design System**: Tailwind CSS v4, Flat Charcoal Elevation (ADR 0008, ไร้เงา `shadow-none`) | - |
| **4** | **สถาปัตยกรรมระบบ (System Architecture)** | • สถาปัตยกรรม Next.js Server Actions สื่อสารตรงสู่ Supabase ไร้ API Middleware<br>• ความปลอดภัย Matrix RBAC (Read, Write, Approve, Delete ข้าม 11 โมดูล)<br>• นวัตกรรม Hybrid User Provisioning ทำงานได้ทั้งโหมด Auth API และตาราง Users | - |
| **5** | **โครงสร้างฐานข้อมูล (Database Relational Model)** | • แผนผังความสัมพันธ์ 18 ตาราง (ER-Diagram)<br>• การแบ่ง 4 คลัสเตอร์ตาราง: สิทธิ์ผู้ใช้, แคตตาล็อกและร้านค้า, คำสั่งซื้อและ Escrow, โลจิสติกส์ห้องเย็น | - |
| **6** | **การจัดการผู้ใช้และสิทธิ์ (Users & RBAC)** | • จัดการผู้ใช้ 4 กลุ่ม (เกษตรกร, ผู้ซื้อ, เจ้าหน้าที่, แอดมิน)<br>• ค้นหาอัจฉริยะ, กรองสิทธิ์, ระงับ/เปิดใช้งานบัญชี, และสร้างผู้ใช้ใหม่ | `/users` |
| **7** | **การตรวจรับรองมาตรฐานฟาร์ม (Stores & Audits)** | • ตรวจสอบใบรับรอง GAP / Organic จากกรมวิชาการเกษตร และภาพถ่ายแปลงปลูก<br>• ฟังก์ชันอนุมัติเปิดร้าน และป๊อปอัปปฏิเสธพร้อมบันทึกเหตุผลลงฐานข้อมูลจริง<br>• ควบคุมสัญญา Fair-Trade Commission (8–10%) | `/stores`<br>`/stores/audits` |
| **8** | **แคตตาล็อกผลผลิตและห้องเย็น (Produce Catalog)** | • ทะเบียนผลผลิตเกษตรปลอดภัย ราคาขาย และสต็อกคงเหลือ<br>• กำหนดสภาวะจัดเก็บ (ห้องเย็น 2–4°C หรือ 10°C) และคำนวณปริมาณสต็อกรวมเป็นตัน | `/products` |
| **9** | **การจัดการคำสั่งซื้อและตรวจสลิป (Orders & Slips)** | • ตรวจสอบสลิปโอนเงิน PromptPay เทียบกับยอดคำสั่งซื้อ<br>• กดยืนยันชำระเงินเพื่อปลดล็อกการจัดส่ง และติดตามเลขพัสดุขนส่งสด (Waybill) | `/orders`<br>`/slips` |
| **10** | **การเงินและระบบหน่วงเงิน (Finance & Escrow)** | • สรุปยอดขายรวม (GMV) กำไรสุทธิ และแบ่งสัดส่วนรายได้เกษตรกร (85%)<br>• กลไกหน่วงเงิน Escrow คุ้มครองผู้ซื้อ และการอนุมัติรอบโอนเงิน (Payout Batches) | `/reports` |
| **11** | **การควบคุมความเย็นและ KRI (Cold-Chain Logistics)** | • กำหนดเกณฑ์ความเย็น, ค่าความหวาน Brix, และเงื่อนไขการคืนสินค้า<br>• มอนิเตอร์เซ็นเซอร์รถห้องเย็น และระบบแจ้งเตือนอุณหภูมิเกินเกณฑ์อัตโนมัติ | `/kri`<br>`/reports` |
| **12** | **แชท ข้อพิพาท และ AI (Chat, Issues & AI)** | • ระบบแชทสดสื่อสารกับร้านค้าเกษตรกรพร้อมบันทึกประวัติการสนทนา<br>• ศูนย์จัดการข้อพิพาทและเคลมสินค้าเสียหายจากการขนส่ง<br>• การปรับแต่งพารามิเตอร์โมเดล AI (Gemini) และ System Prompt | `/chat/stores`<br>`/chat/issues`<br>`/settings/ai` |
| **13** | **ตรวจสอบสุขภาพระบบ (Database Diagnostics)** | • แดชบอร์ดตรวจสอบ Ping Latency (60–90ms) แบบเรียลไทม์<br>• Checklist ตรวจสอบความพร้อมของตารางจริง 12 ตารางหลัก (สถานะสีเขียวทั้งหมด)<br>• ระบบ Actionable Self-Healing พร้อมปุ่มคัดลอก SQL แก้ไขสิทธิ์ | `/settings/database` |
| **14** | **สรุปผลและการทดสอบ (Testing & Conclusion)** | • ผ่านการทดสอบ Unit & Integration Test 220/220 ข้อ (45 Suites)<br>• ผ่านการตรวจ TypeScript Strict Type-Check (0 Errors)<br>• คอมไพล์ผ่านสมบูรณ์ครบทั้ง 19 เส้นทาง (Production Build Ready) | - |

