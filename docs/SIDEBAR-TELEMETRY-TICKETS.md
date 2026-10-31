# Development Tickets: Sidebar Exclusive Matching & Live Telemetry Badges

**Source Spec**: [`docs/SIDEBAR-TELEMETRY-SPEC.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/SIDEBAR-TELEMETRY-SPEC.md)  
**ADR Reference**: [`docs/adr/0012-sidebar-exclusive-route-matching-and-live-telemetry-badges.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/adr/0012-sidebar-exclusive-route-matching-and-live-telemetry-badges.md)  
**Status**: Ready for Implementation  

---

## Ticket Summary Table

| Ticket ID | Title | Target Files | Priority | Status |
|:---|:---|:---|:---:|:---:|
| **TICK-NAV-01** | Sidebar Exclusive Route Active Matching | `src/components/layout/sidebar.tsx`, `src/lib/nav/active.ts` | P0 (Bugfix) | **Completed** |
| **TICK-NAV-02** | Telemetry Badges Server Action Implementation | `src/app/actions/telemetry.ts` | P0 | **Completed** |
| **TICK-NAV-03** | Sidebar Dynamic Badge Decoupling & Zero-Count Suppression | `src/components/layout/sidebar.tsx` | P0 | **Completed** |
| **TICK-NAV-04** | Header Live Notifications Integration | `src/components/layout/header.tsx` | P1 | **Completed** |
| **TICK-NAV-05** | Navigation & Telemetry Badges Test Suite | `src/__tests__/telemetry.test.ts` | P0 | **Completed** |

---

### Ticket 1: Sidebar Exclusive Route Active Matching (`TICK-NAV-01`)
- **Objective**: Fix simultaneous active highlighting of "Stores & Farms" when on `/stores/audits`.
- **Scope & Files**:
  - `plookpinto-admin/src/components/layout/sidebar.tsx`
- **Tasks**:
  1. Update active route matching for `/stores` to exclude `/stores/audits`.
  2. Verify that visiting `/stores` highlights only Stores & Farms, and visiting `/stores/audits` highlights only Farm Audits.
- **Definition of Done**: Exactly one tab is highlighted in the sidebar when visiting `/stores/audits`.

---

### Ticket 2: Telemetry Badges Server Action (`TICK-NAV-02`)
- **Objective**: Create `src/app/actions/telemetry.ts` returning real counts from Supabase.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/telemetry.ts`
- **Tasks**:
  1. Query `shops` count where `status = 'pending'` for pendingAudits.
  2. Query `orders` count where `status = 'pending'` for pendingSlips.
  3. Query `tickets` count where `status IN ('open', 'in_progress')` for openIssues.
  4. Query live notifications for the header.
- **Definition of Done**: `getSidebarTelemetryBadges()` returns accurate counts matching the live database.

---

### Ticket 3: Sidebar Dynamic Badge Decoupling (`TICK-NAV-03`)
- **Objective**: Replace hardcoded badges in `sidebar.tsx` with live telemetry.
- **Scope & Files**:
  - `plookpinto-admin/src/components/layout/sidebar.tsx`
- **Tasks**:
  1. Remove static `badge: "4"`, `badge: "5"`, `badge: "3"` from `navigationGroups`.
  2. Dynamically assign badges based on `getSidebarTelemetryBadges()`.
  3. Suppress badge (`badge: undefined`) when count is 0.
- **Definition of Done**: Sidebar shows `1` for Farm Audits and no badges for Payment Slips or Issue Claims (since counts are 0).

---

### Ticket 4: Header Live Notifications Integration (`TICK-NAV-04`)
- **Objective**: Replace static `INITIAL_NOTIFICATIONS` in `header.tsx` with live alerts.
- **Scope & Files**:
  - `plookpinto-admin/src/components/layout/header.tsx`
- **Tasks**:
  1. Fetch live alerts (temperature violations, pending shop audits, pending orders).
  2. Display actual unread count on bell icon.
  3. Provide clean empty state when no alerts exist.
- **Definition of Done**: Header notification bell accurately mirrors real events in Supabase.

---

### Ticket 5: Navigation & Telemetry Badges Test Suite (`TICK-NAV-05`)
- **Objective**: Write unit tests verifying exclusive route matching, zero-count suppression, and flat token compliance.
- **Scope & Files**:
  - `plookpinto-admin/src/__tests__/telemetry.test.ts`
- **Tasks**:
  1. Test active route matcher logic with `/stores` vs `/stores/audits`.
  2. Test zero-count badge suppression logic.
  3. Verify zero drop shadows and flat design compliance.
- **Definition of Done**: All tests pass in `npm test`.
