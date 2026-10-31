---
title: "Specification: Overview KRI Inbound Chart Timeframe Granularity"
type: spec
status: active
tags:
  - spec
  - overview
  - charts
  - dashboard
  - ui-ux
created: 2026-10-31
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0014-overview-chart-timeframe-granularity]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0007-refweb20-clean-flat-dark-styling-and-decoupling]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Overview KRI Inbound Chart Timeframe Granularity

**ADR Reference**: [[0014-overview-chart-timeframe-granularity|ADR 0014: Overview Chart Timeframe Granularity (Weekly, Monthly, Yearly)]]  
**Domain Terms**: [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]], [[GLOSSARY#Clean Overview Header|Clean Overview Header]], [[GLOSSARY#Flat Depth|Flat Depth]], [[GLOSSARY#KRI (Key Risk Indicator)|KRI]], [[GLOSSARY#KRI Timeframe Selector|KRI Timeframe Selector]]  
**Status**: Approved & Ready for Implementation  

---

## Problem Statement

Administrators, warehouse logistics managers, and supply chain directors navigating the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] Overview screen (`/`) currently see a fixed, static Recharts visualization displaying produce receiving tonnage for only the last 7 weeks ("7 สัปดาห์ล่าสุด"). 

While this weekly window provides immediate short-term tactical clarity for cold-chain intake, it fails to meet the broader analytical demands of platform governance:
1. Hub administrators cannot assess mid-term monthly intake patterns to anticipate cold-room storage bottlenecks across seasonal harvest peaks.
2. Agricultural analysts cannot evaluate multi-year aggregate growth trends comparing certified organic/GAP produce against conventional seasonal produce.
3. Attempting to add global filters to the page header would violate [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]] and [[GLOSSARY#Clean Overview Header|Clean Overview Header]], which strictly mandates zero dropdown clutter in the top-level overview navigation.

---

## Solution

Implement a localized, card-level timeframe selector ([[GLOSSARY#KRI Timeframe Selector|KRI Timeframe Selector]]) directly within the KRI Produce Receiving Chart card header. 

The selector features a 3-button segmented pill control (`รายสัปดาห์`, `รายเดือน`, `รายปี`) styled in accordance with the Aniq Flat Design System ([[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]]). Toggling between timeframes dynamically updates the chart's data points, X-axis labels, and the card's title with zero network latency, while leaving the top-level KPI summary cards unaffected.

---

## User Stories

1. As an agricultural logistics supervisor, I want to toggle the KRI chart to a weekly view (`รายสัปดาห์`), so that I can monitor daily-to-weekly cold-chain intake tonnage and balance warehouse receiving dock shifts.
2. As a procurement director, I want to toggle the KRI chart to a monthly view (`รายเดือน`), so that I can observe seasonal harvest curves and prepare cold storage allocation for high-yield harvest months.
3. As a platform executive, I want to toggle the KRI chart to a yearly view (`รายปี`), so that I can present multi-year adoption trends of organic and GAP-certified farming across our grower network to stakeholders.
4. As a hub administrator, I want the card title to dynamically adjust (e.g. from "รายสัปดาห์ (ตัน)" to "รายเดือน (ตัน)" or "รายปี (ตัน)"), so that the contextual unit of measurement is unmistakable at a glance.
5. As an operations specialist, I want the timeframe switching to happen instantly with zero loading delay, so that I can rapidly compare time horizons without breaking analytical focus.
6. As a design reviewer, I want the timeframe control to reside inside the chart card header rather than the main page header, so that the page respects the clean overview standards established in [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]].
7. As a dark mode user, I want the active timeframe button to highlight in emerald green (`#45B887`) with a subtle 1px border and zero drop shadow, so that the interface matches the established [[GLOSSARY#Flat Depth|Flat Depth]] design tokens.
8. As an auditor, I want the chart to maintain distinct color coding between Organic/GAP (`#45B887`) and Seasonal (`#70C8B0`) produce across all three timeframes, so that visual recognition remains consistent.
9. As a mobile administrator, I want the segmented pill buttons to wrap or scale cleanly on small screens, so that touch targets remain accessible and do not clip off-screen.
10. As a keyboard and screen-reader user, I want each timeframe button to have proper ARIA attributes (`role="tab"` or `aria-pressed`), so that the active selection is clearly announced.
11. As a systems developer, I want the server action payload to provide structured fallback data for all three time horizons, so that the chart renders reliably even if network connectivity is interrupted.

---

## Implementation Decisions

### 1. Modules Modified
- **`plookpinto-admin/src/app/(dashboard)/page.tsx`**:
  - Replace static `7 สัปดาห์ล่าสุด` badge in the chart header with the interactive segmented pill control.
  - Introduce local state `timeframe: "weekly" | "monthly" | "yearly"` (default: `"weekly"`).
  - Dynamically render card title based on active `timeframe`.
  - Pass the corresponding timeframe dataset to `<BarChart>` with dynamic X-axis `dataKey`.
- **`plookpinto-admin/src/app/actions/dashboard.ts`**:
  - Extend `DashboardOverviewStats` interface to support multi-timeframe chart payloads.
  - Provide pre-aggregated collections for `weekly`, `monthly`, and `yearly` dimensions.
  - Maintain backward compatibility with the flat `chartData` array format.

### 2. Interface Contracts & Data Shape

```typescript
export type ChartTimeframe = "weekly" | "monthly" | "yearly";

export interface ProduceTonnagePoint {
  period: string;    // e.g. "สัปดาห์ 1", "ม.ค.", "2024"
  organic: number;   // Inbound tonnage for Organic & GAP produce
  seasonal: number;  // Inbound tonnage for standard seasonal produce
}

export interface MultiTimeframeChartData {
  weekly: ProduceTonnagePoint[];
  monthly: ProduceTonnagePoint[];
  yearly: ProduceTonnagePoint[];
}

export interface DashboardOverviewStats {
  gmvRevenue: string;
  gmvDelta: string;
  inboundTonnage: string;
  tonnageDelta: string;
  activeFarms: string;
  farmsDelta: string;
  qcPassRate: string;
  qcDelta: string;
  chartData: MultiTimeframeChartData | ProduceTonnagePoint[];
  inboundFeed: InboundItemFeed[];
}
```

### 3. UI Tokens & Styling Specifications
- **Container**: `inline-flex items-center p-1 rounded-lg bg-[#202020] border border-[#2A2A2A] shadow-none`
- **Inactive Tab**: `px-2.5 py-1 text-xs font-semibold text-[#858585] rounded-md hover:text-[#F5F5F5] hover:bg-[#252525] transition shadow-none`
- **Active Tab**: `px-2.5 py-1 text-xs font-semibold text-[#45B887] bg-[#45B887]/15 border border-[#45B887]/30 rounded-md shadow-none`
- **Chart Palette**:
  - Organic & GAP Bar: `#45B887` (Emerald Green)
  - Seasonal Bar: `#70C8B0` (Mint)
  - Tooltip: `bg-[#202020] border-[#2A2A2A] text-[#F5F5F5]`
  - Cartesian Grid: `#2A2A2A`
  - Axis Ticks: `#858585`

---

## Testing Decisions

### Good Test Criteria
- Tests must inspect the external DOM rendering, behavior, and structural contracts of the page rather than internal component implementation details.
- Verify that clicking or selecting different timeframes updates the visible data keys and title context.
- Verify that no drop shadow classes (`shadow-md`, `shadow-lg`, etc.) are introduced.
- Verify strict adherence to [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]] regression guards (ensuring no `selectedPeriod` or `📅` dropdown is placed in the top page header).

### Targeted Test Suite
- **`src/__tests__/dashboard.test.ts`**:
  - Add unit and structural tests for the multi-timeframe toggle buttons (`รายสัปดาห์`, `รายเดือน`, `รายปี`).
  - Verify presence of weekly (7 weeks), monthly (12 months), and yearly (5 years) datasets.
  - Verify zero drop shadows across new UI elements.

---

## Out of Scope

1. **Filtering Top-Level KPI Cards**: The 4 summary metric cards (GMV Revenue, KRI Inbound Tonnage, Active Farm Network, QC Pass Rate) are monthly and operational benchmarks and will not be re-calculated when switching the chart timeframe.
2. **Custom Date Range Picker**: Arbitrary date range selection (calendar modal) is out of scope to prevent UI bloat; standard fixed operational intervals (`weekly`, `monthly`, `yearly`) are used.
3. **CSV/PDF Export from the Chart**: Dedicated report generation belongs to `/reports` and will not be added to the overview chart card.

---

## Further Notes

- By bundling all 3 timeframe datasets into the initial page load payload, client-side toggling exhibits instantaneous 0ms response time with seamless Recharts bar animations.
- The design strictly fulfills all criteria of [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]] (Aniq Flat Darklock) and [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]] (Clean Minimal Header).
