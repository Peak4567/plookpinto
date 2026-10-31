---
title: "Specification: Aniq-ui Flat Design System & Dark Mode Transformation"
type: spec
status: active
tags:
  - spec
  - flat-design
  - darkmode
  - ui-ux
created: 2026-10-23
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0007-refweb20-clean-flat-dark-styling-and-decoupling]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Aniq-ui Flat Design System & Dark Mode Transformation

`triage: ready-for-tickets`
**Decided in:** [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006: Aniq-ui Flat Design System]]  
**Domain Terms:** [[GLOSSARY#Flat Depth|Flat Depth]], [[GLOSSARY#Saturation Bounding (200–500)|Saturation Bounding]], [[GLOSSARY#Pure White Typography|Pure White Typography]]  
`reference: Image 1 (Login), Image 2 (Dashboard), ADR 0006`


## 1. Overview & Objective
Transform the visual design and styling of the Pinto Agri-Hub Web Admin Dashboard to adhere to the stakeholder-approved **Aniq-ui Flat Design System** and **Strict Dark Mode Constraints**:
- **Never use pure black for background** (use deep charcoal `#0c0e14`).
- **Limit saturation range between 200–500** for all accents, tags, badges, and charts.
- **Use pure white color for text** (`#ffffff` / `text-white`) on titles, values, and primary labels.
- **Never use shadows and go flat design** (`shadow-none` / zero box-shadows everywhere).
- **Always consider the depth of components** (5-tier calibrated surface color elevation).
- **Allow the switch mode** (support Dark, Light, and System modes with immediate persistence).
- **Retain authentic agricultural domain widgets** on `/` (GMV, Produce Inbound Tonnage, Weekly Organic vs Seasonal Recharts Bar Chart, Inbound Receiving Quality Feed, Cold Chain Telemetry).

---

## 2. Color Palette & Component Depth Hierarchy

| Elevation Layer | Dark Mode Token / Hex | Light Mode Token / Hex | Usage Description |
|---|---|---|---|
| **Layer 0 (Canvas)** | `#0c0e14` (Deep Charcoal) | `#f8fafc` (Slate 50) | Main page background canvas, grid backdrop |
| **Layer 1 (Bars)** | `#12151e` (Dark Slate) | `#ffffff` (Pure White) | Left Sidebar, Top Header bar |
| **Layer 2 (Surfaces)** | `#171a26` (Card Surface) | `#ffffff` (White Card) | Primary KPI cards, tables, modal containers |
| **Layer 3 (Recessed)** | `#1e2232` (Widget/Input) | `#f1f5f9` (Slate 100) | Search bar, text inputs, table headers, inner widgets |
| **Layer 4 (States)** | `#282e42` (Active/Hover) | `#e2e8f0` (Slate 200) | Sidebar active pill, row hover, dropdown items |
| **Borders** | `border-white/[0.08]` / `#262a3b` | `border-slate-200` (`#e2e8f0`) | 1px crisp separation without drop shadows |
| **Primary Text** | `#ffffff` (Pure White) | `#0f172a` (Slate 900) | Headings, metrics, values, active button labels |
| **Secondary Text**| `#94a3b8` / `#a1a1aa` (Slate/Zinc) | `#64748b` (Slate 500) | Subtitles, helper text, table column labels |
| **CTA Button** | `#ffffff` text `#09090b` | `#0f172a` text `#ffffff` | High-contrast capsule action buttons |

### Saturation 200–500 Bounding Rules:
- **Emerald (Success / Verified / Fresh)**: `text-emerald-400`, `bg-emerald-500/15`, `border-emerald-500/30`
- **Sky (Info / In Transit / Cold Chain)**: `text-sky-400`, `bg-sky-500/15`, `border-sky-500/30`
- **Amber (Warning / Pending / Mismatch)**: `text-amber-400`, `bg-amber-500/15`, `border-amber-500/30`
- **Rose (Error / Critical / Suspended)**: `text-rose-400`, `bg-rose-500/15`, `border-rose-500/30`
- **Purple (Super Admin / Management)**: `text-purple-400`, `bg-purple-500/15`, `border-purple-500/30`

---

## 3. Screen Specifications

### 3.1 Authentication Screen (`/login` - Image 1 Reference)
1. **Background**: `#0c0e14` with subtle SVG/CSS grid lines pattern (`background-image: radial-gradient/grid`).
2. **Top Controls**: Language dropdown (`🇺🇸 EN ∨`) + Theme toggle (`ThemeToggle`).
3. **Floating Toast Indicators**: Fixed at top right with colored bottom indicator line:
   - Info Toast: "Your personal demo admin is ready." with thin sky-400 bottom border.
   - Success Toast: "Successfully signed in!" with thin emerald-400 bottom border.
4. **Card Container**:
   - Centered, `max-w-md`, flat border `border border-white/[0.08]`, background `#171a26`, rounded-3xl.
   - Zero drop shadows (`shadow-none`).
   - Top center badge: Dark recessed square with Key / Lock icon.
   - Title: "Welcome Back" in `#ffffff`, subtitle "Please sign in to continue".
5. **Form Controls**:
   - Email Input: Recessed `#1e2232` with Mail icon and placeholder `plookpinto@admin.com`.
   - Password Input: Recessed `#1e2232` with Lock icon and Eye show/hide toggle.
   - Checkbox: "Remember me" on left, "Forgot your password?" on right.
   - Sign In Button: **Solid Pure White pill button** (`bg-white text-zinc-950 font-bold hover:bg-zinc-100 py-3 rounded-2xl w-full`).
   - Social Options: Divider `Or continue with` + Google & Apple flat buttons.
   - Footer: "© 2026 Pinto Agri-Hub. All rights reserved."

### 3.2 Layout, Header & Sidebar (`layout.tsx`, `header.tsx`, `sidebar.tsx` - Image 2 Reference)
1. **Global Header**:
   - Left: Brand Logo "Aniq-ui" style with styled Pinto "P" icon + "Pinto Agri-Hub".
   - Center/Right: Flat Search Bar (`Search... ⌘K` / `Ctrl+K`), opens unified command palette / search dropdown.
   - Right: Language selector (`🇺🇸 EN ∨`), Theme Switcher (`ThemeToggle`), Notification Bell with red badge `1`, Profile avatar pill (`PA Pinto Admin ∨`).
   - Surface: `#12151e` with border-b `border-slate-800/80`.
2. **Flat Sidebar**:
   - Surface: `#12151e` with border-r `border-slate-800/80`.
   - Categories:
     - `MAIN`: แดชบอร์ดภาพรวม (`/`), ผู้ช่วย AI (`/settings/ai`), ผู้ใช้งาน (`/users`), สินค้าเกษตร (`/products`).
     - `ADMIN`: ร้านค้า/ฟาร์ม (`/stores`), ตรวจสอบฟาร์ม (`/stores/audits`), คำสั่งซื้อ (`/orders`), ตรวจสลิป (`/slips`), ตั้งค่าแอดมิน (`/settings`).
     - `OPS & DATA`: เกณฑ์ KRI & ขนส่ง (`/kri`), การเงิน & รายงาน (`/reports`), แชทร้านค้า (`/chat/stores`), แจ้งปัญหา (`/chat/issues`).
     - `BOTTOM`: ออกจากระบบ (Logout button with icon).
   - Active Navigation Item: **Flat rounded-xl pill** (`bg-white/10 dark:bg-white/10 text-white font-bold`).

### 3.3 Dashboard Overview Screen (`/`)
1. **Breadcrumb**: `🏠 > Dashboard`
2. **Page Header**: Title "Overview" / "ภาพรวมศูนย์กระจายผลผลิต" in `#ffffff` + subtitle + top right actions (`📅 This Month ∨`, `📥 Export`).
3. **Hero Operational Banner**: Flat container `#171a26` with border `border-slate-800`, showing live hub operational status, current time, and temperature conditions.
4. **4 KPI Stat Cards**:
   - Total Revenue (GMV): ฿482,900 (`+12%`).
   - KRI Inbound Tonnage: 14.8 ตัน (`+8%`).
   - Active Farms: 48 สวนเกษตรกร (`+3`).
   - Inbound QC Pass Rate: 98.4% (`+1.2%`).
   - Zero drop shadows, flat 1px borders, pure white figures, saturation 200–500 growth pills.
5. **Analytics & Feeds Grid**:
   - Weekly Inbound Bar Chart (Organic vs Seasonal Tonnage via Recharts styled with flat gridlines and pure white labels).
   - Recent Inbound Produce Receiving Feed (Produce items, cold chain temp tags, KRI pass status).
   - Quick Action shortcuts (Audit farm, Verify slip, View orders).

---

## 4. Verification Checklist
- [ ] No `shadow-*` or drop shadows on any card, header, sidebar, input, or modal in dark mode.
- [ ] Canvas background is deep charcoal `#0c0e14` (never pure black `#000000`).
- [ ] All primary titles, KPI numbers, and button labels are pure white `#ffffff`.
- [ ] All status badges, charts, and icons stay within the saturation 200–500 range.
- [ ] Dual-theme toggle (Dark, Light, System) works smoothly with zero FOUC.
- [ ] Production build passes with 0 errors across all 18 routes.
- [ ] All unit tests pass.
