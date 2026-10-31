---
title: "Specification: Live KRI Inbound Chart Aggregation & Sparse Bucket Padding"
type: spec
status: active
tags:
  - spec
  - overview
  - charts
  - database
  - supabase
created: 2026-10-31
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0015-live-kri-chart-aggregation-and-sparse-bucket-padding]]"
  - "[[0014-overview-chart-timeframe-granularity]]"
  - "[[0010-supabase-live-database-integration-and-mock-decoupling]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Live KRI Inbound Chart Aggregation & Sparse Bucket Padding

**ADR Reference**: [[0015-live-kri-chart-aggregation-and-sparse-bucket-padding|ADR 0015: Live KRI Chart Aggregation & Sparse Bucket Padding]]  
**Domain Terms**: [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]], [[GLOSSARY#Live Database Integration|Live Database Integration]], [[GLOSSARY#Sparse Bucket Padding|Sparse Bucket Padding]], [[GLOSSARY#KRI Timeframe Selector|KRI Timeframe Selector]]  
**Status**: Approved & Ready for Implementation  

---

## Problem Statement

While the Overview screen (`/`) of [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] provides an interactive 3-way timeframe selector (`รายสัปดาห์`, `รายเดือน`, `รายปี`), the underlying chart data continues to display synthetic placeholder numbers from `DEFAULT_MULTI_CHART_DATA`. 

This disconnect presents significant operational issues:
1. Administrators and warehouse auditors cannot view actual platform transactions, creating false impressions of inventory intake and demand.
2. In early-stage or seasonal operations where certain months or weeks have no produce dispatches, artificial mock data obscures which time intervals truly experienced zero activity.
3. Completely omitting empty date buckets would cause the Recharts X-axis to compress irregularly (e.g. showing only October without displaying the surrounding months), which destroys chronological context and analytical readability.

---

## Solution

Connect the overview chart directly to the live PostgreSQL database via Supabase by joining `public.order_items` with `public.orders`. 

Implement **Sparse Bucket Padding ([[GLOSSARY#Sparse Bucket Padding|Sparse Bucket Padding]])**, where all chronological slots (7 rolling weeks, 12 calendar months, 5 calendar years) are explicitly initialized with `0` tonnage. When real transaction records fall into a specific time bucket, their tonnage is aggregated and categorized into **Organic & GAP** vs **Seasonal Produce**. Any intervals lacking transaction data remain at `0`, creating the requested clean "ปล่อยโล่ง" (uncluttered blank) display while preserving complete X-axis intervals.

---

## User Stories

1. As a platform administrator, I want the KRI chart to reflect actual orders from the live database, so that I am evaluating authentic platform business performance rather than simulated fixtures.
2. As a warehouse operations officer, I want weeks or months with no orders to show zero bars (ปล่อยโล่ง), so that I can immediately identify seasonal downtime or inventory gaps.
3. As a financial analyst, I want the monthly chart view to display all 12 calendar months (`ม.ค.` – `ธ.ค.`), so that I can clearly see when produce began flowing (e.g. October 2026) in comparison to inactive months.
4. As an executive reviewer, I want the yearly chart view to display 5 consecutive years (`2022` – `2026`), so that I can observe the inception year versus prior inactive years.
5. As an inventory auditor, I want products containing organic keywords (`ออร์แกนิก`, `GAP`, `อินทรีย์`, `ปลอดสาร`) to be attributed to the green bar (`#45B887`) and conventional produce to the mint bar (`#70C8B0`), so that certification proportions match reality.
6. As a supply chain planner, I want item quantities (`qty`) to be converted to metric tons (`qty / 1000`) with precise decimals, so that the chart scale remains truthful to warehouse tonnage.
7. As a system operator, I want the server action query to execute in a single performant batch without N+1 query overhead, so that the overview page continues to load quickly.
8. As a frontend user, I want the chart tooltip to display exact decimal tonnage (e.g. `0.002 ตัน`) for active bars and `0 ตัน` for inactive intervals, so that hover details are unmistakable.
9. As an automated test engineer, I want unit and consistency tests to verify that empty time buckets are filled with zero rather than synthetic numbers, preventing silent regressions.
10. As a mobile operator, I want sparse charts with only 1 or 2 active bars to render cleanly without layout distortion, so that viewing on tablets and phones remains readable.

---

## Implementation Decisions

### 1. Modules Modified
- **`plookpinto-admin/src/app/actions/dashboard.ts`**:
  - Update `getDashboardOverviewStats()` to query `public.order_items` joined with `public.orders` (`orders.created_at`, `orders.status`).
  - Implement sparse bucket generation algorithms for `weekly`, `monthly`, and `yearly` timeframes.
  - Eliminate all fallback references to synthetic `DEFAULT_MULTI_CHART_DATA` in production paths.
- **`plookpinto-admin/src/lib/dashboard/types.ts`**:
  - Define `EMPTY_SPARSE_CHART_DATA` as the zero-initialized baseline.
  - Retain `DEFAULT_MULTI_CHART_DATA` purely for unit testing and offline demo stubs.
- **`plookpinto-admin/src/app/(dashboard)/page.tsx`**:
  - Consume live aggregated multi-timeframe chart data seamlessly.
  - Ensure Recharts handles 0-value bars gracefully without clipping or overlapping.

### 2. Aggregation & Categorization Logic

```typescript
// Classification Helper
export function classifyProduceType(productName: string): "organic" | "seasonal" {
  const normalized = (productName || "").toLowerCase();
  const isOrganic = /ออร์แกนิก|อินทรีย์|gap|ปลอดสาร|ไฮโดรโปนิกส์/.test(normalized);
  return isOrganic ? "organic" : "seasonal";
}

// Sparse Bucket Generators:
// 1. Weekly: 7 continuous rolling weeks ending in current week
// 2. Monthly: 12 calendar months ("ม.ค." through "ธ.ค.") for current year
// 3. Yearly: 5 continuous years (current year - 4 through current year)
```

### 3. Metric Conversion Formula
$$\text{Tonnage (ตัน)} = \frac{\sum \text{qty}}{1000}$$
- Formatted to 3 decimal places when $< 1$ ton, and 1 decimal place when $\ge 1$ ton.

---

## Testing Decisions

### Good Test Criteria
- Verify that when zero orders exist for a bucket, the resulting dataset contains `organic: 0` and `seasonal: 0` (sparse padding).
- Verify that items with `'ออร์แกนิก'` are categorized into `organic` and non-organic items into `seasonal`.
- Verify that real database queries do not inject mock numbers into unpopulated months.

### Targeted Test Suite
- **`src/__tests__/dashboard.test.ts`**:
  - Add test asserting sparse bucket initialization (12 months with 0s for unpopulated months).
  - Add test verifying keyword-based produce classification logic.
  - Verify that `src/app/actions/dashboard.ts` queries `order_items` and `orders`.

---

## Out of Scope

1. **Complex Tare Weight Deductions**: Detailed packaging tare deduction is out of scope; direct conversion of `qty / 1000` is used.
2. **Sub-Daily Hourly Aggregation**: Hourly intake visualization belongs to warehouse operational logs and is not needed for the overview dashboard.
3. **Database Schema Alterations**: No new database tables or columns are required; existing `order_items` and `orders` tables are utilized.

---

## Further Notes

- In the current live database environment, two authentic orders exist in late October 2026. The monthly chart will naturally render a single dual-bar pair for `ต.ค.` and remain completely flat/blank for the other 11 months, exactly fulfilling the stakeholder's requirement.
