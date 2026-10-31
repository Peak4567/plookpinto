---
title: "Pinto Agri-Hub Web Admin Dashboard: Master Implementation Plan"
type: spec
status: active
tags:
  - spec
  - master-plan
  - web-admin
  - architecture
created: 2026-10-20
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0001-web-admin-architecture]]"
  - "[[0004-pinto-agri-hub-ui-and-matrix-rbac]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Pinto Agri-Hub Web Admin Dashboard: Master Implementation Plan
**Document Version:** 3.0.0 (Pinto Agri-Hub Production Architecture)  
**Target Architecture:** Next.js 15 (App Router, React 19) + TypeScript + Tailwind CSS + shadcn/ui + Supabase SSR & Realtime  
**Design Reference:** `C:\Users\tatar\Projects\plookpinto\refweb` (`#1` ถึง `#9`)  
**Target Repository:** `C:\Users\tatar\Projects\plookpinto\plookpinto-admin`  
**Decided in ADRs:** [[0001-web-admin-architecture|ADR 0001]], [[0002-web-admin-scope-and-auth|ADR 0002]], [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]]  
**Domain Definitions:** [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]], [[GLOSSARY#Granular Matrix RBAC|Granular Matrix RBAC]]  

---

## 1. บทสรุปผู้บริหารและสถาปัตยกรรมระบบ (Executive Summary & System Architecture)

ระบบ **Pinto Agri-Hub Web Admin Dashboard** เป็นเว็บแอปพลิเคชันส่วนกลางสำหรับบริหารจัดการ ตรวจสอบ และกระจายผลผลิตทางการเกษตรคุณภาพสูงจากสวนเกษตรกรไทยสู่ผู้บริโภคและธุรกิจร้านอาหารอย่างเป็นธรรม เชื่อมโยง 284 ชุมชนเกษตรกร โดยบูรณาการครบทั้ง 11 โมดูลตามเช็กลิสต์ระบบ และอ้างอิงหน้าจอจากไฟล์ดีไซน์ใน `refweb` (ธีม Dark Navy `#0b1120` ผสาน Emerald Green `#00875A`) 

```mermaid
graph TD
    subgraph Client Apps
        Mobile["Mobile App (Expo / React Native)"]
        WebAdmin["Pinto Agri-Hub Web Admin (Next.js 15)"]
    end

    subgraph Backend Services
        ExpressBackend["plookpinto-backend (Escrow / Payments)"]
        SupabaseEdge["Supabase Edge Functions (AI / Cron / Push)"]
    end

    subgraph Data Layer (Supabase PostgreSQL)
        DB[(Shared PostgreSQL Database)]
        Storage[(Supabase Storage: private-docs & slips)]
        Realtime[Supabase Realtime WebSockets]
        RBAC[(Granular RBAC: admin_roles & permissions)]
        Logistics[(Cold Chain & KRI Thresholds)]
    end

    Mobile -->|Supabase JS / RLS| DB
    Mobile -->|Upload Docs & Slips| Storage
    Mobile -->|Payment Webhooks| ExpressBackend

    WebAdmin -->|Next.js Server Actions / Service Role| DB
    WebAdmin -->|Role & Module Guards| RBAC
    WebAdmin -->|Supabase SSR / RPCs| DB
    WebAdmin -->|Audit Private Documents| Storage
    WebAdmin -->|Live Chat & Notifications| Realtime
    WebAdmin -->|Escrow Payout Triggers| ExpressBackend
    WebAdmin -->|Telemetry & KRI Monitoring| Logistics

    ExpressBackend -->|Pool Connection| DB
    SupabaseEdge -->|Service Role| DB
```

### Core Tech Stack Matrix

| ด้าน | เทคโนโลยี | รายละเอียดและหน้าที่ |
|---|---|---|
| **Framework** | Next.js 15 (App Router, React 19) | Server Actions, Route Handlers, SSR ปลอดภัย ซ่อน `service_role` หลังเซิร์ฟเวอร์ |
| **Language** | TypeScript 5.8+ | Type Safety สูงสุด แชร์ Types ร่วมกับฐานข้อมูล Supabase |
| **Styling & Theme** | Tailwind CSS + Lucide Icons | Dark Navy Sidebar (`#0b1120`), Deep Emerald Accent (`#00875A`), White Card Background |
| **UI Components** | shadcn/ui (Radix UI) | Accessible Components: Dialog, Dropdown, Tabs, Sheet, Badge, Toast, Tooltip |
| **Data Tables** | TanStack Table v8 | จัดการตารางข้อมูลขนาดใหญ่ รองรับ Sort, Multi-Filter, Pagination, Column Pinning |
| **Charts** | Recharts | กราฟ GMV ยอดขาย, ปริมาณรับเข้าคลัง KRI (ตัน/สัปดาห์), สถิติ QC ตีกลับ |
| **Data Fetching** | `@supabase/ssr` + TanStack Query | Data Caching, Revalidation, และ Optimistic Updates |
| **Realtime** | Supabase Realtime Channels | WebSocket ดักฟังข้อความแชทใหม่ (โมดูล 7, 10) และคิวตรวจสลิป (โมดูล 8) |

---

## 2. Authentication, Granular Matrix RBAC & Security Design

### 2.1 โครงสร้างสิทธิ์ระดับแผนกและโมดูล (Granular Matrix RBAC)
อ้างอิงจากหน้าจอ `refweb/#9 Admin Management.png` ระบบสิทธิ์ถูกปรับปรุงจากแอดมินเดี่ยว สู่ **ระบบสิทธิ์ 4 ฝ่าย พร้อม Matrix ควบคุม 4 มิติ (Read, Write, Approve, Delete)** ทั่วทั้ง 11 โมดูล:

1. **บทบาทในระบบ (Roles & Departments):**
   - **Super Admin** (ฝ่ายบริหาร): มีสิทธิ์ระดับสูงสุด (All Access) จัดการแอดมินคนอื่นได้
   - **Audit Manager** (ฝ่ายตรวจรับรองมาตรฐาน): ตรวจเอกสารรับรอง GAP/Organic, ตรวจแปลง, ควบคุมเกณฑ์ KRI
   - **Finance** (ฝ่ายการเงิน & บัญชี): ดูแลการเงิน, บัญชีรายรับ-รายจ่าย, อนุมัติรอบการตัดจ่ายเงินเกษตรกร, ตรวจสลิปโอนเงิน
   - **Support Staff** (ศูนย์บริการลูกค้า): รับเรื่องร้องเรียนเคลมผลผลิต, สื่อสารแชทกับร้านค้าและผู้ซื้อ

2. **เมทริกซ์สิทธิ์ 4 มิติ (4-Dimensional Permission Matrix):**
   - `can_read` (ดูข้อมูล)
   - `can_write` (สร้าง/แก้ไข)
   - `can_approve` (อนุมัติ เช่น อนุมัติฟาร์ม, สลิป, รอบเงิน)
   - `can_delete` (ลบ/ระงับ)

```mermaid
sequenceDiagram
    autonumber
    actor Admin as เจ้าหน้าที่แอดมิน (Admin User)
    participant Browser as Pinto Agri-Hub Web
    participant Middleware as Next.js Middleware
    participant SupabaseAuth as Supabase Auth (Email + Pass)
    participant RBAC as PostgreSQL (admin_roles & permissions)

    Admin->>Browser: เข้าสู่ระบบด้วย Email + Password
    Browser->>SupabaseAuth: signInWithPassword(email, password)
    SupabaseAuth-->>Browser: Session Token (JWT)
    Browser->>Middleware: ขอเข้าถึงเมนู เช่น /stores/audits
    Middleware->>SupabaseAuth: ตรวจสอบ Session & Identity
    Middleware->>RBAC: เช็กสิทธิ์ can_read ในโมดูล 'store_audit'
    alt มีสิทธิ์ (Allowed)
        Middleware-->>Browser: อนุญาตเข้าสู่หน้าจอ พร้อม Action Buttons ตาม can_write/can_approve
    else ไม่มีสิทธิ์ (Forbidden)
        Middleware-->>Browser: แสดงหน้าแจ้งเตือน "ไม่มีสิทธิ์เข้าถึงโมดูลนี้" หรือ Redirect
    end
```

### 2.2 ตารางฐานข้อมูลสำหรับ Granular RBAC (`admin_roles` & `admin_role_permissions`)

```sql
-- กำหนดตารางบทบาทของทีมงาน
CREATE TABLE IF NOT EXISTS public.admin_roles (
    id TEXT PRIMARY KEY,                       -- 'super_admin', 'audit_manager', 'finance', 'support_staff'
    name TEXT NOT NULL,
    department TEXT NOT NULL,                  -- 'ฝ่ายบริหาร', 'ตรวจรับรองมาตรฐาน', 'การเงิน & บัญชี', 'ศูนย์บริการลูกค้า'
    created_at TIMESTAMPTZ DEFAULT now()
);

-- เมทริกซ์สิทธิ์รายโมดูล
CREATE TABLE IF NOT EXISTS public.admin_role_permissions (
    role_id TEXT REFERENCES public.admin_roles(id) ON DELETE CASCADE,
    module_key TEXT NOT NULL,                  -- 'dashboard', 'products', 'stores', 'store_audit', 'finance', 'reviews_ai', 'chat', 'slips', 'admins', 'issues', 'kri'
    can_read BOOLEAN DEFAULT false,
    can_write BOOLEAN DEFAULT false,
    can_approve BOOLEAN DEFAULT false,
    can_delete BOOLEAN DEFAULT false,
    PRIMARY KEY (role_id, module_key)
);

-- ผูกผู้ใช้เข้ากับบทบาท
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS admin_role_id TEXT REFERENCES public.admin_roles(id);
```

---

## 3. ผังโครงสร้างหน้าจอและเมนู (Pinto Agri-Hub Information Architecture)

โครงสร้างเมนูด้านข้าง (Sidebar) จัดระเบียบ 4 หมวดหมู่ ครอบคลุมทั้ง 11 โมดูลตาม `refweb`:

```mermaid
flowchart LR
    subgraph S1["ภาพรวม (Overview)"]
        D1["แดชบอร์ด (#1 Dashboard.png)"]
    end

    subgraph S2["การจัดการ (Management)"]
        D2["สินค้าเกษตร (#2 Products.png)"]
        D3["ร้านค้า / ฟาร์ม (#3 Stores.png)"]
        D4["ตรวจสอบฟาร์ม (#4 Store Audit.png)"]
        D5["คำสั่งซื้อ (Orders Management)"]
        D6["ตรวจสลิป (#5 Slips.png)"]
    end

    subgraph S3["สื่อสาร (Communication)"]
        D7["แชทร้านค้า (#6 Chat.png)"]
        D8["แจ้งปัญหา (#8 Issues.png)"]
    end

    subgraph S4["ระบบ (System)"]
        D9["เกณฑ์ KRI & ขนส่ง (#7 KRI Rules.png)"]
        D10["รายงาน / การเงิน (#5 Finance & Logistics.png)"]
        D11["ตั้งค่า (#9 Admin Management / CMS / AI)"]
    end
```

### การแมป Route และความสัมพันธ์กับฐานข้อมูลจริง

| เมนูใน Sidebar | Route ใน Next.js | โมดูลที่ครอบคลุม | ตาราง & RPC ใน PostgreSQL | รายละเอียดและหน้าจออ้างอิง |
|---|---|---|---|---|
| **แดชบอร์ด** | `/(dashboard)` | โมดูล 1 | `orders`, `shops`, `payment_transactions`, `products` | ภาพรวม GMV, ปริมาณรับเข้าคลัง KRI (ตัน/สัปดาห์), สวนเกษตรกรที่เปิดร้าน, งานรออนุมัติเร่งด่วน (`#1 Dashboard.png`) |
| **สินค้าเกษตร** | `/(dashboard)/products` | โมดูล 2b | `products`, `v_products_with_shop`, `qc_records` | Produce Catalog, SKU, สวน/ฟาร์ม, มาตรฐาน (GAP/Organic), สต็อกรวม, อุณหภูมิการจัดเก็บ (`#2 Products.png`) |
| **ร้านค้า / ฟาร์ม** | `/(dashboard)/stores` | โมดูล 2 | `shops`, `users`, RPC `admin_list_shops` | การ์ดข้อมูลสวน, อัตราค่าคอมมิชชัน (Fair-trade), ปรับโปรโมชัน, สั่งปิดร้านชั่วคราว (`#3 Stores.png`) |
| **ตรวจสอบฟาร์ม** | `/(dashboard)/stores/audits` | โมดูล 4 | RPC `admin_list_shop_requests`, RPC `admin_review_shop` | ตรวจสอบรับรองสวนและมาตรฐาน GAP, Organic, PGS ตรวจบัตร ปชช. / เอกสารสิทธิ์ พร้อมซูม/หมุน (`#4 Store Audit.png`) |
| **คำสั่งซื้อ** | `/(dashboard)/orders` | สั่งซื้อ & รับมอบ | `orders`, `order_items`, `pickup_records` | ตรวจสอบคำสั่งซื้อ, รายละเอียดสินค้า, สถานะการจัดส่ง, เวลานัดรับสินค้า |
| **ตรวจสลิป** | `/(dashboard)/slips` | โมดูล 8 | `payment_transactions`, Storage `slips`, RPC `confirm_payment` | ตรวจสลิปการโอนเงินเทียบยอดคำสั่งซื้อ Side-by-Side ตรวจสอบความถูกต้องและปล่อยสินค้า (`#5 Slips.png`) |
| **แชทร้านค้า** | `/(dashboard)/chat/stores` | โมดูล 7 | `chat_messages`, `inbox`, Realtime `room:*` | แชทสนทนากับเกษตรกรคู่ค้าแบบ Realtime, ปุ่มข้อความด่วน (Quick Replies), ส่งรูป (`#6 Chat.png`) |
| **แจ้งปัญหา** | `/(dashboard)/chat/issues` | โมดูล 10 | `support_tickets`, `inbox`, RPC `admin_resolve_return` | แจ้งปัญหาเคลมผลผลิต (รอยช้ำเกินเกณฑ์ 5%, ส่งล่าช้า, น้ำหนักไม่ครบ), ข้อพิพาทและการคืนเงิน (`#8 Issues.png`) |
| **เกณฑ์ KRI & ขนส่ง** | `/(dashboard)/kri` | โมดูล 11 | `kri_threshold_rules`, RPC `admin_kri_dashboard` | กำหนดค่า KRI ห่วงโซ่ความเย็น (ผักใบ 2-4°C, ผลไม้ 10-13°C), เกณฑ์ความหวาน Brix ≥ 12, เงื่อนไขคืนสินค้า (`#7 KRI Rules.png`) |
| **รายงาน / การเงิน** | `/(dashboard)/reports` | โมดูล 5 | `shipment_cold_chain_logs`, `payout_adjustments`, RPC `admin_reconciliation` | การเงิน & ขนส่ง, รถขนส่งห้องเย็น (อุณหภูมิเซนเซอร์, Waybill), รอบการตัดจ่ายเงินเกษตรกร Payout Schedule (`#5 Finance & Logistics.png`) |
| **ตั้งค่า** | `/(dashboard)/settings` | โมดูล 9, 3, 6 | `admin_roles`, `system_settings`, `ai_settings`, `users` | 3 แท็บย่อย:<br>1. จัดการทีม Admin & สิทธิ์การเข้าถึง (`#9 Admin Management.png`)<br>2. Website CMS (จัดการผู้ใช้, Version Policy, เงื่อนไขกฎหมาย)<br>3. AI Assistant Settings (Model, Prompt, API Vault) |

---

## 4. โครงสร้างไฟล์และโฟลเดอร์ของโปรเจกต์ (`plookpinto-admin`)

```
plookpinto-admin/
├── package.json
├── tsconfig.json
├── tailwind.config.ts
├── postcss.config.js
├── next.config.ts
├── .env.local.example                  # SUPABASE_URL, ANON_KEY, SERVICE_ROLE_KEY, PAYMENT_BACKEND_URL
├── public/
│   └── assets/                         # โลโก้ Pinto Agri-Hub, ไอคอนระบบ
├── src/
│   ├── app/
│   │   ├── (auth)/
│   │   │   └── login/
│   │   │       └── page.tsx            # เข้าสู่ระบบ Admin (Email + Password)
│   │   ├── (dashboard)/
│   │   │   ├── layout.tsx              # Shell หลัก (Navy Sidebar 4 หมวดหมู่, Header แจ้งเตือน, Profile Card)
│   │   │   ├── page.tsx                # [1] ภาพรวมศูนย์กระจายผลผลิต (Dashboard Overview)
│   │   │   ├── products/
│   │   │   │   └── page.tsx            # [2b] จัดการสินค้าเกษตร (Produce Catalog & Cold Chain Storage)
│   │   │   ├── stores/
│   │   │   │   ├── page.tsx            # [2] จัดการร้านค้าสวนเกษตรกร (Store & Vendor Management)
│   │   │   │   └── audits/page.tsx     # [4] ตรวจสอบรับรองสวนและมาตรฐาน GAP / Organic
│   │   │   ├── orders/
│   │   │   │   └── page.tsx            # จัดการคำสั่งซื้อและสถานะพัสดุ
│   │   │   ├── slips/
│   │   │   │   └── page.tsx            # [8] ตรวจสลิป & เติมเงิน (Payment Slip Verification)
│   │   │   ├── chat/
│   │   │   │   ├── stores/page.tsx     # [7] แชทร้านค้า Pinto Store (Vendor Chat)
│   │   │   │   └── issues/page.tsx     # [10] แจ้งปัญหาเคลมผลผลิตและข้อร้องเรียน (Produce Claim Tickets)
│   │   │   ├── kri/
│   │   │   │   └── page.tsx            # [11] เกณฑ์ KRI & การตรวจรับเข้าผลผลิตสด (Inbound Rules)
│   │   │   ├── reports/
│   │   │   │   └── page.tsx            # [5] รายงานการเงิน, ขนส่งห้องเย็น, และรอบการตัดจ่ายเงินเกษตรกร
│   │   │   └── settings/
│   │   │       ├── page.tsx            # [9] จัดการทีม Admin & สิทธิ์รายโมดูล (Matrix RBAC)
│   │   │       ├── cms/page.tsx        # [3] Website CMS (จัดการผู้ใช้, Versioning, Terms)
│   │   │       └── ai/page.tsx         # [6] รีวิว & ปรับแต่ง AI Assistant (Prompt, Model, Vault)
│   │   └── api/                        # Route Handlers สำหรับ privileged service role tasks
│   ├── components/
│   │   ├── ui/                         # shadcn/ui primitives (badge, button, dialog, table, tabs, switch)
│   │   ├── layout/                     # Sidebar (4 หมวดหมู่), TopBar (ค้นหา, กระดิ่งแจ้งเตือน), ProfileBadge
│   │   ├── products/                   # ProduceTable, StandardBadge (GAP, Organic, PGS)
│   │   ├── stores/                     # StoreCard, DocumentViewerModal (ซูม/หมุนภาพบัตรและใบรับรอง)
│   │   ├── slips/                      # SlipVerificationModal (Dual-Pane Inspector)
│   │   ├── chat/                       # LiveChatInbox, QuickRepliesToolbar, TicketResolutionBar
│   │   ├── kri/                        # ColdChainRulesCard, FreshnessThresholdForm
│   │   ├── reports/                    # ColdChainTrackingTable, PayoutBatchSchedule
│   │   └── settings/                   # AdminPermissionMatrix, UserModerationTable, AISettingsForm
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts               # Browser Client (สำหรับ Realtime Chat และ WebSocket)
│   │   │   ├── server.ts               # Server Component & Server Action Client
│   │   │   └── admin.ts                # Service Role Client (ความปลอดภัยระดับสูง)
│   │   ├── utils.ts                    # cn(), ฟอร์แมตเงินบาท (฿), วันที่ภาษาไทย, คำนวณช่วงเวลา
│   │   └── types/                      # Database & RBAC Types
│   └── middleware.ts                   # ป้องกันการเข้าถึง Dashboard โดยตรวจ session & admin role permissions
└── scripts/
    └── seed-super-admin.sql            # สคริปต์บูตสแตรป Super Admin คนแรกพร้อมสิทธิ์เต็ม
```

---

## 5. การผนวกรวมกับ Monorepo เดิม (`plookpinto`)

ที่ไฟล์ `C:\Users\tatar\Projects\plookpinto\package.json` จะปรับปรุง scripts ให้รองรับการรันร่วมกันทั้ง Mobile App, Backend และ Web Admin:

```json
{
  "name": "plook-pinto-app-monorepo",
  "version": "1.0.0",
  "scripts": {
    "dev": "concurrently \"cd plookpinto-frontend && npx expo start\" \"npm run dev --prefix plookpinto-backend\" \"npm run dev --prefix plookpinto-admin\"",
    "dev:admin": "npm run dev --prefix plookpinto-admin",
    "build:admin": "npm run build --prefix plookpinto-admin"
  }
}
```

---

## 6. ข้อกำหนดการผ่านงาน (Definition of Done - DoD)

1. **Authentication & Granular RBAC**:
   - ล็อกอินด้วย Email + Password ผ่าน Supabase Auth สำเร็จ
   - Next.js Middleware และ Server Actions ตรวจสอบสิทธิ์รายโมดูลตาม `admin_role_permissions`
   - เจ้าหน้าที่ที่มีบทบาทต่างกัน (เช่น Support Staff) จะไม่สามารถกดปุ่ม "อนุมัติรอบเงิน" หรือเข้าหน้าจัดการ Admin ได้
2. **Visual Fidelity ตาม Refweb**:
   - โทนสี Dark Navy (`#0b1120`), Deep Emerald (`#00875A`), และพื้นหลังการ์ดขาวสะท้อนความเป็น Pinto Agri-Hub ตรงตามภาพต้นฉบับ 100%
   - หน้าจอทั้ง 10 เมนูมี Layout และการ์ดสถิติ (Metric Cards) ตรงตามต้นแบบ
3. **Audit & Verification UX**:
   - ภาพเอกสารรับรอง GAP/Organic และบัตรประชาชนสามารถซูมและหมุน 90 องศาได้
   - การ Reject เอกสารหรือสลิป บังคับกรอกเหตุผลและยิงแจ้งเตือนกลับหาเกษตรกรผ่าน `inbox`
4. **Cold Chain & Payout Integrity**:
   - ตารางรถขนส่งห้องเย็นแสดงข้อมูล Waybill, อุณหภูมิเซนเซอร์, และแท็กสถานะเกินเกณฑ์ได้ถูกต้อง
   - ปล่อยเงินเกษตรกรแบบรวมรอบ (Payout Batch Schedule) บันทึกสำเร็จ
5. **Code & Build Quality**:
   - ผ่าน Typecheck (`npm run typecheck`) 100% ไม่มีข้อผิดพลาด
   - รัน Build Production (`npm run build`) ผ่านสมบูรณ์

---

## 7. แผนดำเนินงานทีละขั้นตอน (Execution Steps Roadmap)

```mermaid
flowchart TD
    S1["Step 1: Scaffolding โปรเจกต์ plookpinto-admin<br>(Next.js 15, Tailwind, shadcn/ui, TanStack Table, Dark Navy Theme)"]
    S2["Step 2: Database Migrations & Seed Data<br>(admin_roles, admin_role_permissions, shipment_cold_chain_logs, kri_threshold_rules, Super Admin Seed)"]
    S3["Step 3: Auth & Granular Middleware Guard<br>(Email/Pass Login, Role Evaluation, Module Permission Checks)"]
    S4["Step 4: Pinto Agri-Hub Shell & Dashboard (#1)<br>(Navy Sidebar 4 หมวดหมู่, Overview KPIs, Live Inbound Cards, Inbound Volume Chart)"]
    S5["Step 5: โมดูลกลุ่มการจัดการ (#2, #3, #4, Orders, #5 Slips)<br>(Produce Catalog, Store Cards, GAP/Organic Document Viewer, Side-by-Side Slip Inspector)"]
    S6["Step 6: โมดูลกลุ่มสื่อสาร (#6 Chat, #8 Issues)<br>(Realtime Vendor Chat, Quick Replies, Produce Claim Ticket Resolution)"]
    S7["Step 7: โมดูลกลุ่มระบบ (#7 KRI Rules, #5 Reports, #9 Settings)<br>(KRI Temperature Config, Cold Chain Telemetry, Payout Schedule, Admin Permission Matrix, CMS, AI Vault)"]
    S8["Step 8: E2E Verification Pass<br>(Build Check, Typecheck, Supabase RPC Integration, Consistency Review)"]

    S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7 --> S8
```
