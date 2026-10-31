"use client";

import { useState, useEffect } from "react";
import { getStoreAuditRequests, reviewStoreAudit } from "@/app/actions/audits";
import { type StoreAuditRequest } from "@/lib/audits/types";
import { 
  ShieldCheck, 
  FileText, 
  ZoomIn, 
  ZoomOut, 
  RotateCw, 
  Check, 
  X, 
  AlertTriangle, 
  Loader2 
} from "lucide-react";

export default function StoreAuditsPage() {
  const [audits, setAudits] = useState<StoreAuditRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [inspectingAudit, setInspectingAudit] = useState<StoreAuditRequest | null>(null);
  const [activeDocTab, setActiveDocTab] = useState<"id_card" | "cert">("cert");
  const [zoomLevel, setZoomLevel] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Rejection modal
  const [rejectingAudit, setRejectingAudit] = useState<StoreAuditRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const loadAudits = async () => {
    setLoading(true);
    const res = await getStoreAuditRequests();
    setAudits(res.data);
    setLoading(false);
  };

  useEffect(() => {
    loadAudits();
  }, []);

  const handleOpenInspector = (audit: StoreAuditRequest) => {
    setInspectingAudit(audit);
    setActiveDocTab("cert");
    setZoomLevel(1);
    setRotation(0);
  };

  const handleApprove = async (audit: StoreAuditRequest) => {
    setActionLoading(true);
    const res = await reviewStoreAudit(audit.shop_id, "approve");
    if (res.success) {
      setToastMsg(`อนุมัติรับรอง ${audit.farm_name} เรียบร้อยแล้ว`);
      setTimeout(() => setToastMsg(null), 3000);
      setInspectingAudit(null);
      loadAudits();
    }
    setActionLoading(false);
  };

  const handleConfirmReject = async () => {
    if (!rejectingAudit) return;
    if (!rejectReason.trim()) {
      alert("กรุณาระบุเหตุผลในการปฏิเสธคำขอ");
      return;
    }

    setActionLoading(true);
    const res = await reviewStoreAudit(rejectingAudit.shop_id, "reject", rejectReason);
    if (res.success) {
      setToastMsg(`ปฏิเสธคำขอของ ${rejectingAudit.farm_name} และส่งแจ้งเตือนแล้ว`);
      setTimeout(() => setToastMsg(null), 3000);
      setRejectingAudit(null);
      setInspectingAudit(null);
      setRejectReason("");
      loadAudits();
    }
    setActionLoading(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast Alert */}
      {toastMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-emerald-800 dark:text-emerald-300 text-sm shadow-none animate-in fade-in">
          <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">{toastMsg}</span>
        </div>
      )}

      {/* 1. Header Card (#4 refweb) */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            ตรวจสอบรับรองสวนและมาตรฐาน
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ตรวจสอบเอกสารรับรอง Organic Thailand, GAP และสุขอนามัยแปลงก่อนอนุมัติให้วางจำหน่าย
          </p>
        </div>

        <div className="px-3.5 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 text-xs font-bold shadow-none">
          {audits.filter((a) => a.status === "pending").length} รายการรอดำเนินการ
        </div>
      </div>

      {/* 2. Audits Table (#4 refweb) */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-400 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#00875a]" />
            <span>กำลังโหลดรายการคำขอรับรองสวน...</span>
          </div>
        ) : audits.length === 0 ? (
          <div className="p-16 text-center text-slate-400 dark:text-slate-500">
            ไม่มีรายการคำขอรับรองสวนที่รอดำเนินการในระบบ Supabase (All Audits Cleared)
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-[#202020] border-b border-slate-100 dark:border-[#2A2A2A] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-6">ชื่อสวน / ผู้ขออนุมัติ</th>
                  <th className="py-3.5 px-6">ประเภทการขอ</th>
                  <th className="py-3.5 px-6">หมายเลขใบรับรอง</th>
                  <th className="py-3.5 px-6">หน่วยงานผู้ออก</th>
                  <th className="py-3.5 px-6">วันที่ยื่น</th>
                  <th className="py-3.5 px-6 text-right">การตรวจสอบ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300 font-medium">
                {audits.map((audit) => (
                  <tr key={audit.id} className="hover:bg-slate-50/50 dark:hover:bg-[#303030]/60 transition">
                    {/* Farm Name & Owner */}
                    <td className="py-4 px-6">
                      <div className="font-bold text-slate-900 dark:text-white">{audit.farm_name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {audit.location} ({audit.owner_name})
                      </div>
                    </td>

                    {/* Certification Badge */}
                    <td className="py-4 px-6">
                      <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold border ${audit.badge_color}`}>
                        {audit.request_type}
                      </span>
                    </td>

                    {/* Certificate Number */}
                    <td className="py-4 px-6 font-mono text-slate-800 dark:text-slate-200 font-semibold">
                      {audit.cert_number}
                    </td>

                    {/* Issuing Body */}
                    <td className="py-4 px-6 text-slate-600 dark:text-slate-400">{audit.issuing_body}</td>

                    {/* Submitted Date */}
                    <td className="py-4 px-6 text-slate-500 dark:text-slate-400">{audit.submitted_date}</td>

                    {/* Action Buttons (#4 refweb) */}
                    <td className="py-4 px-6 text-right space-x-2">
                      <button
                        onClick={() => handleOpenInspector(audit)}
                        className="py-1.5 px-3 rounded-lg border border-slate-200 dark:border-[#2A2A2A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#303030] text-xs font-semibold cursor-pointer shadow-none"
                      >
                        ตรวจเอกสาร
                      </button>
                      <button
                        onClick={() => handleApprove(audit)}
                        disabled={actionLoading}
                        className="py-1.5 px-3 rounded-lg bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-bold cursor-pointer disabled:opacity-60 shadow-none"
                      >
                        อนุมัติ
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Document Viewer Modal (Zoom & 90-degree Rotation) */}
      {inspectingAudit && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#191919] rounded-3xl max-w-3xl w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-[#2A2A2A]">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-base">
                  ตรวจสอบเอกสาร: {inspectingAudit.farm_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {inspectingAudit.request_type} · เลขที่ {inspectingAudit.cert_number}
                </p>
              </div>
              <button
                onClick={() => setInspectingAudit(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Document Tabs & Controls Bar */}
            <div className="py-3 flex items-center justify-between gap-4 border-b border-slate-100 dark:border-[#2A2A2A]">
              <div className="flex bg-slate-100 dark:bg-[#202020] p-1 rounded-xl text-xs font-semibold shadow-none border border-transparent dark:border-white/[0.06]">
                <button
                  onClick={() => setActiveDocTab("cert")}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer shadow-none ${
                    activeDocTab === "cert" ? "bg-white dark:bg-[#303030] text-slate-900 dark:text-white font-bold" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  }`}
                >
                  ใบรับรองมาตรฐานเกษตร
                </button>
                <button
                  onClick={() => setActiveDocTab("id_card")}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer shadow-none ${
                    activeDocTab === "id_card" ? "bg-white dark:bg-[#303030] text-slate-900 dark:text-white font-bold" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  }`}
                >
                  บัตรประจำตัวประชาชน
                </button>
              </div>

              {/* Zoom & Rotate Controls */}
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-[#202020] p-1 rounded-xl shadow-none border border-transparent dark:border-white/[0.06]">
                <button
                  onClick={() => setZoomLevel((z) => Math.max(0.6, z - 0.2))}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#303030] transition cursor-pointer shadow-none"
                  title="ซูมออก (-)"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-[11px] font-mono px-1 font-bold text-slate-700 dark:text-slate-200">
                  {Math.round(zoomLevel * 100)}%
                </span>
                <button
                  onClick={() => setZoomLevel((z) => Math.min(2.5, z + 0.2))}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#303030] transition cursor-pointer shadow-none"
                  title="ซูมเข้า (+)"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <div className="w-px h-4 bg-slate-300 dark:bg-white/10 mx-1" />
                <button
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#303030] transition cursor-pointer flex items-center gap-1 text-xs shadow-none"
                  title="หมุน 90 องศา"
                >
                  <RotateCw className="w-4 h-4" />
                  <span className="text-[10px] font-bold">90°</span>
                </button>
              </div>
            </div>

            {/* Document Preview Canvas */}
            <div className="flex-1 overflow-auto bg-slate-100/60 dark:bg-[#101010] p-8 flex items-center justify-center min-h-[320px] rounded-2xl my-4 border border-slate-200 dark:border-[#2A2A2A] shadow-none">
              <div
                style={{
                  transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                  transition: "transform 0.2s ease-in-out",
                }}
                className="w-96 h-64 bg-white dark:bg-[#202020] rounded-xl shadow-none border border-slate-200 dark:border-[#2A2A2A] p-6 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-6 h-6 text-[#00875a] dark:text-emerald-400" />
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      {activeDocTab === "cert" ? inspectingAudit.request_type : "บัตรประจำตัวประชาชนไทย"}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {activeDocTab === "cert" ? inspectingAudit.cert_number : "3-5004-XXXXX-XX-X"}
                  </span>
                </div>

                <div className="text-xs space-y-1.5 text-slate-600 dark:text-slate-300 my-auto">
                  <div>
                    <span className="font-semibold text-slate-800 dark:text-white">ชื่อผู้ถือสิทธิ์:</span> {inspectingAudit.owner_name}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800 dark:text-white">สถานที่ตั้งแปลง:</span> {inspectingAudit.location}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800 dark:text-white">หน่วยงานรับรอง:</span> {inspectingAudit.issuing_body}
                  </div>
                </div>

                <div className="text-[10px] text-slate-400 dark:text-slate-500 border-t border-slate-100 dark:border-[#2A2A2A] pt-2 flex justify-between">
                  <span>ตรวจรับรองผ่านระบบ Pinto Agri-Hub</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">VALID DOC</span>
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
              <button
                onClick={() => setRejectingAudit(inspectingAudit)}
                className="py-2.5 px-4 rounded-xl border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer shadow-none"
              >
                ปฏิเสธคำขอ (Reject)
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setInspectingAudit(null)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] text-xs font-semibold cursor-pointer shadow-none"
                >
                  ปิดหน้าต่าง
                </button>
                <button
                  onClick={() => handleApprove(inspectingAudit)}
                  disabled={actionLoading}
                  className="py-2.5 px-6 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5 shadow-none"
                >
                  {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>อนุมัติคำขอรับรอง</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Rejection Reason Dialog */}
      {rejectingAudit && (
        <div className="fixed inset-0 z-60 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#191919] rounded-2xl max-w-md w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-[#2A2A2A] text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-base text-slate-900 dark:text-white">
                ระบุเหตุผลในการปฏิเสธคำขอ
              </h3>
            </div>

            <div className="py-4 space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ระบบจะส่งข้อความแจ้งเตือนไปยังแอปพลิเคชันของเกษตรกร ({rejectingAudit.farm_name}) เพื่อให้ดำเนินการแก้ไขเอกสาร
              </p>
              <textarea
                rows={4}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="เช่น ภาพถ่ายเอกสารบัตรประชาชนไม่ชัดเจน หรือใบรับรอง GAP หมดอายุ..."
                className="w-full p-3 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
              <button
                onClick={() => setRejectingAudit(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer shadow-none"
              >
                ยกเลิก
              </button>
              <button
                onClick={handleConfirmReject}
                disabled={actionLoading || !rejectReason.trim()}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5 shadow-none"
              >
                {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>ยืนยันปฏิเสธคำขอ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

