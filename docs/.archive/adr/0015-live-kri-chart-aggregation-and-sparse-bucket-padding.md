---
title: "0015: Live KRI Chart Aggregation & Sparse Bucket Padding"
type: adr
status: accepted
tags:
  - adr
  - overview
  - charts
  - database
  - supabase
created: 2026-10-31
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[LIVE-KRI-CHART-SPEC]]"
  - "[[0014-overview-chart-timeframe-granularity]]"
  - "[[0010-supabase-live-database-integration-and-mock-decoupling]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0015: Live KRI Chart Aggregation & Sparse Bucket Padding

## Status
Accepted

## Context
Following the implementation of [[0014-overview-chart-timeframe-granularity|ADR 0014]] (which introduced the client-side timeframe switcher for Weekly, Monthly, and Yearly intervals), the produce receiving chart on the Overview screen (`/`) still relied on pre-fabricated synthetic data (`DEFAULT_MULTI_CHART_DATA`).

Stakeholders requested the complete decoupling of mock chart records in favor of authentic live transaction data from Supabase PostgreSQL, with an explicit operational constraint:
> *"เชื่อมกับข้อมูลจริงจาก Database เลย ส่วนที่ไม่มีก็ปล่อยโล่งไว้ในกราฟ"*  
> (Connect directly to real data from the database. For periods without data, leave them completely blank/empty in the chart.)

To implement this without distorting the X-axis chronological scale or causing chart rendering collapse, an architectural aggregation and sparse-bucket padding mechanism is required.

## Decision

1. **Live Transaction Aggregation via `order_items` & `orders`**:
   - Query live sales and produce dispatch items from `public.order_items` joined with `public.orders` using `orders.created_at`.
   - Calculate produce tonnage by mapping integer order quantity `qty` to metric tons (`qty / 1000`).

2. **Categorical Classification (Organic & GAP vs Seasonal)**:
   - Perform deterministic keyword classification on `product_name`:
     - If `product_name` contains `'ออร์แกนิก'`, `'อินทรีย์'`, `'GAP'`, `'ปลอดสาร'`, or `'ไฮโดรโปนิกส์'` ➔ Classified as **Organic & GAP** (`organic`).
     - All other produce items ➔ Classified as **Seasonal Produce** (`seasonal`).

3. **Sparse Bucket Padding ([[GLOSSARY#Sparse Bucket Padding|Sparse Bucket Padding]])**:
   - Maintain fixed chronological time buckets across all three intervals to ensure visual clarity:
     - **Weekly (7 Rolling Weeks)**: Generate 7 continuous weekly intervals ending in the current week. Intervals with no live orders receive `organic: 0` and `seasonal: 0`.
     - **Monthly (12 Calendar Months)**: Generate all 12 calendar months (`ม.ค.` – `ธ.ค.`) for the active year. Months with no transactions remain `0`.
     - **Yearly (5 Consecutive Years)**: Generate 5 consecutive years (`2022` – `2026`). Inactive years remain `0`.
   - Recharts renders zero-value points as flat baselines without vertical bars, creating the requested "ปล่อยโล่ง" (clean blank intervals) effect while preserving complete axis labels.

4. **Zero-Overhead Server Action Integration**:
   - Execute the live aggregation inside `getDashboardOverviewStats()` in [`src/app/actions/dashboard.ts`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/app/actions/dashboard.ts).
   - If database queries fail or yield empty results, return cleanly padded zero-buckets rather than falling back to synthetic dummy data.

## Consequences
- The overview chart accurately reflects genuine platform agricultural activity with zero mock contamination.
- The visual presentation clearly communicates active harvest/order periods versus idle periods.
- Full compliance with [[0010-supabase-live-database-integration-and-mock-decoupling|ADR 0010]] (Mock Decoupling) and [[0014-overview-chart-timeframe-granularity|ADR 0014]] (Timeframe Granularity).
