"use client";

import { useState, useEffect } from "react";
import {
  Search,
  Bell,
  Download,
  CheckCircle2,
  Truck,
  Calendar,
  AlertTriangle,
  ArrowUpRight,
  TrendingUp,
} from "lucide-react";
import {
  type ColdChainShipment,
  type PayoutBatch,
  type FinancialSummary,
  generateAccountingCsv,
} from "@/lib/finance/types";
import {
  getFinancialSummary,
  getShipments,
  getPayoutBatches,
  approvePayoutBatchAction,
} from "@/app/actions/finance";

export default function ReportsPage() {
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [shipments, setShipments] = useState<ColdChainShipment[]>([]);
  const [batches, setBatches] = useState<PayoutBatch[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const [sumRes, shipRes, batchRes] = await Promise.all([
        getFinancialSummary(),
        getShipments(),
        getPayoutBatches(),
      ]);
      if (sumRes.data) setSummary(sumRes.data);
      if (shipRes.data) setShipments(shipRes.data);
      if (batchRes.data) setBatches(batchRes.data);
      setLoading(false);
    }
    loadData();
  }, []);

  const handleApproveBatch = async () => {
    const pendingBatch = batches.find((b) => b.status === "รออนุมัติ");
    if (!pendingBatch) {
      alert("ไม่มีรอบการจ่ายเงินที่รอการอนุมัติในขณะนี้");
      return;
    }

    setApproving(true);
    const res = await approvePayoutBatchAction(pendingBatch.id);
    if (res.success) {
      setBatches((prev) =>
        prev.map((b) => (b.id === pendingBatch.id ? { ...b, status: "โอนสำเร็จ" } : b))
      );
      setToastMessage(`อนุมัติและสั่งจ่าย ${pendingBatch.cycle_name} สำเร็จเรียบร้อย`);
      setTimeout(() => setToastMessage(null), 4000);
    }
    setApproving(false);
  };

  const handleExportCsv = () => {
    if (!summary) return;
    const csvContent = generateAccountingCsv(summary, batches);
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Pinto-AgriHub-Report-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredShipments = shipments.filter(
    (s) =>
      !searchQuery ||
      s.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.origin_farm.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.destination.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.waybill_number.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#00875a] text-white px-5 py-3 rounded-xl shadow-none border border-emerald-500/30 flex items-center gap-2 animate-in fade-in slide-in-from-top-4 duration-300">
          <CheckCircle2 className="w-5 h-5" />
          <span className="text-sm font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Header bar matching #5 Finance & Logistics.png */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            การเงิน & ขนส่ง
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            รายรับ รายจ่าย ค่าขนส่งรถเย็น และรอบจ่ายเงินเกษตรกร
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหา คำสั่งซื้อ, ฟาร์ม, สินค้า..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-none transition-all"
            />
          </div>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("open-notifications"))}
            className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] hover:bg-slate-50 dark:hover:bg-[#303030] rounded-xl flex items-center gap-2 shadow-none transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <span>แจ้งเตือน (3)</span>
          </button>
        </div>
      </div>

      {/* 4 Financial Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: รายได้รวมเดือนนี้ */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">รายได้รวมเดือนนี้</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            ฿{summary ? summary.gmv.toLocaleString() : "4,892,400"}
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shadow-none">
              +18.4% MoM
            </span>
          </div>
        </div>

        {/* Card 2: ค่าคอมมิชชันแพลตฟอร์ม */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">ค่าคอมมิชชันแพลตฟอร์ม</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            ฿{summary ? summary.platform_commission.toLocaleString() : "391,392"}
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-800 shadow-none">
              เฉลี่ย 8%
            </span>
          </div>
        </div>

        {/* Card 3: ค่าขนส่งรถเย็น (Cold Chain) */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">ค่าขนส่งรถเย็น (Cold Chain)</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            ฿{summary ? summary.cold_chain_cost.toLocaleString() : "286,750"}
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 shadow-none">
              +6.1% จากเดือนก่อน
            </span>
          </div>
        </div>

        {/* Card 4: ยอดรอจ่ายเกษตรกร */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">ยอดรอจ่ายเกษตรกร</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            ฿1,245,000
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-800 shadow-none">
              รอบจ่าย 30 ต.ค.
            </span>
          </div>
        </div>
      </div>

      {/* Middle Cold-Chain Shipment Telemetry Table */}
      <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl shadow-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#2A2A2A] text-xs font-semibold text-slate-400 dark:text-slate-400 bg-slate-50/50 dark:bg-[#202020]">
                <th className="py-4 px-6">รหัสพัสดุ</th>
                <th className="py-4 px-6">สวนต้นทาง</th>
                <th className="py-4 px-6">ปลายทาง</th>
                <th className="py-4 px-6">ประเภทรถ</th>
                <th className="py-4 px-6">อุณหภูมิ</th>
                <th className="py-4 px-6">สถานะขนส่ง</th>
                <th className="py-4 px-6">เลข Waybill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    กำลังโหลดข้อมูลเซ็นเซอร์...
                  </td>
                </tr>
              ) : filteredShipments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 dark:text-slate-500">
                    ไม่พบข้อมูลการขนส่งห่วงโซ่ความเย็นในระบบ Supabase
                  </td>
                </tr>
              ) : (
                filteredShipments.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/80 dark:hover:bg-[#303030]/60 transition-colors">
                  <td className="py-4 px-6 font-semibold text-slate-800 dark:text-white">
                    {s.id}
                  </td>
                  <td className="py-4 px-6 font-medium text-slate-800 dark:text-white">
                    {s.origin_farm}
                  </td>
                  <td className="py-4 px-6 text-slate-600 dark:text-slate-300">
                    {s.destination}
                  </td>
                  <td className="py-4 px-6">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        s.vehicle_type.includes("Cold-chain")
                          ? "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                          : "bg-slate-100 dark:bg-[#202020] text-slate-600 dark:text-slate-400 border border-transparent dark:border-white/[0.06]"
                      }`}
                    >
                      {s.vehicle_type}
                    </span>
                  </td>
                  <td className="py-4 px-6 font-medium text-slate-800 dark:text-white">
                    {s.current_temp !== null ? `${s.current_temp}°C` : "—"}
                  </td>
                  <td className="py-4 px-6">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        s.status === "กำลังขนส่ง"
                          ? "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-800"
                          : s.status === "ส่งถึงแล้ว"
                          ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                          : s.status === "อุณหภูมิเกินเกณฑ์"
                          ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 font-bold"
                          : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-4 px-6 font-mono text-xs text-slate-500 dark:text-slate-400">
                    {s.waybill_number}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: 2 Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Card: รายรับ — รายจ่าย (ต.ค. 2026) */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex flex-col justify-between space-y-6">
          <div>
            <div className="mb-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                รายรับ — รายจ่าย (ต.ค. 2026)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                สรุปกระแสเงินของแพลตฟอร์ม
              </p>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">ยอดขายผลผลิต (GMV)</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400">
                  ฿{summary ? summary.gmv.toLocaleString() : "4,892,400"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">จ่ายคืนเกษตรกร</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  -฿{summary ? summary.farmer_payouts.toLocaleString() : "4,150,000"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">ค่าขนส่งรถเย็น</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  -฿{summary ? summary.cold_chain_cost.toLocaleString() : "286,750"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">ค่าบรรจุภัณฑ์ & QC</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  -฿{summary ? summary.packaging_qc_cost.toLocaleString() : "64,200"}
                </span>
              </div>
            </div>

            <div className="mt-5 p-4 bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800 rounded-xl flex items-center justify-between shadow-none">
              <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                กำไรสุทธิแพลตฟอร์ม
              </span>
              <span className="text-lg font-extrabold text-[#00875a] dark:text-emerald-400">
                ฿{summary ? summary.net_profit.toLocaleString() : "391,450"}
              </span>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="w-full py-2.5 px-4 bg-white dark:bg-[#202020] hover:bg-slate-50 dark:hover:bg-[#303030] border border-slate-200 dark:border-[#2A2A2A] text-slate-700 dark:text-slate-200 font-semibold text-xs rounded-xl flex items-center justify-center gap-2 shadow-none transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              <span>ส่งออกรายงานบัญชี (CSV)</span>
            </button>
          </div>
        </div>

        {/* Right Card: รอบการตัดจ่ายเงินเกษตรกร (Payout Schedule) */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex flex-col justify-between space-y-6">
          <div>
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  รอบการตัดจ่ายเงินเกษตรกร (Payout Schedule)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  โอนผ่านบัญชีธนาคารที่ลงทะเบียนของสวน
                </p>
              </div>

              <button
                type="button"
                disabled={approving || !batches.some((b) => b.status === "รออนุมัติ")}
                onClick={handleApproveBatch}
                className="px-4 py-2 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-none transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
              >
                {approving ? "กำลังดำเนินการ..." : "อนุมัติรอบถัดไป"}
              </button>
            </div>

            <div className="space-y-2.5">
              {batches.length === 0 ? (
                <div className="p-8 text-center text-slate-400 dark:text-slate-500">
                  ยังไม่มีรอบการจ่ายเงินค้างในระบบ Supabase
                </div>
              ) : (
                batches.map((batch) => (
                <div
                  key={batch.id}
                  className="p-3.5 bg-slate-50 dark:bg-[#202020] border border-slate-100 dark:border-[#2A2A2A] rounded-xl flex items-center justify-between text-xs shadow-none"
                >
                  <div>
                    <div className="font-bold text-slate-800 dark:text-white">
                      {batch.cycle_name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {batch.farm_count} สวน
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="font-extrabold text-slate-800 dark:text-white text-sm">
                      ฿{batch.total_amount.toLocaleString()}
                    </span>

                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        batch.status === "รออนุมัติ"
                          ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                          : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                      }`}
                    >
                      {batch.status}
                    </span>
                  </div>
                </div>
              )))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

