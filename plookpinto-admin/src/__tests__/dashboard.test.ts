import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  classifyProduceType,
  createSparseWeeklyBuckets,
  createSparseMonthlyBuckets,
  createSparseYearlyBuckets,
  aggregateOrderItemsToMultiTimeframe,
} from "../lib/dashboard/aggregation.ts";

describe("Dashboard Overview Screen (/) Flat Transformation (TICK-UI-04, ADR 0008, ADR 0009)", () => {
  const dashboardPagePath = fileURLToPath(
    new URL("../app/(dashboard)/page.tsx", import.meta.url)
  );
  const dashboardActionPath = fileURLToPath(
    new URL("../app/actions/dashboard.ts", import.meta.url)
  );
  const dashboardTypesPath = fileURLToPath(
    new URL("../lib/dashboard/types.ts", import.meta.url)
  );
  const fileContent = fs.readFileSync(dashboardPagePath, "utf-8");
  const actionContent = fs.readFileSync(dashboardActionPath, "utf-8");
  const typesContent = fs.readFileSync(dashboardTypesPath, "utf-8");

  describe("Breadcrumb & Page Header Specifications", () => {
    it("renders breadcrumb matching Home vector icon > Dashboard format and eliminates emoji", () => {
      assert.ok(
        fileContent.includes("<Home") || fileContent.includes("Home"),
        "Breadcrumb must contain vector Home icon"
      );
      assert.ok(
        !fileContent.includes("🏠"),
        "Breadcrumb must not contain raw home emoji per professional UI standards"
      );
      assert.ok(
        fileContent.includes("Dashboard"),
        "Breadcrumb must include 'Dashboard'"
      );
      assert.ok(
        fileContent.includes("&gt;") || fileContent.includes(">"),
        "Breadcrumb must include '>' separator"
      );
    });

    it("renders page title 'Overview / ภาพรวมศูนย์กระจายผลผลิต' with primary text in dark mode", () => {
      assert.ok(
        fileContent.includes("Overview / ภาพรวมศูนย์กระจายผลผลิต") ||
        (fileContent.includes("Overview") && fileContent.includes("ภาพรวมศูนย์กระจายผลผลิต")),
        "Page header must include Overview / ภาพรวมศูนย์กระจายผลผลิต"
      );
      assert.ok(
        fileContent.includes("text-[#F5F5F5]"),
        "Header title must enforce primary text in dark mode"
      );
    });

    it("excludes period dropdown and export actions to maintain clean minimalist header (refweb20)", () => {
      assert.ok(
        !fileContent.includes("selectedPeriod") && !fileContent.includes("📅"),
        "Must exclude period dropdown per refweb20 specifications"
      );
      assert.ok(
        !fileContent.includes("📥 Export") && !fileContent.includes("handleExport"),
        "Must exclude Export button per refweb20 specifications"
      );
    });
  });

  describe("Quick Operational Actions (Elevated to Top Position - ADR 0009)", () => {
    it("provides flat links to /stores/audits, /slips, and /orders", () => {
      assert.ok(
        fileContent.includes('href="/stores/audits"'),
        "Must include shortcut link to /stores/audits (ตรวจรับรองฟาร์ม)"
      );
      assert.ok(
        fileContent.includes('href="/slips"'),
        "Must include shortcut link to /slips (ตรวจสลิป)"
      );
      assert.ok(
        fileContent.includes('href="/orders"'),
        "Must include shortcut link to /orders (คำสั่งซื้อ)"
      );
    });

    it("positions Quick Operational Actions above KPI cards and Charts for instant dispatch", () => {
      const quickActionsIndex = fileContent.indexOf('href="/stores/audits"');
      const gmvKpiIndex = fileContent.indexOf("฿482,900");
      const chartIndex = fileContent.indexOf("<BarChart");

      assert.ok(
        quickActionsIndex !== -1 && gmvKpiIndex !== -1 && chartIndex !== -1,
        "All key sections must exist in the file"
      );
      assert.ok(
        quickActionsIndex < gmvKpiIndex,
        "Quick Operational Actions must precede KPI cards"
      );
      assert.ok(
        quickActionsIndex < chartIndex,
        "Quick Operational Actions must precede Weekly Bar Chart"
      );
    });

    it("styles shortcuts as compact action cards on Layer 2 with Layer 3 hover states", () => {
      assert.ok(
        fileContent.includes("bg-[#191919]"),
        "Shortcuts must use Layer 2 surface bg-[#191919]"
      );
      assert.ok(
        fileContent.includes("hover:bg-[#202020]"),
        "Shortcuts must use Layer 3 hover state hover:bg-[#202020]"
      );
      assert.ok(
        fileContent.includes("border-[#2A2A2A]"),
        "Shortcuts must use border-[#2A2A2A]"
      );
    });
  });

  describe("4 Flat KPI Stat Cards Specifications", () => {
    it("displays GMV Revenue (฿482,900, +12% green #45B887)", () => {
      assert.ok(
        fileContent.includes("฿482,900"),
        "KPI 1 must display ฿482,900 GMV Revenue"
      );
      assert.ok(
        fileContent.includes("+12%"),
        "KPI 1 must display +12% growth"
      );
      assert.ok(
        fileContent.includes("text-[#45B887]"),
        "KPI 1 growth indicator must use text-[#45B887]"
      );
    });

    it("displays KRI Inbound Tonnage (14.8 ตัน, +8% blue #5B8DEF)", () => {
      assert.ok(
        fileContent.includes("14.8 ตัน"),
        "KPI 2 must display 14.8 ตัน KRI Tonnage"
      );
      assert.ok(
        fileContent.includes("+8%"),
        "KPI 2 must display +8% growth"
      );
      assert.ok(
        fileContent.includes("text-[#5B8DEF]"),
        "KPI 2 growth indicator must use text-[#5B8DEF]"
      );
    });

    it("displays Active Farm Network (48 สวน, +3 mint #70C8B0)", () => {
      assert.ok(
        fileContent.includes("48 สวน"),
        "KPI 3 must display 48 สวน Active Farm Network"
      );
      assert.ok(
        fileContent.includes("+3"),
        "KPI 3 must display +3 growth"
      );
      assert.ok(
        fileContent.includes("text-[#70C8B0]"),
        "KPI 3 growth indicator must use text-[#70C8B0]"
      );
    });

    it("displays Inbound QC Pass Rate (98.4%, +1.2% green #45B887)", () => {
      assert.ok(
        fileContent.includes("98.4%"),
        "KPI 4 must display 98.4% Inbound QC Pass Rate"
      );
      assert.ok(
        fileContent.includes("+1.2%"),
        "KPI 4 must display +1.2% growth"
      );
      assert.ok(
        fileContent.includes("text-[#45B887]"),
        "KPI 4 growth indicator must use text-[#45B887]"
      );
    });

    it("enforces primary text figures, 1px border, and zero drop shadows", () => {
      assert.ok(
        fileContent.includes("text-[#F5F5F5]"),
        "KPI values must use primary text in dark mode"
      );
      assert.ok(
        fileContent.includes("bg-[#191919]"),
        "KPI cards must use Layer 2 bg-[#191919]"
      );
      assert.ok(
        fileContent.includes("shadow-none"),
        "KPI cards must enforce shadow-none"
      );
    });
  });

  describe("Recharts Weekly Bar Chart Specifications", () => {
    it("renders weekly Organic vs Seasonal produce tonnage data", () => {
      assert.ok(
        fileContent.includes("chartData"),
        "Chart must have structured weekly data"
      );
      assert.ok(
        fileContent.includes("organic") && fileContent.includes("seasonal"),
        "Chart must compare organic and seasonal data keys"
      );
    });

    it("applies exact Recharts colors: Organic #45B887 (Green) and Seasonal #70C8B0 (Mint)", () => {
      assert.ok(
        fileContent.includes("#45B887"),
        "Organic bar fill must be #45B887 (Green)"
      );
      assert.ok(
        fileContent.includes("#70C8B0"),
        "Seasonal bar fill must be #70C8B0 (Mint)"
      );
    });

    it("configures flat dark tooltip on #202020 with border #2A2A2A and #F5F5F5 text", () => {
      assert.ok(
        fileContent.includes("#202020"),
        "Tooltip must use Layer 3 recessed surface #202020"
      );
      assert.ok(
        fileContent.includes("#2A2A2A"),
        "Tooltip border must be #2A2A2A"
      );
      assert.ok(
        fileContent.includes("#F5F5F5"),
        "Tooltip text must be primary text #F5F5F5"
      );
    });

    it("configures flat grid stroke (#2A2A2A) and muted axis ticks (#858585)", () => {
      assert.ok(
        fileContent.includes("#2A2A2A"),
        "Chart grid and axis lines must use #2A2A2A"
      );
      assert.ok(
        fileContent.includes("#858585"),
        "Chart axis ticks must use #858585"
      );
    });
  });

  describe("KRI Inbound Chart Timeframe Granularity (TICK-CHART-01 to TICK-CHART-04, ADR 0014)", () => {
    it("renders segmented pill timeframe buttons (รายสัปดาห์, รายเดือน, รายปี) in chart card header", () => {
      assert.ok(
        fileContent.includes("รายสัปดาห์"),
        "Must render 'รายสัปดาห์' (Weekly) timeframe option"
      );
      assert.ok(
        fileContent.includes("รายเดือน"),
        "Must render 'รายเดือน' (Monthly) timeframe option"
      );
      assert.ok(
        fileContent.includes("รายปี"),
        "Must render 'รายปี' (Yearly) timeframe option"
      );
      assert.ok(
        fileContent.includes('role="tablist"') || fileContent.includes('role="tab"'),
        "Timeframe selector must use accessible tablist or tab roles"
      );
    });

    it("supports dynamic title mapping for weekly, monthly, and yearly intervals", () => {
      assert.ok(
        fileContent.includes("chartTitles"),
        "Must support dynamic chart titles"
      );
      assert.ok(
        typesContent.includes("รายเดือน (ตัน)"),
        "Must include Monthly chart title variant"
      );
      assert.ok(
        typesContent.includes("รายปี (ตัน)"),
        "Must include Yearly chart title variant"
      );
    });

    it("styles timeframe selector with Layer 3 surface (#202020), 1px border (#2A2A2A), and emerald active state (#45B887)", () => {
      assert.ok(
        fileContent.includes("bg-[#202020]"),
        "Selector container must use Layer 3 #202020 surface"
      );
      assert.ok(
        fileContent.includes("border-[#2A2A2A]"),
        "Selector container must use 1px border #2A2A2A"
      );
      assert.ok(
        fileContent.includes("text-[#45B887]") || fileContent.includes("bg-[#45B887]/15"),
        "Active timeframe button must use agricultural emerald accent"
      );
    });

    it("binds Recharts BarChart to active multi-timeframe dataset with period dataKey", () => {
      assert.ok(
        fileContent.includes("activeChartData"),
        "BarChart must bind to dynamic activeChartData"
      );
      assert.ok(
        fileContent.includes('dataKey="period"'),
        "XAxis must bind to period dataKey"
      );
    });

    it("enforces that dashboard server action exports only async functions per Next.js server actions rule (TICK-CHART-01)", () => {
      assert.ok(
        !actionContent.includes("export const DEFAULT_MULTI_CHART_DATA"),
        "Must not export non-function constants from use server file"
      );
      assert.ok(
        actionContent.includes("export async function getDashboardOverviewStats"),
        "Must export async getDashboardOverviewStats function"
      );
    });

    it("provides complete multi-timeframe datasets and types in dashboard types (TICK-CHART-01)", () => {
      assert.ok(
        typesContent.includes("DEFAULT_MULTI_CHART_DATA"),
        "Types must define DEFAULT_MULTI_CHART_DATA"
      );
      assert.ok(
        typesContent.includes("MultiTimeframeChartData"),
        "Types must define MultiTimeframeChartData interface"
      );
      assert.ok(
        typesContent.includes("ChartTimeframe"),
        "Types must define ChartTimeframe type"
      );
      assert.ok(
        typesContent.includes("weekly:") && typesContent.includes("monthly:") && typesContent.includes("yearly:"),
        "Types must contain weekly, monthly, and yearly collections"
      );
      assert.ok(
        typesContent.includes("สัปดาห์ 1") && typesContent.includes("สัปดาห์ 7"),
        "Weekly data must span 7 weeks"
      );
      assert.ok(
        typesContent.includes("ม.ค.") && typesContent.includes("ธ.ค."),
        "Monthly data must span 12 months"
      );
      assert.ok(
        typesContent.includes("2022") && typesContent.includes("2026"),
        "Yearly data must span 5 years"
      );
    });
  });

  describe("Inbound Produce Receiving Feed Table Specifications", () => {
    it("displays authentic fresh produce items and farm origins", () => {
      assert.ok(
        fileContent.includes("มะม่วงน้ำดอกไม้สีทอง"),
        "Feed must display มะม่วงน้ำดอกไม้สีทอง"
      );
      assert.ok(
        fileContent.includes("สวนป้าเพ็ญ"),
        "Feed must display farm origin สวนป้าเพ็ญ"
      );
      assert.ok(
        fileContent.includes("ผักเคลไดโนเสาร์ GAP"),
        "Feed must display ผักเคลไดโนเสาร์ GAP"
      );
      assert.ok(
        fileContent.includes("เมลอนญี่ปุ่นปลอดสาร"),
        "Feed must display เมลอนญี่ปุ่นปลอดสาร"
      );
      assert.ok(
        fileContent.includes("อะโวคาโดพันธุ์แฮสส์"),
        "Feed must display อะโวคาโดพันธุ์แฮสส์"
      );
    });

    it("displays cold-chain temperature tags and QC status badges with exact accent palette", () => {
      assert.ok(
        fileContent.includes("4°C") && (fileContent.includes("2-4°C") || fileContent.includes("10°C")),
        "Feed must display cold-chain temperature readings (e.g. 2-4°C, 10°C)"
      );
      assert.ok(
        fileContent.includes("ผ่านเกณฑ์"),
        "Feed must display 'ผ่านเกณฑ์' QC status"
      );
      assert.ok(
        fileContent.includes("รอตรวจ"),
        "Feed must display 'รอตรวจ' QC status"
      );
      assert.ok(
        fileContent.includes("text-[#45B887]") && fileContent.includes("text-[#A7A7A7]"),
        "Feed status badges must use #45B887 for pass and #A7A7A7 for pending"
      );
    });
  });

  describe("Elimination of Verbose Hero Banner for Concise Above-The-Fold Layout (ADR 0009)", () => {
    it("eliminates verbose hero paragraph and marketing copy to preserve vertical space", () => {
      assert.ok(
        !fileContent.includes("เชื่อมโยงผลผลิตสดจากเกษตรกรไทย 284 ชุมชน"),
        "Must eliminate verbose marketing paragraph"
      );
      assert.ok(
        !fileContent.includes("rounded-3xl"),
        "Must eliminate oversized rounded-3xl hero container"
      );
    });
  });

  describe("Live KRI Inbound Chart Aggregation & Sparse Bucket Padding (TICK-LIVE-01 to TICK-LIVE-04, ADR 0015)", () => {
    it("classifies produce items into 'organic' vs 'seasonal' based on domain keywords (TICK-LIVE-01)", () => {
      assert.equal(classifyProduceType("ไข่ไก่ออร์แกนิก แผง 30 ฟอง"), "organic");
      assert.equal(classifyProduceType("ผักเคลไดโนเสาร์ GAP"), "organic");
      assert.equal(classifyProduceType("เมลอนญี่ปุ่นปลอดสาร"), "organic");
      assert.equal(classifyProduceType("มะเขือเทศราชินีอินทรีย์"), "organic");
      assert.equal(classifyProduceType("ผักสลัดไฮโดรโปนิกส์"), "organic");
      assert.equal(classifyProduceType("แอปเปิ้ลแดงนำเข้า แพ็ค 1 กก."), "seasonal");
      assert.equal(classifyProduceType("มะม่วงน้ำดอกไม้สีทอง"), "seasonal");
      assert.equal(classifyProduceType("อะโวคาโดพันธุ์แฮสส์"), "seasonal");
    });

    it("generates sparse buckets with zero tonnage for all chronological intervals (TICK-LIVE-01)", () => {
      const weekly = createSparseWeeklyBuckets();
      assert.equal(weekly.length, 7, "Weekly buckets must contain exactly 7 weeks");
      assert.equal(weekly[0].period, "สัปดาห์ 1");
      assert.equal(weekly[6].period, "สัปดาห์ 7");
      assert.ok(weekly.every((w) => w.organic === 0 && w.seasonal === 0));

      const monthly = createSparseMonthlyBuckets();
      assert.equal(monthly.length, 12, "Monthly buckets must contain exactly 12 calendar months");
      assert.equal(monthly[0].period, "ม.ค.");
      assert.equal(monthly[11].period, "ธ.ค.");
      assert.ok(monthly.every((m) => m.organic === 0 && m.seasonal === 0));

      const yearly = createSparseYearlyBuckets(2026);
      assert.equal(yearly.length, 5, "Yearly buckets must contain exactly 5 years");
      assert.equal(yearly[0].period, "2022");
      assert.equal(yearly[4].period, "2026");
      assert.ok(yearly.every((y) => y.organic === 0 && y.seasonal === 0));
    });

    it("aggregates live order items into active buckets and leaves unpopulated periods at zero (ปล่อยโล่ง) (TICK-LIVE-01, TICK-LIVE-03)", () => {
      const sampleItems = [
        {
          id: 1,
          qty: 2, // 2 kg -> 0.002 ton
          product_name: "แอปเปิ้ลแดงนำเข้า แพ็ค 1 กก.",
          orders: {
            created_at: "2026-10-29T17:00:21.448458+00:00",
            status: "pending_payment",
          },
        },
        {
          id: 2,
          qty: 2, // 2 packs -> 0.002 ton
          product_name: "ไข่ไก่ออร์แกนิก แผง 30 ฟอง",
          orders: {
            created_at: "2026-10-29T15:00:21.448458+00:00",
            status: "completed",
          },
        },
      ];

      const refDate = new Date("2026-10-31T12:00:00Z");
      const result = aggregateOrderItemsToMultiTimeframe(sampleItems, refDate);

      // Verify Monthly: Only October (index 9) has tonnage; months 0-8 and 10-11 remain strictly 0
      const octBucket = result.monthly[9];
      assert.equal(octBucket.period, "ต.ค.");
      assert.equal(octBucket.seasonal, 0.002, "Seasonal produce must be 0.002 tons");
      assert.equal(octBucket.organic, 0.002, "Organic produce must be 0.002 tons");

      const emptyMonths = result.monthly.filter((_, idx) => idx !== 9);
      assert.equal(emptyMonths.length, 11);
      assert.ok(
        emptyMonths.every((m) => m.organic === 0 && m.seasonal === 0),
        "All 11 inactive months must have 0 tonnage for clean unpopulated display (ปล่อยโล่ง)"
      );

      // Verify Weekly: Latest week 7 (index 6) has 0.002 each; weeks 1-6 are 0
      assert.equal(result.weekly[6].period, "สัปดาห์ 7");
      assert.equal(result.weekly[6].organic, 0.002);
      assert.equal(result.weekly[6].seasonal, 0.002);
      assert.ok(result.weekly.slice(0, 6).every((w) => w.organic === 0 && w.seasonal === 0));

      // Verify Yearly: 2026 has 0.002 each; 2022-2025 are 0
      assert.equal(result.yearly[4].period, "2026");
      assert.equal(result.yearly[4].organic, 0.002);
      assert.equal(result.yearly[4].seasonal, 0.002);
      assert.ok(result.yearly.slice(0, 4).every((y) => y.organic === 0 && y.seasonal === 0));
    });

    it("excludes cancelled orders from live tonnage accumulation (TICK-LIVE-01)", () => {
      const itemsWithCancelled = [
        {
          id: 3,
          qty: 5000,
          product_name: "แตงโมอินทรีย์",
          orders: {
            created_at: "2026-10-25T10:00:00Z",
            status: "cancelled",
          },
        },
      ];
      const result = aggregateOrderItemsToMultiTimeframe(
        itemsWithCancelled,
        new Date("2026-10-31T12:00:00Z")
      );
      assert.ok(result.monthly.every((m) => m.organic === 0 && m.seasonal === 0));
    });

    it("connects dashboard server action to live order_items and orders tables (TICK-LIVE-02)", () => {
      assert.ok(
        actionContent.includes('supabase.from("order_items")'),
        "Server action must query order_items table"
      );
      assert.ok(
        actionContent.includes('supabase.from("orders")'),
        "Server action must query orders table"
      );
      assert.ok(
        actionContent.includes("aggregateOrderItemsToMultiTimeframe"),
        "Server action must aggregate items via aggregateOrderItemsToMultiTimeframe"
      );
    });

    it("initializes frontend chart state with EMPTY_SPARSE_CHART_DATA before live telemetry arrives (TICK-LIVE-03)", () => {
      assert.ok(
        typesContent.includes("EMPTY_SPARSE_CHART_DATA"),
        "types.ts must define EMPTY_SPARSE_CHART_DATA"
      );
      assert.ok(
        fileContent.includes("EMPTY_SPARSE_CHART_DATA"),
        "page.tsx must import and utilize EMPTY_SPARSE_CHART_DATA"
      );
    });
  });

  describe("Zero Drop Shadow & Flat Design Compliance", () => {
    it("forbids all drop shadow utility classes (shadow-sm, shadow-md, shadow-lg, shadow-xl, shadow-2xl)", () => {
      const shadowMatches = fileContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);
      assert.equal(
        shadowMatches,
        null,
        `Dashboard page must have zero drop shadow classes, found: ${shadowMatches?.join(", ")}`
      );
    });

    it("verifies explicit shadow-none declarations across main containers", () => {
      assert.ok(
        fileContent.includes("shadow-none"),
        "Dashboard components must explicitly specify shadow-none"
      );
    });
  });
});
