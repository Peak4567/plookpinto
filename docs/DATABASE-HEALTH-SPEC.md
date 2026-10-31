---
title: "Specification: Supabase & Database Health Monitor & Diagnostic Engine"
type: spec
status: active
tags:
  - spec
  - database
  - diagnostics
  - health-monitor
created: 2026-10-27
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0011-supabase-health-monitor-and-diagnostic-engine]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Supabase & Database Health Monitor & Diagnostic Engine

**ADR Reference**: [[0011-supabase-health-monitor-and-diagnostic-engine|ADR 0011: Supabase Health Monitor and Diagnostic Engine]]  
**Domain Terms**: [[GLOSSARY#Supabase & Database Health Monitor|Database Health Monitor]], [[GLOSSARY#Table Permission Diagnostics|Table Permission Diagnostics]]  
**Status**: Approved & Ready for Implementation  


---

## 1. Overview & Objectives
The Supabase & Database Health Monitor provides an interactive, real-time diagnostic control center in the Admin Settings module. It empowers administrators to instantly verify whether the Web Admin is actively communicating with Supabase PostgreSQL (`ppuuyzsyroexgoluabon.supabase.co`), inspect round-trip network latency, detect table-level permission errors (such as `permission denied for table users`), review live row counts, and receive copyable SQL/env fixes for any detected anomalies.

---

## 2. Architecture & Component Decomposition

### 2.1 Navigation & Placement
- **Location**: Add Tab 4 to [`SettingsNav`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/components/layout/settings-nav.tsx):
  - Label: `"ระบบและฐานข้อมูล (Database & Infra)"`
  - Path: `/settings/database`
  - Icon: `Database` from `lucide-react`
- **Global SettingsNav Pill**: Add a mini connection badge in [`SettingsNav`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/components/layout/settings-nav.tsx):
  - 🟢 `เชื่อมต่อปกติ (Connected)`: All 4 tiers pass.
  - 🟡 `เตือนความพร้อม (Degraded)`: DB connects, but missing service role key or non-critical table alert.
  - 🔴 `มีปัญหาการเชื่อมต่อ (Error)`: Endpoint unreachable or table permission denied.

### 2.2 Diagnostic Server Action (`src/app/actions/health.ts`)
The server action `getDatabaseHealthDiagnostics()` executes the following 4-tier check:

```typescript
export interface TableHealthCheck {
  tableName: string;
  label: string;
  accessible: boolean;
  rowCount: number;
  error: string | null;
  suggestedFixSql?: string;
}

export interface DatabaseHealthReport {
  overallStatus: "healthy" | "degraded" | "error";
  checkedAt: string;
  supabaseUrl: string;
  projectId: string;
  latencyMs: number;
  apiConnected: boolean;
  dbConnected: boolean;
  serviceRoleKeyConfigured: boolean;
  tables: TableHealthCheck[];
  criticalErrors: {
    title: string;
    description: string;
    code?: string;
    remediationAction: string;
    remediationSql?: string;
  }[];
}
```

#### Tiers of Diagnostic Checks:
1. **Network & Latency**: `fetch(NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/")` with timestamp delta calculation to determine round-trip ping time (ms).
2. **PostgreSQL Connectivity**: Direct query `supabase.from("system_settings").select("id").limit(1)`.
3. **Table Permission & Row Count Health**:
   - `public.users`: Checks read access and returns actual row count (e.g. 12). If `42501` (permission denied), flags error with remediation: `GRANT SELECT ON TABLE public.users TO anon, authenticated;`.
   - `public.shops`: Checks read access and returns actual row count (e.g. 5).
   - `public.products`: Checks read access and returns actual row count (e.g. 12).
   - `public.orders`: Checks read access and returns actual row count (e.g. 0).
   - `public.system_settings`: Checks read access and returns row count (e.g. 1).
   - `public.shipment_cold_chain_logs`: Checks read access and returns row count (e.g. 5).
4. **Service Role Key Readiness**: Checks `hasServiceRoleKey()` from `src/lib/supabase/admin.ts`. If false, generates a degraded status notice with instructions on configuring `SUPABASE_SERVICE_ROLE_KEY` in `plookpinto-admin/.env.local`.

### 2.3 User Interface (`/settings/database/page.tsx`)
1. **Header & Quick Status Bar**:
   - Overall Health Badge (Healthy 🟢, Degraded 🟡, Error 🔴)
   - Real-time Latency (e.g. `42 ms`, color-coded: green < 100ms, yellow 100-300ms, red > 300ms)
   - Endpoint URL (`https://ppuuyzsyroexgoluabon.supabase.co`)
   - "ทดสอบการเชื่อมต่อใหม่ (Re-test Connection)" button with rotating spinner during test
   - Timestamp (`ตรวจสอบล่าสุดเมื่อ 23:05:12 น.`)
2. **Table Health Checklist Grid**:
   - Clean card listing each of the 6 core tables with:
     - Table Name & Thai Label
     - Read Permission Status (✓ เข้าถึงได้ / ✗ ถูกปฏิเสธสิทธิ์)
     - Live Row Count
     - Status Badge
3. **Actionable Remediation Console**:
   - If any errors exist: Display card with red/amber border, error code, explanation, and a monospace SQL code block with a 1-click **"คัดลอกคำสั่งแก้ไข (Copy Fix)"** button.
   - If healthy: Display green reassurance banner confirming all tables and endpoints are fully operational.

---

## 3. Design Tokens & Flat Elevation Compliance
- Adheres strictly to **ADR 0008 & ADR 0009**:
  - Layer 0 canvas: `#101010`
  - Layer 1 bars: `#151515`
  - Layer 2 cards: `#191919`
  - Layer 3 recessed: `#202020`
  - Layer 4 active: `#303030`
  - Borders: `1px solid #2A2A2A`
  - Typography: Pure text `#F5F5F5` and `#858585`
  - Shadows: Strictly `shadow-none` (Zero drop shadows).
