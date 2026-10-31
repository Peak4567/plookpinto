"use client";

import { useState, useEffect } from "react";
import {
  Search,
  Bell,
  AlertCircle,
  Clock,
  CheckCircle2,
  Smile,
  X,
  ShieldAlert,
  ArrowRight,
  Receipt,
  RotateCcw,
  Store,
  ExternalLink,
} from "lucide-react";
import {
  type IssueTicket,
  type IssueKpi,
  type IssueStatus,
  type IssueUrgency,
  filterIssues,
  getUrgencyBadgeClasses,
  getStatusBadgeClasses,
} from "@/lib/issues/types";
import {
  getIssues,
  getIssueKpis,
  resolveIssueAction,
} from "@/app/actions/issues";

export default function IssuesPage() {
  const [issues, setIssues] = useState<IssueTicket[]>([]);
  const [kpis, setKpis] = useState<IssueKpi | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [urgencyFilter, setUrgencyFilter] = useState<IssueUrgency | "all">("all");
  const [statusFilter, setStatusFilter] = useState<IssueStatus | "all">("all");
  const [selectedIssue, setSelectedIssue] = useState<IssueTicket | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    async function loadData() {
      const [issuesRes, kpiRes] = await Promise.all([
        getIssues(),
        getIssueKpis(),
      ]);
      if (issuesRes.data) setIssues(issuesRes.data);
      if (kpiRes.data) setKpis(kpiRes.data);
    }
    loadData();
  }, []);

  const filteredIssues = filterIssues(
    issues,
    searchQuery,
    urgencyFilter,
    statusFilter
  );

  const handleResolve = async (newStatus: IssueStatus) => {
    if (!selectedIssue) return;
    setActionLoading(true);

    const note =
      resolutionNote.trim() ||
      (newStatus === "ปิดแล้ว"
        ? "ดำเนินการอนุมัติการเคลมและประสานงานเรียบร้อยแล้ว"
        : "กำลังส่งเรื่องประสานงานตรวจสอบกับทางสวน");

    const res = await resolveIssueAction(selectedIssue.id, newStatus, note);
    if (res.success) {
      setIssues((prev) =>
        prev.map((item) =>
          item.id === selectedIssue.id
            ? { ...item, status: newStatus, resolution_note: note }
            : item
        )
      );
      setSelectedIssue(null);
      setResolutionNote("");
    }
    setActionLoading(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header bar matching #8 Issues.png */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            แจ้งปัญหาเคลมผลผลิต
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            ติดตามข้อร้องเรียนและข้อพิพาท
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

      {/* Top Banner Card */}
      <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            แจ้งปัญหาและข้อร้องเรียน
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ติดตามปัญหาคุณภาพสินค้า การจัดส่ง และข้อพิพาทระหว่างผู้ซื้อกับสวนเกษตรกร
          </p>
        </div>
        <div className="shrink-0">
          <span className="px-3 py-1 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-xs font-bold rounded-full shadow-none">
            {kpis?.open_count ?? 0} เรื่องเปิดอยู่
          </span>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: เรื่องเปิดอยู่ */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">เรื่องเปิดอยู่</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            {kpis?.open_count ?? 0}
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 shadow-none">
              ต้องตอบภายใน 24 ชม.
            </span>
          </div>
        </div>

        {/* Card 2: กำลังดำเนินการ */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">กำลังดำเนินการ</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            {kpis?.in_progress_count ?? 0}
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 shadow-none">
              รอสวนตอบกลับ
            </span>
          </div>
        </div>

        {/* Card 3: ปิดเรื่องเดือนนี้ */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">ปิดเรื่องเดือนนี้</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            {kpis?.closed_this_month ?? 0}
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shadow-none">
              เฉลี่ย {kpis?.avg_resolution_hours ?? 0} ชม.
            </span>
          </div>
        </div>

        {/* Card 4: ความพึงพอใจหลังปิดเรื่อง */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-5 shadow-none space-y-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            ความพึงพอใจหลังปิดเรื่อง
          </span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            {kpis?.satisfaction_score ?? 5.0} / 5
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 shadow-none">
              {kpis?.satisfaction_delta ?? "+0.0"}
            </span>
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl shadow-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#2A2A2A] text-xs font-semibold text-slate-400 dark:text-slate-400 bg-slate-50/50 dark:bg-[#202020]">
                <th className="py-4 px-6">เลขเรื่อง</th>
                <th className="py-4 px-6">หัวข้อ</th>
                <th className="py-4 px-6">ผู้แจ้ง</th>
                <th className="py-4 px-6">สวนที่เกี่ยวข้อง</th>
                <th className="py-4 px-6">ความเร่งด่วน</th>
                <th className="py-4 px-6">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300">
              {filteredIssues.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 dark:text-slate-500">
                    <AlertCircle className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                    <p className="text-sm font-medium">ไม่พบรายการแจ้งปัญหา</p>
                    <p className="text-xs text-slate-400 dark:text-slate-600 mt-0.5">
                      ไม่มีข้อร้องเรียนหรือเคสเปิดอยู่ในระบบขณะนี้
                    </p>
                  </td>
                </tr>
              ) : (
                filteredIssues.map((issue) => {
                  const urgencyBadge = getUrgencyBadgeClasses(issue.urgency);
                  const statusBadge = getStatusBadgeClasses(issue.status);

                  return (
                    <tr
                      key={issue.id}
                      onClick={() => setSelectedIssue(issue)}
                      className="hover:bg-slate-50/80 dark:hover:bg-[#303030]/60 transition-colors cursor-pointer group"
                    >
                      <td className="py-4 px-6 font-semibold text-slate-800 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                        {issue.id}
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-800 dark:text-white">
                        {issue.title}
                      </td>
                      <td className="py-4 px-6 text-slate-600 dark:text-slate-300">
                        {issue.customer_name}
                      </td>
                      <td className="py-4 px-6 text-slate-600 dark:text-slate-300">
                        {issue.farm_name}
                      </td>
                      <td className="py-4 px-6">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-xs font-semibold border ${urgencyBadge.bg}`}
                        >
                          {issue.urgency}
                        </span>
                      </td>
                      <td className="py-4 px-6">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-xs font-semibold border ${statusBadge.bg}`}
                        >
                          {issue.status}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail / Resolution Modal */}
      {selectedIssue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#191919] rounded-2xl max-w-2xl w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-start justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {selectedIssue.id}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      getUrgencyBadgeClasses(selectedIssue.urgency).bg
                    }`}
                  >
                    เร่งด่วน: {selectedIssue.urgency}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      getStatusBadgeClasses(selectedIssue.status).bg
                    }`}
                  >
                    สถานะ: {selectedIssue.status}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {selectedIssue.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIssue(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Info Grid */}
            <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 dark:bg-[#202020] p-4 rounded-xl border border-slate-200/80 dark:border-[#2A2A2A] shadow-none">
              <div>
                <span className="text-slate-400 dark:text-slate-400 block mb-0.5">ผู้แจ้ง (ลูกค้า):</span>
                <span className="font-semibold text-slate-800 dark:text-white">
                  {selectedIssue.customer_name}
                </span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-slate-400 block mb-0.5">สวนที่เกี่ยวข้อง:</span>
                <span className="font-semibold text-slate-800 dark:text-white">
                  {selectedIssue.farm_name}
                </span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-slate-400 block mb-0.5">หมายเลขคำสั่งซื้อ:</span>
                <span className="font-semibold text-slate-800 dark:text-white">
                  {selectedIssue.order_id}
                </span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-slate-400 block mb-0.5">ยอดเงินที่ขอเคลม:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  {selectedIssue.refund_amount
                    ? `฿${selectedIssue.refund_amount.toLocaleString()}`
                    : "ไม่มีระบุ"}
                </span>
              </div>
            </div>

            {/* Description */}
            <div>
              <h4 className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                รายละเอียดปัญหาที่พบ:
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#202020] p-3.5 rounded-xl border border-slate-200/60 dark:border-[#2A2A2A] leading-relaxed shadow-none">
                {selectedIssue.description}
              </p>
            </div>

            {/* Resolution Note if any */}
            {selectedIssue.resolution_note && (
              <div>
                <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                  บันทึกการจัดการ / ข้อสรุป:
                </h4>
                <p className="text-sm text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 rounded-xl border border-emerald-200/60 dark:border-emerald-800 shadow-none">
                  {selectedIssue.resolution_note}
                </p>
              </div>
            )}

            {/* Action Form */}
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#2A2A2A]">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                บันทึกการดำเนินการหรือข้อความถึงผู้เกี่ยวข้อง:
              </label>
              <textarea
                rows={3}
                placeholder="ระบุข้อความเพื่อบันทึกลงในประวัติการแก้ไข หรือเหตุผลการอนุมัติ..."
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                className="w-full text-sm p-3 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 placeholder-slate-400 dark:placeholder-slate-500 text-slate-900 dark:text-white shadow-none"
              />

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleResolve("กำลังดำเนินการ")}
                  className="px-4 py-2 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 shadow-none cursor-pointer"
                >
                  ส่งเรื่องให้สวนตรวจสอบ
                </button>

                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleResolve("ปิดแล้ว")}
                  className="px-4 py-2 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-none transition-colors disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  อนุมัติคืนเงิน Escrow / ปิดเรื่อง
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

