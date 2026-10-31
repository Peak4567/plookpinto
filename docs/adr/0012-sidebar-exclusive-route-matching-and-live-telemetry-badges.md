---
title: "0012: Sidebar Exclusive Route Matching and Live Telemetry Badges"
type: adr
status: accepted
tags:
  - adr
  - navigation
  - sidebar
  - telemetry
created: 2026-10-28
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[SIDEBAR-TELEMETRY-SPEC]]"
  - "[[0004-pinto-agri-hub-ui-and-matrix-rbac]]"
  - "[[0008-custom-dark-palette-and-collapsible-sidebar]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0012: Sidebar Exclusive Route Matching and Live Telemetry Badges

## Status
Accepted

## Context
During visual and functional verification, administrators discovered two interrelated issues in the navigation sidebar and header notification bell:
1. **Concurrent Active Highlights**: When navigating to `/stores/audits` (Farm Audits), both "Stores & Farms" (`/stores`) and "Farm Audits" (`/stores/audits`) were highlighted as active simultaneously. This occurred because the route matching logic used greedy prefix matching (`pathname.startsWith(item.href + '/')`), causing `/stores` to evaluate to true for `/stores/audits`. ([[GLOSSARY#Exclusive Route Active Matching|Exclusive Route Active Matching]]).
2. **Hardcoded Static Badges & Discrepancies**:
   - The sidebar navigation items possessed hardcoded badges (`Farm Audits: 4`, `Payment Slips: 5`, `Issue Claims: 3`), completely detached from the live database. In reality, the database had 1 pending store audit (`ร้านวาลิก`), 0 pending payment slips, and 0 open dispute tickets.
   - The global header notification dropdown was initialized with static mock records (`INITIAL_NOTIFICATIONS`), creating confusion and inconsistency with actual operational data.

Detailed in [[SIDEBAR-TELEMETRY-SPEC|SIDEBAR-TELEMETRY-SPEC.md]].

## Decision
1. **Exclusive Route Active Matching**:
   - Modify the sidebar active state resolution in `sidebar.tsx`:
     - For `item.href === "/stores"`, explicitly match exact `/stores` or subpaths excluding `/stores/audits`:
       `pathname === "/stores" || (pathname.startsWith("/stores/") && !pathname.startsWith("/stores/audits"))`.
     - For `item.href === "/stores/audits"`, match `pathname === "/stores/audits" || pathname.startsWith("/stores/audits/")`.
2. **Dynamic Telemetry Badges**:
   - Create a dedicated server action `getSidebarBadgeCounts()` in `src/app/actions/telemetry.ts` querying live Supabase counts ([[GLOSSARY#Dynamic Telemetry Badges|Dynamic Telemetry Badges]]):
     - `pendingAudits`: Count of `shops` where `status = 'pending'`.
     - `pendingSlips`: Count of `orders` where `status = 'pending'`.
     - `openIssues`: Count of `tickets` where `status IN ('open', 'in_progress')`.
   - **Zero-Count Suppression**: If a count is `0`, omit the badge entirely (`badge: undefined`) to prevent visual clutter.
3. **Live Operational Notification Feed in Header**:
   - Refactor `src/components/layout/header.tsx` to populate notifications from live database telemetry ([[GLOSSARY#Live Operational Notification Feed|Live Operational Notification Feed]]):
     - Temperature violation logs from `shipment_cold_chain_logs` (`status = 'อุณหภูมิเกินเกณฑ์'`).
     - Pending farm certification applications from `shops` (`status = 'pending'`).
     - Pending order slips from `orders` (`status = 'pending'`).
   - Remove static mock arrays (`INITIAL_NOTIFICATIONS`).
4. **Instant Client Revalidation**:
   - Revalidate telemetry counts upon store approval/rejection or slip verification using Next.js cache revalidation and router refresh.

## Consequences
- Navigating to `/stores/audits` highlights strictly the Farm Audits tab.
- Sidebar and header badge counts match the database reality 100%.
- When there are 0 pending items, no deceptive or distracting red badges appear.
