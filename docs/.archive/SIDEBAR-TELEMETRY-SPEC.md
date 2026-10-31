---
title: "Specification: Sidebar Exclusive Route Matching & Live Telemetry Badges"
type: spec
status: active
tags:
  - spec
  - navigation
  - sidebar
  - telemetry
created: 2026-10-28
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Sidebar Exclusive Route Matching & Live Telemetry Badges

**ADR Reference**: [[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges|ADR 0012: Exclusive Route Matching & Dynamic Badges]]  
**Domain Terms**: [[GLOSSARY#Exclusive Route Active Matching|Exclusive Route Active Matching]], [[GLOSSARY#Dynamic Telemetry Badges|Dynamic Telemetry Badges]], [[GLOSSARY#Live Operational Notification Feed|Live Operational Notification Feed]]  
**Status**: Approved & Ready for Implementation  


---

## 1. Problem Statement
1. **Concurrent Active Highlights**: When opening `Farm Audits` (`/stores/audits`), both the `Stores & Farms` (`/stores`) tab and the `Farm Audits` (`/stores/audits`) tab display the active selected state.
2. **False Badge Notifications**: The navigation sidebar displays hardcoded badge counts: `Farm Audits: 4`, `Payment Slips: 5`, and `Issue Claims: 3`. In the actual Supabase database, there is only 1 pending audit (`ร้านวาลิก`), 0 pending payment slips, and 0 issue tickets.
3. **Mock Header Notification Dropdown**: The header bell dropdown renders 3 mock alerts that do not reflect actual live operational events.

---

## 2. Technical Architecture & Implementation Plan

### 2.1 Exclusive Route Active Matching in [`sidebar.tsx`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/components/layout/sidebar.tsx)
The route active evaluation function will be updated to:

```typescript
const isItemActive = (itemHref: string, pathname: string): boolean => {
  if (itemHref === "/") {
    return pathname === "/";
  }
  if (itemHref === "/settings") {
    return (
      pathname === "/settings" ||
      (pathname.startsWith("/settings/") && !pathname.startsWith("/settings/ai"))
    );
  }
  if (itemHref === "/stores") {
    // Exact match for /stores or subpaths, but EXCLUDE /stores/audits
    return (
      pathname === "/stores" ||
      (pathname.startsWith("/stores/") && !pathname.startsWith("/stores/audits"))
    );
  }
  return pathname === itemHref || pathname.startsWith(`${itemHref}/`);
};
```

### 2.2 Live Telemetry Action (`src/app/actions/telemetry.ts`)
Create a lightweight cached server action `getSidebarTelemetryBadges()` returning:

```typescript
export interface SidebarTelemetryBadges {
  pendingAudits: number;  // Count of public.shops where status = 'pending'
  pendingSlips: number;   // Count of public.orders where status = 'pending'
  openIssues: number;     // Count of public.tickets where status IN ('open', 'in_progress')
}
```

### 2.3 Dynamic Badge Injection in Sidebar
- Replace static badges in `navigationGroups`.
- In `Sidebar`, fetch `getSidebarTelemetryBadges()`.
- Format badges:
  - If `pendingAudits > 0`: `badge: String(pendingAudits)`, `badgeVariant: "mint"`
  - If `pendingAudits === 0`: `badge: undefined` (suppressed)
  - If `pendingSlips > 0`: `badge: String(pendingSlips)`, `badgeVariant: "rose"`
  - If `pendingSlips === 0`: `badge: undefined` (suppressed)
  - If `openIssues > 0`: `badge: String(openIssues)`, `badgeVariant: "rose"`
  - If `openIssues === 0`: `badge: undefined` (suppressed)

### 2.4 Live Header Notification Bell in [`header.tsx`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/components/layout/header.tsx)
- Query live alerts:
  - Cold-chain breaches from `shipment_cold_chain_logs` (`status = 'อุณหภูมิเกินเกณฑ์'`).
  - Pending farm verifications from `shops` (`status = 'pending'`).
  - Orders pending slip review from `orders` (`status = 'pending'`).
- Display actual count on the bell badge (e.g. `2` when 1 temp violation + 1 pending farm audit).
- If 0 notifications: show clean empty state ("ไม่มีการแจ้งเตือนใหม่").
