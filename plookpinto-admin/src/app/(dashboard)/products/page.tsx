"use client";

import { useState, useEffect, useMemo } from "react";
import { getProduceCatalog } from "@/app/actions/products";
import { 
  filterProduceItems, 
  type ProduceItem, 
  type ProduceMetrics 
} from "@/lib/products/types";
import { 
  formatBaht, 
  formatNumber 
} from "@/lib/utils";
import {
  Search,
  Filter,
  Package,
  Leaf,
  ThermometerSnowflake,
  AlertTriangle,
  ChevronDown,
  Loader2,
  CheckCircle2,
  Clock
} from "lucide-react";

export default function ProductsPage() {
  const [items, setItems] = useState<ProduceItem[]>([]);
  const [metrics, setMetrics] = useState<ProduceMetrics>({
    totalCount: 1248,
    organicGapCount: 894,
    organicPercent: 71.6,
    coldChainStockTons: 428.5,
    lowStockCount: 14,
  });
  const [loading, setLoading] = useState(true);

  // Filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedStandard, setSelectedStandard] = useState("all");
  const [selectedStorage, setSelectedStorage] = useState("all");
  const [selectedStatusTab, setSelectedStatusTab] = useState("all");

  useEffect(() => {
    async function load() {
      setLoading(true);
      const res = await getProduceCatalog();
      setItems(res.data);
      if (res.metrics) setMetrics(res.metrics);
      setLoading(false);
    }
    load();
  }, []);

  const filteredItems = useMemo(() => {
    return filterProduceItems(items, {
      query: searchQuery,
      standard: selectedStandard,
      status: selectedStatusTab === "all" ? undefined : selectedStatusTab,
      storage: selectedStorage,
    });
  }, [items, searchQuery, selectedStandard, selectedStatusTab, selectedStorage]);

  const getStandardBadge = (cert: string) => {
    switch (cert) {
      case "GAP":
        return "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 font-bold";
      case "Organic":
        return "bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 border-teal-300 dark:border-teal-800 font-bold";
      case "Q-Mark":
        return "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 border-sky-300 dark:border-sky-800 font-bold";
      default:
        return "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700";
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "พร้อมจำหน่าย":
        return "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800";
      case "รอตรวจสอบคุณภาพ":
        return "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800";
      case "สต็อกใกล้หมด":
        return "text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800";
      default:
        return "text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700";
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* 1. Four Metric Cards (#2 refweb) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Card 1 */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">ผลผลิตทั้งหมดในระบบ</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {formatNumber(metrics.totalCount)}
          </div>
          <div className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 w-fit px-2 py-0.5 rounded-md shadow-none">
            +42 สัปดาห์นี้
          </div>
        </div>

        {/* Card 2 */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">ผลผลิตออร์แกนิก & GAP</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {formatNumber(metrics.organicGapCount)}
          </div>
          <div className="mt-2 text-[11px] font-semibold text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 w-fit px-2 py-0.5 rounded-md shadow-none">
            {metrics.organicPercent}% ของระบบ
          </div>
        </div>

        {/* Card 3 */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">สต็อกห้องเย็น (Cold Chain)</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {metrics.coldChainStockTons} ตัน
          </div>
          <div className="mt-2 text-[11px] font-semibold text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 w-fit px-2 py-0.5 rounded-md shadow-none">
            คุม 2-6 °C
          </div>
        </div>

        {/* Card 4 */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">สินค้าใกล้หมด / ต้องเติม</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {metrics.lowStockCount}
          </div>
          <div className="mt-2 text-[11px] font-semibold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 w-fit px-2 py-0.5 rounded-md shadow-none">
            ต่ำกว่าเกณฑ์ KRI
          </div>
        </div>
      </div>

      {/* 2. Filter Toolbar (#2 refweb) */}
      <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {/* Search Box */}
          <div className="relative md:col-span-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อผลผลิต, พันธุ์พืช, รหัส SKU, หรือชื่อสวน..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
            />
          </div>

          {/* Category Dropdown */}
          <div className="relative">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full appearance-none pl-3.5 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition cursor-pointer shadow-none"
            >
              <option value="all">ทุกหมวดหมู่ผลผลิต ▾</option>
              <option value="ผลไม้">ผลไม้</option>
              <option value="ผักใบ">ผักใบ</option>
              <option value="ธัญพืช">ธัญพืช</option>
            </select>
            <ChevronDown className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>

          {/* Standard Dropdown */}
          <div className="relative">
            <select
              value={selectedStandard}
              onChange={(e) => setSelectedStandard(e.target.value)}
              className="w-full appearance-none pl-3.5 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition cursor-pointer shadow-none"
            >
              <option value="all">ทุกมาตรฐานรับรอง ▾</option>
              <option value="GAP">GAP</option>
              <option value="Organic">Organic</option>
              <option value="Q-Mark">Q-Mark</option>
            </select>
            <ChevronDown className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>

          {/* Storage Dropdown */}
          <div className="relative">
            <select
              value={selectedStorage}
              onChange={(e) => setSelectedStorage(e.target.value)}
              className="w-full appearance-none pl-3.5 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition cursor-pointer shadow-none"
            >
              <option value="all">การจัดเก็บทั้งหมด ▾</option>
              <option value="ห้องเย็น 2-4°C">ห้องเย็น 2-4°C</option>
              <option value="ห้องเย็น 6°C">ห้องเย็น 6°C</option>
              <option value="ห้องเย็น 10°C">ห้องเย็น 10°C</option>
              <option value="คลังแห้ง">คลังแห้ง</option>
              <option value="อุณหภูมิห้อง">อุณหภูมิห้อง</option>
            </select>
            <ChevronDown className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>
        </div>

        {/* Status Tabs */}
        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#2A2A2A]">
          <span className="text-xs text-slate-400 dark:text-slate-400 font-medium mr-2">สถานะจำหน่าย:</span>
          {[
            { id: "all", label: `ทั้งหมด (${items.length})` },
            { id: "พร้อมจำหน่าย", label: "พร้อมจำหน่าย" },
            { id: "สต็อกใกล้หมด", label: "สต็อกใกล้หมด" },
            { id: "รอตรวจสอบคุณภาพ", label: "รอตรวจสอบคุณภาพ" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSelectedStatusTab(tab.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer shadow-none ${
                selectedStatusTab === tab.id
                  ? "bg-[#00875a] text-white shadow-none font-bold"
                  : "bg-slate-100 dark:bg-[#202020] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-[#303030] border border-transparent dark:border-white/[0.06]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. Produce Table (#2 refweb) */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#00875a] dark:text-emerald-400" />
            <span>กำลังโหลดรายการสินค้าเกษตร...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center text-slate-400 dark:text-slate-500">
            {items.length === 0
              ? "ไม่พบข้อมูลผลผลิตเกษตรในระบบ Supabase"
              : "ไม่พบผลผลิตเกษตรที่ตรงกับเงื่อนไขการค้นหา"}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-[#202020] border-b border-slate-100 dark:border-[#2A2A2A] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-6">ผลผลิต / SKU</th>
                  <th className="py-3.5 px-6">สวน / ฟาร์ม</th>
                  <th className="py-3.5 px-6">มาตรฐาน</th>
                  <th className="py-3.5 px-6">ราคา/กก.</th>
                  <th className="py-3.5 px-6">สต็อก</th>
                  <th className="py-3.5 px-6">การจัดเก็บ</th>
                  <th className="py-3.5 px-6">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300 font-medium">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-[#303030]/60 transition">
                    {/* Name / SKU */}
                    <td className="py-4 px-6">
                      <div className="font-bold text-slate-900 dark:text-white">{item.name}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono mt-0.5">{item.sku}</div>
                    </td>

                    {/* Farm */}
                    <td className="py-4 px-6 text-slate-700 dark:text-slate-300 font-semibold">{item.farm_name}</td>

                    {/* Certification Badge */}
                    <td className="py-4 px-6">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] border ${getStandardBadge(item.certification)}`}>
                        {item.certification}
                      </span>
                    </td>

                    {/* Price */}
                    <td className="py-4 px-6 font-bold text-slate-900 dark:text-white">
                      {formatBaht(item.price_per_kg)}
                    </td>

                    {/* Stock */}
                    <td className="py-4 px-6 font-semibold text-slate-800 dark:text-slate-200">
                      {formatNumber(item.stock_quantity)} {item.stock_unit}
                    </td>

                    {/* Storage */}
                    <td className="py-4 px-6 text-slate-600 dark:text-slate-400 font-medium">
                      {item.storage_condition}
                    </td>

                    {/* Status Badge */}
                    <td className="py-4 px-6">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${getStatusBadge(item.status)}`}>
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

