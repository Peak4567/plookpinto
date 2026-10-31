---
title: "0014: Overview Chart Timeframe Granularity (Weekly, Monthly, Yearly)"
type: adr
status: accepted
tags:
  - adr
  - overview
  - charts
  - dashboard
  - ui-ux
created: 2026-10-31
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[OVERVIEW-CHART-TIMEFRAME-SPEC]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0007-refweb20-clean-flat-dark-styling-and-decoupling]]"
  - "[[0008-custom-dark-palette-and-collapsible-sidebar]]"
  - "[[0009-compact-above-the-fold-overview-layout]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0014: Overview Chart Timeframe Granularity (Weekly, Monthly, Yearly)

## Status
Accepted

## Context
In [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]] and [[GLOSSARY#Clean Overview Header|Clean Overview Header]], secondary controls such as the global period dropdown (`[This Month ∨]`) and export button were eliminated from the top page header of `/` to maintain a clutter-free, operational overview.

However, warehouse managers, distribution directors, and supply chain analysts require the ability to examine agricultural produce receiving trends at multiple time scales:
1. **Short-term tactical view (Weekly)**: Tracking weekly fluctuations in cold-chain inbound tonnage to manage short-term warehouse intake and immediate cold storage capacity.
2. **Medium-term seasonal view (Monthly)**: Monitoring harvest patterns across seasons and evaluating monthly growth between certified organic/GAP produce and standard seasonal produce.
3. **Long-term strategic view (Yearly)**: Evaluating year-over-year expansion of the Pinto farm network and aggregate annual intake volume.

To satisfy this operational need without violating the header cleanliness constraints of ADR 0007 or introducing visual clutter, a localized timeframe switching mechanism is required.

## Decision

1. **Card-Level Segmented Pill Selector ([[GLOSSARY#KRI Timeframe Selector|KRI Timeframe Selector]])**:
   - Install a 3-button segmented pill group (`รายสัปดาห์` | `รายเดือน` | `รายปี`) directly in the header of the KRI Produce Receiving Chart card, replacing the static badge `"7 สัปดาห์ล่าสุด"`.
   - Adhere strictly to [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]] and [[0008-custom-dark-palette-and-collapsible-sidebar|ADR 0008]]:
     - Container: Layer 3 surface (`bg-[#202020]`), 1px border (`border-[#2A2A2A]`), rounded pill container (`rounded-lg`).
     - Inactive buttons: Muted text (`text-[#858585]`), hover state (`hover:text-[#F5F5F5] hover:bg-[#252525]`).
     - Active button: Agricultural emerald highlight (`bg-[#45B887]/15 text-[#45B887] border border-[#45B887]/30`).
     - Shadows: Strictly zero drop shadow (`shadow-none`).

2. **Scoped Impact & Dynamic Header Context**:
   - Switching timeframes affects **only** the KRI Produce Receiving Chart dataset and its dynamic card title:
     - `weekly`: "สถิติผลผลิตรับเข้าคลัง KRI รายสัปดาห์ (ตัน)"
     - `monthly`: "สถิติผลผลิตรับเข้าคลัง KRI รายเดือน (ตัน)"
     - `yearly`: "สถิติผลผลิตรับเข้าคลัง KRI รายปี (ตัน)"
   - Top-level KPI cards (GMV Revenue, Total Inbound Tonnage, Active Farm Network, Inbound QC Pass Rate) remain unchanged, preserving their role as fixed high-level benchmark indicators.

3. **Standardized Time Windows & Granularity**:
   - **Weekly (`weekly`)**: 7 latest rolling weeks (`สัปดาห์ 1` ถึง `สัปดาห์ 7`), comparing organic vs seasonal tonnage.
   - **Monthly (`monthly`)**: 12 calendar months (`ม.ค.` ถึง `ธ.ค.`), comparing monthly organic vs seasonal tonnage.
   - **Yearly (`yearly`)**: 5 consecutive years (`2022` ถึง `2026`), capturing macro production scale.

4. **Zero-Latency Multi-Timeframe Payload**:
   - Extend `getDashboardOverviewStats()` in `src/app/actions/dashboard.ts` to return pre-aggregated datasets for all three dimensions:
     ```typescript
     chartData: {
       weekly: { name: string; organic: number; seasonal: number }[];
       monthly: { name: string; organic: number; seasonal: number }[];
       yearly: { name: string; organic: number; seasonal: number }[];
     }
     ```
   - Retain backward compatibility so existing consumers referencing `chartData` as an array fallback gracefully.
   - Deliver zero network latency and smooth Recharts transitions when toggling periods on the client.

## Consequences
- Operational users can seamlessly switch between weekly, monthly, and yearly receiving trends without leaving the overview dashboard.
- Full compliance with [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]] and [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]] (zero page-header clutter, zero drop shadows).
- Instant UI responsiveness with no loading flickers during period toggling.
