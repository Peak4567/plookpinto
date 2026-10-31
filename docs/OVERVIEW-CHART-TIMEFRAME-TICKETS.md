# Development Tickets: Overview KRI Inbound Chart Timeframe Granularity

**Source Spec**: [`docs/OVERVIEW-CHART-TIMEFRAME-SPEC.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/OVERVIEW-CHART-TIMEFRAME-SPEC.md)  
**ADR Reference**: [`docs/adr/0014-overview-chart-timeframe-granularity.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/adr/0014-overview-chart-timeframe-granularity.md)  
**Status**: Ready for Implementation  

---

## Ticket Summary Table

| Ticket ID | Title | Target Files | Priority | Status |
|:---|:---|:---|:---:|:---:|
| **TICK-CHART-01** | Multi-Timeframe Data Model & Server Action Payload | `src/app/actions/dashboard.ts` | P0 | **Completed** |
| **TICK-CHART-02** | Segmented Pill Timeframe Selector UI Component | `src/app/(dashboard)/page.tsx` | P0 | **Completed** |
| **TICK-CHART-03** | Dynamic Title & Recharts Multi-Timeframe Binding | `src/app/(dashboard)/page.tsx` | P0 | **Completed** |
| **TICK-CHART-04** | Unit Test Suite & Flat Design Compliance Verification | `src/__tests__/dashboard.test.ts` | P0 | **Completed** |

---

### Ticket 1: Multi-Timeframe Data Model & Server Action Payload (`TICK-CHART-01`)
- **Objective**: Extend `src/app/actions/dashboard.ts` and `DashboardOverviewStats` interface to provide pre-aggregated produce tonnage data across Weekly, Monthly, and Yearly timeframes.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/dashboard.ts`
- **Tasks**:
  1. Define types: `ChartTimeframe` (`"weekly" | "monthly" | "yearly"`) and `ProduceTonnagePoint` (`{ period: string; organic: number; seasonal: number }`).
  2. Structure `chartData` to return an object containing `{ weekly: [...], monthly: [...], yearly: [...] }` while maintaining backward compatibility for flat array consumers.
  3. Populate realistic agricultural fallback data:
     - `weekly`: 7 latest weeks (`สัปดาห์ 1` - `สัปดาห์ 7`)
     - `monthly`: 12 months (`ม.ค.` - `ธ.ค.`)
     - `yearly`: 5 years (`2022` - `2026`)
- **Definition of Done**: `getDashboardOverviewStats()` returns the expanded multi-timeframe payload cleanly without runtime errors.

---

### Ticket 2: Segmented Pill Timeframe Selector UI Component (`TICK-CHART-02`)
- **Objective**: Implement the Aniq-UI flat segmented pill button group within the KRI Produce Receiving Chart card header.
- **Scope & Files**:
  - `plookpinto-admin/src/app/(dashboard)/page.tsx`
- **Tasks**:
  1. Remove static badge `<span className="text-xs font-semibold bg-[#202020] text-[#B8B8B8] ...">7 สัปดาห์ล่าสุด</span>`.
  2. Implement segmented pill container using Layer 3 background (`bg-[#202020]`), 1px border (`border-[#2A2A2A]`), and `shadow-none`.
  3. Render 3 interactive options: `รายสัปดาห์`, `รายเดือน`, `รายปี`.
  4. Style active button with agricultural emerald accent (`bg-[#45B887]/15 text-[#45B887] border border-[#45B887]/30`) and inactive buttons with muted text (`text-[#858585] hover:text-[#F5F5F5]`).
  5. Bind buttons to local state `timeframe` with keyboard accessibility and ARIA roles.
- **Definition of Done**: Segmented pill group is positioned at the top-right of the chart card, visually matches the Flat Dark theme, and emits zero drop shadows.

---

### Ticket 3: Dynamic Title & Recharts Multi-Timeframe Binding (`TICK-CHART-03`)
- **Objective**: Connect the active timeframe state to the Recharts `<BarChart>` and dynamically adjust the card title.
- **Scope & Files**:
  - `plookpinto-admin/src/app/(dashboard)/page.tsx`
- **Tasks**:
  1. Dynamically render card title based on active timeframe:
     - `weekly`: "สถิติผลผลิตรับเข้าคลัง KRI รายสัปดาห์ (ตัน)"
     - `monthly`: "สถิติผลผลิตรับเข้าคลัง KRI รายเดือน (ตัน)"
     - `yearly`: "สถิติผลผลิตรับเข้าคลัง KRI รายปี (ตัน)"
  2. Feed the active dataset (`liveStats?.chartData[timeframe]` or fallback) to `<BarChart>`.
  3. Configure `<XAxis dataKey="period">` to render clean labels across all three intervals.
  4. Maintain Recharts colors: Organic `#45B887` and Seasonal `#70C8B0`.
- **Definition of Done**: Clicking between Weekly, Monthly, and Yearly updates the chart bars, X-axis labels, and title instantly with 0ms latency.

---

### Ticket 4: Unit Test Suite & Flat Design Compliance Verification (`TICK-CHART-04`)
- **Objective**: Update `dashboard.test.ts` to assert multi-timeframe functionality while preserving existing regression guards.
- **Scope & Files**:
  - `plookpinto-admin/src/__tests__/dashboard.test.ts`
- **Tasks**:
  1. Verify the chart header contains the segmented pill timeframe buttons (`รายสัปดาห์`, `รายเดือน`, `รายปี`).
  2. Verify dynamic title templates are supported.
  3. Confirm that the global page header remains clean and does not introduce `selectedPeriod` or `📅` dropdowns.
  4. Verify zero drop shadows (`shadow-none`) across all new elements.
  5. Run `npm test` and ensure all test suites pass with 100% success rate.
- **Definition of Done**: All test assertions in `dashboard.test.ts` pass cleanly with zero test failures.
