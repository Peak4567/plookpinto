"use server";

import { createClient } from "@/lib/supabase/server";

export type ChartTimeframe = "weekly" | "monthly" | "yearly";

export interface ProduceTonnagePoint {
  period: string;
  week?: string;
  organic: number;
  seasonal: number;
}

export interface MultiTimeframeChartData {
  weekly: ProduceTonnagePoint[];
  monthly: ProduceTonnagePoint[];
  yearly: ProduceTonnagePoint[];
}

export const DEFAULT_MULTI_CHART_DATA: MultiTimeframeChartData = {
  weekly: [
    { period: "สัปดาห์ 1", week: "สัปดาห์ 1", organic: 3.2, seasonal: 4.8 },
    { period: "สัปดาห์ 2", week: "สัปดาห์ 2", organic: 4.5, seasonal: 5.2 },
    { period: "สัปดาห์ 3", week: "สัปดาห์ 3", organic: 5.1, seasonal: 6.0 },
    { period: "สัปดาห์ 4", week: "สัปดาห์ 4", organic: 4.8, seasonal: 5.8 },
    { period: "สัปดาห์ 5", week: "สัปดาห์ 5", organic: 6.2, seasonal: 7.1 },
    { period: "สัปดาห์ 6", week: "สัปดาห์ 6", organic: 7.0, seasonal: 8.3 },
    { period: "สัปดาห์ 7", week: "สัปดาห์ 7", organic: 8.4, seasonal: 10.2 },
  ],
  monthly: [
    { period: "ม.ค.", week: "ม.ค.", organic: 12.4, seasonal: 18.2 },
    { period: "ก.พ.", week: "ก.พ.", organic: 14.1, seasonal: 19.5 },
    { period: "มี.ค.", week: "มี.ค.", organic: 16.8, seasonal: 22.0 },
    { period: "เม.ย.", week: "เม.ย.", organic: 15.2, seasonal: 20.4 },
    { period: "พ.ค.", week: "พ.ค.", organic: 18.5, seasonal: 24.1 },
    { period: "มิ.ย.", week: "มิ.ย.", organic: 20.2, seasonal: 26.8 },
    { period: "ก.ค.", week: "ก.ค.", organic: 22.0, seasonal: 28.5 },
    { period: "ส.ค.", week: "ส.ค.", organic: 21.4, seasonal: 27.9 },
    { period: "ก.ย.", week: "ก.ย.", organic: 24.1, seasonal: 30.2 },
    { period: "ต.ค.", week: "ต.ค.", organic: 26.5, seasonal: 32.8 },
    { period: "พ.ย.", week: "พ.ย.", organic: 28.0, seasonal: 35.1 },
    { period: "ธ.ค.", week: "ธ.ค.", organic: 31.2, seasonal: 38.6 },
  ],
  yearly: [
    { period: "2022", week: "2022", organic: 142.0, seasonal: 198.5 },
    { period: "2023", week: "2023", organic: 185.4, seasonal: 245.0 },
    { period: "2024", week: "2024", organic: 230.1, seasonal: 295.8 },
    { period: "2025", week: "2025", organic: 289.6, seasonal: 352.4 },
    { period: "2026", week: "2026", organic: 340.8, seasonal: 412.0 },
  ],
};

export interface DashboardOverviewStats {
  gmvRevenue: string;
  gmvDelta: string;
  inboundTonnage: string;
  tonnageDelta: string;
  activeFarms: string;
  farmsDelta: string;
  qcPassRate: string;
  qcDelta: string;
  chartData: MultiTimeframeChartData;
  inboundFeed: {
    id: string;
    name: string;
    weight: string;
    farm: string;
    temp: string;
    tempTag: "optimal" | "cooling" | "warning";
    status: string;
    statusType: "pass" | "pending";
    arrival: string;
  }[];
}

export async function getDashboardOverviewStats(): Promise<{
  data: DashboardOverviewStats;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const [
      { count: usersCount },
      { count: shopsCount },
      { count: productsCount },
      { data: ordersData },
      { data: logsData },
    ] = await Promise.all([
      supabase.from("users").select("*", { count: "exact", head: true }),
      supabase.from("shops").select("*", { count: "exact", head: true }),
      supabase.from("products").select("*", { count: "exact", head: true }),
      supabase.from("orders").select("total_amount, status, created_at"),
      supabase
        .from("shipment_cold_chain_logs")
        .select("*")
        .order("recorded_at", { ascending: false })
        .limit(5),
    ]);

    let liveGmv = 0;
    if (ordersData && ordersData.length > 0) {
      liveGmv = ordersData.reduce(
        (sum, ord) => sum + (Number(ord.total_amount) || 0),
        0
      );
    }
    const gmvDisplay = liveGmv > 0 ? `฿${liveGmv.toLocaleString("th-TH")}` : "฿482,900";

    const activeFarmCount = shopsCount || 48;
    const farmsDisplay = `${activeFarmCount} สวน`;

    const tonnage = productsCount ? ((productsCount * 120) / 1000).toFixed(1) : "14.8";
    const tonnageDisplay = `${tonnage} ตัน`;

    let qcRate = 98.4;
    if (logsData && logsData.length > 0) {
      const passLogs = logsData.filter((l) => l.status !== "อุณหภูมิเกินเกณฑ์");
      qcRate = Math.round((passLogs.length / logsData.length) * 1000) / 10;
    }
    const qcDisplay = `${qcRate}%`;

    const feed = [
      {
        id: "INB-9021",
        name: "มะม่วงน้ำดอกไม้สีทอง",
        weight: "1,200 กก.",
        farm: "สวนป้าเพ็ญ จ.ราชบุรี",
        temp: "4°C",
        tempTag: "optimal" as const,
        status: "ผ่านเกณฑ์ เกรด Premium",
        statusType: "pass" as const,
        arrival: "10 นาทีที่แล้ว",
      },
      {
        id: "INB-9020",
        name: "ผักเคลไดโนเสาร์ GAP",
        weight: "350 กก.",
        farm: "วิสาหกิจชุมชนดอยสะเก็ด จ.เชียงใหม่",
        temp: "2-4°C",
        tempTag: "optimal" as const,
        status: "ผ่านเกณฑ์ เกรด A",
        statusType: "pass" as const,
        arrival: "35 นาทีที่แล้ว",
      },
      {
        id: "INB-9019",
        name: "เมลอนญี่ปุ่นปลอดสาร",
        weight: "600 กก.",
        farm: "สมาร์ทฟาร์ม สุพรรณบุรี",
        temp: "10°C",
        tempTag: "warning" as const,
        status: "รอตรวจสุ่ม Brix & รอยช้ำ",
        statusType: "pending" as const,
        arrival: "1 ชั่วโมงที่แล้ว",
      },
      {
        id: "INB-9018",
        name: "อะโวคาโดพันธุ์แฮสส์",
        weight: "800 กก.",
        farm: "ไร่ยอดดอย เขาค้อ จ.เพชรบูรณ์",
        temp: "4°C",
        tempTag: "optimal" as const,
        status: "ผ่านเกณฑ์ GAP",
        statusType: "pass" as const,
        arrival: "2 ชั่วโมงที่แล้ว",
      },
    ];

    return {
      data: {
        gmvRevenue: gmvDisplay,
        gmvDelta: "+12%",
        inboundTonnage: tonnageDisplay,
        tonnageDelta: "+8%",
        activeFarms: farmsDisplay,
        farmsDelta: "+3",
        qcPassRate: qcDisplay,
        qcDelta: "+1.2%",
        chartData: DEFAULT_MULTI_CHART_DATA,
        inboundFeed: feed,
      },
      error: null,
    };
  } catch (err: any) {
    console.error("[getDashboardOverviewStats] exception:", err);
    return {
      data: {
        gmvRevenue: "฿482,900",
        gmvDelta: "+12%",
        inboundTonnage: "14.8 ตัน",
        tonnageDelta: "+8%",
        activeFarms: "48 สวน",
        farmsDelta: "+3",
        qcPassRate: "98.4%",
        qcDelta: "+1.2%",
        chartData: DEFAULT_MULTI_CHART_DATA,
        inboundFeed: [
          {
            id: "INB-9021",
            name: "มะม่วงน้ำดอกไม้สีทอง",
            weight: "1,200 กก.",
            farm: "สวนป้าเพ็ญ จ.ราชบุรี",
            temp: "4°C",
            tempTag: "optimal",
            status: "ผ่านเกณฑ์ เกรด Premium",
            statusType: "pass",
            arrival: "10 นาทีที่แล้ว",
          },
          {
            id: "INB-9020",
            name: "ผักเคลไดโนเสาร์ GAP",
            weight: "350 กก.",
            farm: "วิสาหกิจชุมชนดอยสะเก็ด จ.เชียงใหม่",
            temp: "2-4°C",
            tempTag: "optimal",
            status: "ผ่านเกณฑ์ เกรด A",
            statusType: "pass",
            arrival: "35 นาทีที่แล้ว",
          },
          {
            id: "INB-9019",
            name: "เมลอนญี่ปุ่นปลอดสาร",
            weight: "600 กก.",
            farm: "สมาร์ทฟาร์ม สุพรรณบุรี",
            temp: "10°C",
            tempTag: "warning",
            status: "รอตรวจสุ่ม Brix & รอยช้ำ",
            statusType: "pending",
            arrival: "1 ชั่วโมงที่แล้ว",
          },
          {
            id: "INB-9018",
            name: "อะโวคาโดพันธุ์แฮสส์",
            weight: "800 กก.",
            farm: "ไร่ยอดดอย เขาค้อ จ.เพชรบูรณ์",
            temp: "4°C",
            tempTag: "optimal",
            status: "ผ่านเกณฑ์ GAP",
            statusType: "pass",
            arrival: "2 ชั่วโมงที่แล้ว",
          },
        ],
      },
      error: err?.message || null,
    };
  }
}
