"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { getDashboardOverviewStats } from "@/app/actions/dashboard";
import { 
  type DashboardOverviewStats,
  type ChartTimeframe,
  DEFAULT_MULTI_CHART_DATA,
  EMPTY_SPARSE_CHART_DATA,
  CHART_TITLES,
} from "@/lib/dashboard/types";
import { 
  Home,
  TrendingUp, 
  PackageCheck, 
  Users, 
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Calendar,
  Download,
  Thermometer,
  Truck,
  CheckSquare,
  Receipt,
  ShoppingBag,
  ChevronDown,
  Sparkles,
  CheckCircle2,
  Boxes
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  CartesianGrid,
} from "recharts";

const chartData = DEFAULT_MULTI_CHART_DATA;
const chartTitles = CHART_TITLES;

interface InboundItem {
  id: string;
  name: string;
  weight: string;
  farm: string;
  temp: string;
  tempTag: "optimal" | "cooling" | "warning";
  status: string;
  statusType: "pass" | "pending";
  arrival: string;
}

const inboundFeed: InboundItem[] = [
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
];

export default function DashboardPage() {
  const [mounted, setMounted] = useState(false);
  const [liveStats, setLiveStats] = useState<DashboardOverviewStats | null>(null);
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("weekly");

  useEffect(() => {
    setMounted(true);
    getDashboardOverviewStats().then((res) => {
      if (res.data) setLiveStats(res.data);
    });
  }, []);

  const activeChartData = 
    (liveStats?.chartData && !Array.isArray(liveStats.chartData) && liveStats.chartData[timeframe]) ||
    (Array.isArray(liveStats?.chartData) && liveStats.chartData) ||
    EMPTY_SPARSE_CHART_DATA[timeframe];

  return (
    <div className="space-y-4 sm:space-y-5 max-w-7xl mx-auto pb-8">
      {/* 1. Header: Breadcrumb & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#858585] font-medium mb-1">
            <Home className="w-3.5 h-3.5 text-[#858585] hover:text-[#F5F5F5] transition cursor-default" />
            <span className="text-[#858585]">&gt;</span>
            <span className="text-[#F5F5F5] font-semibold">Dashboard</span>
          </nav>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F5F5F5]">
            Overview / ภาพรวมศูนย์กระจายผลผลิต
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#191919] text-[#45B887] border border-[#2A2A2A]">
            <span className="w-2 h-2 rounded-full bg-[#45B887] animate-pulse" />
            Central Hub Active
          </span>
        </div>
      </div>

      {/* 2. Quick Operational Actions (Elevated to Top Position - Compact Action Cards) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Action 1: Farm Audits */}
        <Link
          href="/stores/audits"
          className="group p-3.5 rounded-xl bg-[#191919] hover:bg-[#202020] border border-[#2A2A2A] hover:border-[#45B887]/50 transition flex items-center justify-between shadow-none select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2 rounded-lg bg-[#45B887]/15 text-[#45B887] border border-[#45B887]/30 shrink-0">
              <CheckSquare className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F5F5F5] group-hover:text-[#45B887] transition truncate">
                ตรวจสอบฟาร์ม (Farm Audits)
              </div>
              <p className="text-[11px] text-[#858585] truncate">
                ประเมินมาตรฐาน GAP เพื่อเปิดร้าน
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 text-[#858585] group-hover:text-[#45B887] shrink-0 ml-2">
            <span className="text-[10px] font-semibold hidden lg:inline">ตรวจ</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
          </div>
        </Link>

        {/* Action 2: Slip Verification */}
        <Link
          href="/slips"
          className="group p-3.5 rounded-xl bg-[#191919] hover:bg-[#202020] border border-[#2A2A2A] hover:border-[#5B8DEF]/50 transition flex items-center justify-between shadow-none select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2 rounded-lg bg-[#5B8DEF]/15 text-[#5B8DEF] border border-[#5B8DEF]/30 shrink-0">
              <Receipt className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F5F5F5] group-hover:text-[#5B8DEF] transition truncate">
                ตรวจสลิปโอนเงิน (Slips)
              </div>
              <p className="text-[11px] text-[#858585] truncate">
                ยืนยันยอดชำระเงินคำสั่งซื้อ
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 text-[#858585] group-hover:text-[#5B8DEF] shrink-0 ml-2">
            <span className="text-[10px] font-semibold hidden lg:inline">ตรวจ</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
          </div>
        </Link>

        {/* Action 3: Orders Management */}
        <Link
          href="/orders"
          className="group p-3.5 rounded-xl bg-[#191919] hover:bg-[#202020] border border-[#2A2A2A] hover:border-[#70C8B0]/50 transition flex items-center justify-between shadow-none select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2 rounded-lg bg-[#70C8B0]/15 text-[#70C8B0] border border-[#70C8B0]/30 shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F5F5F5] group-hover:text-[#70C8B0] transition truncate">
                จัดการคำสั่งซื้อ (Orders)
              </div>
              <p className="text-[11px] text-[#858585] truncate">
                ติดตามรอบเตรียมและส่งมอบผลผลิต
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 text-[#858585] group-hover:text-[#70C8B0] shrink-0 ml-2">
            <span className="text-[10px] font-semibold hidden lg:inline">ดูรายการ</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
          </div>
        </Link>
      </div>

      {/* 3. 4 Flat KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* KPI 1: GMV Revenue */}
        <div className="bg-[#191919] p-4 sm:p-5 rounded-xl border border-[#2A2A2A] shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[#858585] mb-1">
              <span>GMV Revenue (ยอดขายเดือนนี้)</span>
              <TrendingUp className="w-4 h-4 text-[#45B887]" />
            </div>
            <div className="text-2xl lg:text-3xl font-bold text-[#F5F5F5] tracking-tight">
              {liveStats?.gmvRevenue || "฿482,900"}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#45B887] bg-[#45B887]/15 border border-[#45B887]/30 px-2 py-0.5 rounded-md">
              <TrendingUp className="w-3 h-3" />
              +12%
            </span>
            <span className="text-[11px] text-[#858585]">
              เทียบเดือนก่อน
            </span>
          </div>
        </div>

        {/* KPI 2: KRI Inbound Tonnage */}
        <div className="bg-[#191919] p-4 sm:p-5 rounded-xl border border-[#2A2A2A] shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[#858585] mb-1">
              <span>KRI Inbound Tonnage (รับเข้า)</span>
              <PackageCheck className="w-4 h-4 text-[#5B8DEF]" />
            </div>
            <div className="text-2xl lg:text-3xl font-bold text-[#F5F5F5] tracking-tight">
              {liveStats?.inboundTonnage || "14.8 ตัน"}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#5B8DEF] bg-[#5B8DEF]/15 border border-[#5B8DEF]/30 px-2 py-0.5 rounded-md">
              <TrendingUp className="w-3 h-3" />
              +8%
            </span>
            <span className="text-[11px] text-[#858585]">
              เกรดส่งออก & A 92%
            </span>
          </div>
        </div>

        {/* KPI 3: Active Farm Network */}
        <div className="bg-[#191919] p-4 sm:p-5 rounded-xl border border-[#2A2A2A] shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[#858585] mb-1">
              <span>Active Farm Network (สวนเครือข่าย)</span>
              <Users className="w-4 h-4 text-[#70C8B0]" />
            </div>
            <div className="text-2xl lg:text-3xl font-bold text-[#F5F5F5] tracking-tight">
              {liveStats?.activeFarms || "48 สวน"}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#70C8B0] bg-[#70C8B0]/15 border border-[#70C8B0]/30 px-2 py-0.5 rounded-md">
              <Users className="w-3 h-3" />
              +3
            </span>
            <span className="text-[11px] text-[#858585]">
              284 ชุมชน
            </span>
          </div>
        </div>

        {/* KPI 4: Inbound QC Pass Rate */}
        <div className="bg-[#191919] p-4 sm:p-5 rounded-xl border border-[#2A2A2A] shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[#858585] mb-1">
              <span>Inbound QC Pass Rate (ผ่านเกณฑ์)</span>
              <ShieldCheck className="w-4 h-4 text-[#45B887]" />
            </div>
            <div className="text-2xl lg:text-3xl font-bold text-[#F5F5F5] tracking-tight">
              {liveStats?.qcPassRate || "98.4%"}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#45B887] bg-[#45B887]/15 border border-[#45B887]/30 px-2 py-0.5 rounded-md">
              <ShieldCheck className="w-3 h-3" />
              +1.2%
            </span>
            <span className="text-[11px] text-[#858585]">
              GAP & สุ่ม Brix
            </span>
          </div>
        </div>
      </div>

      {/* 4. Main Chart & Inbound Produce Feed Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Recharts Weekly Bar Chart (2 cols) */}
        <div className="lg:col-span-2 bg-[#191919] p-5 sm:p-6 rounded-2xl border border-[#2A2A2A] shadow-none flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#F5F5F5]">
                {chartTitles[timeframe]}
              </h3>
              <p className="text-xs text-[#858585] mt-0.5">
                เปรียบเทียบผลผลิตสดออร์แกนิกและผลผลิตตามฤดูกาล
              </p>
            </div>

            {/* KRI Timeframe Selector Segmented Pill Group (ADR 0014) */}
            <div
              role="tablist"
              aria-label="เลือกช่วงเวลาสถิติผลผลิตรับเข้าคลัง KRI"
              className="inline-flex items-center p-1 rounded-lg bg-[#202020] border border-[#2A2A2A] shadow-none w-fit"
            >
              {(
                [
                  { key: "weekly", label: "รายสัปดาห์" },
                  { key: "monthly", label: "รายเดือน" },
                  { key: "yearly", label: "รายปี" },
                ] as const
              ).map((tab) => {
                const isActive = timeframe === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setTimeframe(tab.key)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition select-none shadow-none ${
                      isActive
                        ? "bg-[#45B887]/15 text-[#45B887] border border-[#45B887]/30"
                        : "text-[#858585] hover:text-[#F5F5F5] hover:bg-[#252525] border border-transparent"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-72 w-full">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#2A2A2A" strokeDasharray="3 3" vertical={false} />
                  <XAxis 
                    dataKey="period" 
                    tick={{ fontSize: 11, fill: "#858585" }} 
                    axisLine={{ stroke: "#2A2A2A" }} 
                    tickLine={false} 
                  />
                  <YAxis 
                    domain={[0, (dataMax: number) => (dataMax > 0 ? Number((dataMax * 1.2).toFixed(3)) : 1)]}
                    allowDecimals={true}
                    tick={{ fontSize: 11, fill: "#858585" }} 
                    axisLine={{ stroke: "#2A2A2A" }} 
                    tickLine={false} 
                  />
                  <Tooltip 
                    formatter={(value: any, name: any) => {
                      const num = Number(value) || 0;
                      const formatted = num === 0 ? "0 ตัน" : num < 1 ? `${num.toFixed(3)} ตัน` : `${num.toFixed(1)} ตัน`;
                      const label = name === "organic" ? "ออร์แกนิก & GAP" : "ผลผลิตตามฤดูกาล";
                      return [formatted, label];
                    }}
                    contentStyle={{ 
                      backgroundColor: "#202020", 
                      borderRadius: "12px", 
                      border: "1px solid #2A2A2A", 
                      color: "#F5F5F5",
                      fontSize: "12px",
                      boxShadow: "none"
                    }} 
                    itemStyle={{ color: "#F5F5F5" }}
                    labelStyle={{ color: "#F5F5F5", fontWeight: 600, marginBottom: "4px" }}
                  />
                  <Legend 
                    wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }}
                    formatter={(val) => val === "organic" ? "ออร์แกนิก & GAP" : "ผลผลิตตามฤดูกาล"}
                  />
                  {/* Organic: #45B887 (Green), Seasonal: #70C8B0 (Mint) */}
                  <Bar dataKey="organic" name="organic" fill="#45B887" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="seasonal" name="seasonal" fill="#70C8B0" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full flex items-center justify-center text-xs text-[#858585]">
                กำลังโหลดแผนภูมิสถิติผลผลิต...
              </div>
            )}
          </div>
        </div>

        {/* Right: Inbound Produce Receiving Feed (1 col) */}
        <div className="bg-[#191919] p-5 sm:p-6 rounded-2xl border border-[#2A2A2A] shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-base font-bold text-[#F5F5F5]">
                  การรับเข้าผลผลิตล่าสุด (Live Feed)
                </h3>
                <p className="text-xs text-[#858585] mt-0.5">
                  รายการสด แหล่งปลูก อุณหภูมิ และสถานะ QC
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {(liveStats?.inboundFeed || inboundFeed).map((item) => (
                <div 
                  key={item.id} 
                  className="p-3 rounded-xl bg-[#202020] border border-[#2A2A2A] hover:border-[#303030] transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-[#F5F5F5]">
                      {item.name} ({item.weight})
                    </div>
                    <span className="text-[10px] text-[#858585] whitespace-nowrap">
                      {item.arrival}
                    </span>
                  </div>

                  <div className="text-[11px] text-[#858585] mt-1 flex items-center gap-1.5 flex-wrap">
                    <span>{item.farm}</span>
                    <span>·</span>
                    <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                      item.tempTag === "warning"
                        ? "text-[#fb7185] bg-[#fb7185]/15 border border-[#fb7185]/30"
                        : "text-[#5B8DEF] bg-[#5B8DEF]/15 border border-[#5B8DEF]/30"
                    }`}>
                      <Thermometer className="w-2.5 h-2.5" />
                      {item.temp}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md ${
                      item.statusType === "pass"
                        ? "text-[#45B887] bg-[#45B887]/15 border border-[#45B887]/30"
                        : "text-[#A7A7A7] bg-[#A7A7A7]/15 border border-[#A7A7A7]/30"
                    }`}>
                      {item.statusType === "pass" ? (
                        <ShieldCheck className="w-3 h-3" />
                      ) : (
                        <AlertTriangle className="w-3 h-3" />
                      )}
                      {item.status}
                    </span>
                    <span className="text-[10px] font-mono text-[#858585]">
                      {item.id}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-[#2A2A2A]">
            <Link
              href="/products"
              className="w-full py-2 px-3 rounded-xl border border-[#2A2A2A] text-xs font-semibold text-[#B8B8B8] hover:text-[#45B887] hover:border-[#45B887]/40 hover:bg-[#45B887]/10 transition flex items-center justify-center gap-2 group shadow-none"
            >
              <span>ไปยังหน้าคลังผลผลิตทั้งหมด</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
