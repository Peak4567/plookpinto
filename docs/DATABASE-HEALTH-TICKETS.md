# Development Tickets: Supabase & Database Health Monitor

**Source Spec**: [`docs/DATABASE-HEALTH-SPEC.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/DATABASE-HEALTH-SPEC.md)  
**ADR Reference**: [`docs/adr/0011-supabase-health-monitor-and-diagnostic-engine.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/adr/0011-supabase-health-monitor-and-diagnostic-engine.md)  
**Status**: Ready for Implementation  

---

## Ticket Summary Table

| Ticket ID | Title | Target Files | Priority | Status |
|:---|:---|:---|:---:|:---:|
| **TICK-HLTH-01** | Diagnostic Server Action Implementation | `src/app/actions/health.ts` | P0 | **Completed** |
| **TICK-HLTH-02** | SettingsNav 4th Tab & Global Health Pill | `src/components/layout/settings-nav.tsx` | P1 | **Completed** |
| **TICK-HLTH-03** | Database Diagnostics Screen Implementation | `src/app/(dashboard)/settings/database/page.tsx` | P0 | **Completed** |
| **TICK-HLTH-04** | Health Diagnostics Unit & Consistency Test Suite | `src/__tests__/health.test.ts` | P0 | **Completed** |

---

### Ticket 1: Diagnostic Server Action Implementation (`TICK-HLTH-01`)
- **Objective**: Create `src/app/actions/health.ts` exporting `getDatabaseHealthDiagnostics()`.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/health.ts`
- **Tasks**:
  1. Measure round-trip ping time in milliseconds to `process.env.NEXT_PUBLIC_SUPABASE_URL`.
  2. Perform test query to Supabase PostgreSQL.
  3. Query each of the 6 core tables (`users`, `shops`, `products`, `orders`, `system_settings`, `shipment_cold_chain_logs`) to verify `SELECT` permissions and count total rows.
  4. If any table query yields an error (e.g. error code `42501` / `permission denied`), capture the error and generate a suggested remediation SQL command (e.g. `GRANT SELECT ON TABLE public.<table_name> TO anon, authenticated;`).
  5. Check `hasServiceRoleKey()` to report administrative GoTrue readiness.
- **Definition of Done**: `getDatabaseHealthDiagnostics()` returns an accurate, strongly typed `DatabaseHealthReport` with latency, per-table access status, row counts, and remediation advice.

---

### Ticket 2: SettingsNav 4th Tab & Global Health Pill (`TICK-HLTH-02`)
- **Objective**: Add the 4th navigation tab and live connection badge to `SettingsNav`.
- **Scope & Files**:
  - `plookpinto-admin/src/components/layout/settings-nav.tsx`
- **Tasks**:
  1. Add tab item: `{ label: "ระบบและฐานข้อมูล (Database & Infra)", href: "/settings/database", icon: Database }`.
  2. Implement a subtle connection pill on the right side of `SettingsNav` showing green dot (`เชื่อมต่อปกติ`), amber dot (`ต้องตรวจสอบ`), or red dot (`มีปัญหา`).
- **Definition of Done**: All settings screens display the new tab and provide 1-click access to the diagnostic page.

---

### Ticket 3: Database Diagnostics Screen Implementation (`TICK-HLTH-03`)
- **Objective**: Build the `/settings/database` page complying with ADR 0008 and ADR 0009 flat design guidelines.
- **Scope & Files**:
  - `plookpinto-admin/src/app/(dashboard)/settings/database/page.tsx`
- **Tasks**:
  1. Render 3 primary sections:
     - Section A: Quick Status Header (Overall Badge, Latency Pill, Supabase URL, Re-test button with loading spinner, Last-checked timestamp).
     - Section B: Table Health & Permission Checklist (6 table cards displaying name, label, permission status, row count).
     - Section C: Actionable Remediation Console (displays SQL fix and Copy button if errors occur; shows green assurance banner if 100% healthy).
  2. Enforce zero drop shadows (`shadow-none`) and flat dark tokens (`#101010`, `#191919`, `#202020`, `#2A2A2A`).
- **Definition of Done**: Administrators can view real-time health, click "ทดสอบการเชื่อมต่อใหม่", and copy SQL remedies for any issues.

---

### Ticket 4: Health Diagnostics Unit & Consistency Test Suite (`TICK-HLTH-04`)
- **Objective**: Write automated tests verifying the health diagnostic server action, status resolution, flat design compliance, and zero drop shadows.
- **Scope & Files**:
  - `plookpinto-admin/src/__tests__/health.test.ts`
- **Tasks**:
  1. Test status categorization (`healthy`, `degraded`, `error`).
  2. Test remediation SQL generator for permission denied cases.
  3. Verify zero drop shadows and flat tokens in `/settings/database/page.tsx`.
- **Definition of Done**: `npm test` runs and passes all tests in `src/__tests__/health.test.ts`.
