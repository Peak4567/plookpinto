"use client";

import { useState, useEffect } from "react";
import { getPaymentSlips, confirmSlipPayment, rejectSlipPayment } from "@/app/actions/slips";
import { type PaymentSlipRecord } from "@/lib/slips/types";
import { formatBaht } from "@/lib/utils";
import { 
  Receipt, 
  Check, 
  X, 
  AlertTriangle, 
  ZoomIn, 
  ZoomOut, 
  RotateCw, 
  Loader2, 
  ShieldCheck,
  Building2,
  Calendar,
  User
} from "lucide-react";

export default function SlipsPage() {
  const [slips, setSlips] = useState<PaymentSlipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [inspectingSlip, setInspectingSlip] = useState<PaymentSlipRecord | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Reject modal
  const [rejectingSlip, setRejectingSlip] = useState<PaymentSlipRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const loadSlips = async () => {
    setLoading(true);
    const res = await getPaymentSlips();
    setSlips(res.data);
    setLoading(false);
  };

  useEffect(() => {
    loadSlips();
  }, []);

  const handleOpenInspector = (slip: PaymentSlipRecord) => {
    setInspectingSlip(slip);
    setZoomLevel(1);
    setRotation(0);
  };

  const handleConfirm = async (slip: PaymentSlipRecord) => {
    setActionLoading(true);
    const res = await confirmSlipPayment(slip.order_id, slip.transfer_amount);
    if (res.success) {
      setToastMsg(`ยืนยันการชำระเงินสำหรับคำสั่งซื้อ ${slip.order_code} สำเร็จแล้ว`);
      setTimeout(() => setToastMsg(null), 3000);
      setInspectingSlip(null);
      loadSlips();
    }
    setActionLoading(false);
  };

  const handleReject = async () => {
    if (!rejectingSlip) return;
    if (!rejectReason.trim()) {
      alert("กรุณาระบุเหตุผลในการปฏิเสธสลิป");
      return;
    }

    setActionLoading(true);
    const res = await rejectSlipPayment(rejectingSlip.order_id, rejectReason);
    if (res.success) {
      setToastMsg(`ปฏิเสธสลิปคำสั่งซื้อ ${rejectingSlip.order_code} เรียบร้อยแล้ว`);
      setTimeout(() => setToastMsg(null), 3000);
      setRejectingSlip(null);
      setInspectingSlip(null);
      setRejectReason("");
      loadSlips();
    }
    setActionLoading(false);
  };

  const pendingCount = slips.filter((s) => s.status === "pending" || s.status === "mismatch").length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast Alert */}
      {toastMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-emerald-800 dark:text-emerald-300 text-sm shadow-none animate-in fade-in">
          <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">{toastMsg}</span>
        </div>
      )}

      {/* 1. Header Card (#5 Slips refweb) */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            ตรวจสอบสลิปการโอนเงิน (Payment Slip Verification)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ตรวจสอบยอดโอนกับคำสั่งซื้อก่อนยืนยันการชำระเงินและปล่อยสินค้าออกจากคลัง KRI
          </p>
        </div>

        <div className="px-3.5 py-1.5 rounded-full bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs font-bold shadow-none">
          {pendingCount} สลิปรอตรวจ
        </div>
      </div>

      {/* 2. Slips Table (#5 Slips refweb) */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-400 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#00875a] dark:text-emerald-400" />
            <span>กำลังโหลดรายการสลิปโอนเงิน...</span>
          </div>
        ) : slips.length === 0 ? (
          <div className="p-16 text-center text-slate-400 dark:text-slate-500">
            ไม่มีรายการสลิปโอนเงินที่รอตรวจสอบในระบบ Supabase
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-[#202020] border-b border-slate-100 dark:border-[#2A2A2A] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-6">เลขคำสั่งซื้อ</th>
                  <th className="py-3.5 px-6">ผู้ซื้อ</th>
                  <th className="py-3.5 px-6">ธนาคาร</th>
                  <th className="py-3.5 px-6">ยอดโอน</th>
                  <th className="py-3.5 px-6">ยอดคำสั่งซื้อ</th>
                  <th className="py-3.5 px-6">เวลาโอน</th>
                  <th className="py-3.5 px-6 text-right">ผลตรวจ / การดำเนินการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300 font-medium">
                {slips.map((slip) => {
                  const isMismatch = slip.status === "mismatch" || slip.transfer_amount !== slip.order_amount;
                  const isVerified = slip.status === "verified";

                  return (
                    <tr
                      key={slip.id}
                      onClick={() => handleOpenInspector(slip)}
                      className="hover:bg-slate-50/60 dark:hover:bg-[#303030]/60 transition cursor-pointer"
                    >
                      {/* Order Code */}
                      <td className="py-4 px-6 font-mono font-bold text-slate-900 dark:text-white">
                        {slip.order_code}
                      </td>

                      {/* Buyer Name */}
                      <td className="py-4 px-6 text-slate-900 dark:text-white font-semibold">{slip.buyer_name}</td>

                      {/* Bank */}
                      <td className="py-4 px-6 text-slate-600 dark:text-slate-400">{slip.bank_name}</td>

                      {/* Transfer Amount */}
                      <td className={`py-4 px-6 font-bold ${isMismatch ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"}`}>
                        {formatBaht(slip.transfer_amount)}
                      </td>

                      {/* Order Amount */}
                      <td className="py-4 px-6 font-bold text-slate-900 dark:text-white">
                        {formatBaht(slip.order_amount)}
                      </td>

                      {/* Transfer Time */}
                      <td className="py-4 px-6 text-slate-500 dark:text-slate-400 text-[11px]">{slip.transfer_time}</td>

                      {/* Action / Status */}
                      <td className="py-4 px-6 text-right" onClick={(e) => e.stopPropagation()}>
                        {isVerified ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 text-xs px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 rounded-full border border-emerald-200 dark:border-emerald-800 shadow-none">
                            ยืนยันแล้ว
                          </span>
                        ) : isMismatch ? (
                          <span className="font-bold text-rose-600 dark:text-rose-400 text-xs px-2.5 py-1 bg-rose-50 dark:bg-rose-950/60 rounded-full border border-rose-200 dark:border-rose-800 shadow-none">
                            ยอดไม่ตรง
                          </span>
                        ) : (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => setRejectingSlip(slip)}
                              className="py-1 px-3 rounded-lg border border-slate-200 dark:border-[#2A2A2A] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#303030] text-xs font-semibold cursor-pointer shadow-none"
                            >
                              ปฏิเสธ
                            </button>
                            <button
                              onClick={() => handleConfirm(slip)}
                              disabled={actionLoading}
                              className="py-1 px-3.5 rounded-lg bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-bold cursor-pointer disabled:opacity-60 shadow-none"
                            >
                              ยืนยัน
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Dual-Pane Side-by-Side Slip Inspector Modal */}
      {inspectingSlip && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#191919] rounded-3xl max-w-4xl w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#2A2A2A]">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-base">
                  ตรวจสอบสลิปโอนเงิน: {inspectingSlip.order_code}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ผู้ซื้อ: {inspectingSlip.buyer_name} ({inspectingSlip.bank_name})
                </p>
              </div>
              <button
                onClick={() => setInspectingSlip(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Dual Pane Body */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 my-4 overflow-y-auto">
              {/* Left Pane: Slip Image Preview with Zoom & Rotate */}
              <div className="bg-slate-50 dark:bg-[#202020] rounded-2xl p-4 border border-slate-200 dark:border-[#2A2A2A] flex flex-col justify-between shadow-none">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-[#2A2A2A] text-xs text-slate-600 dark:text-slate-300 font-semibold">
                  <span>ภาพสลิปหลักฐานการโอน</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setZoomLevel((z) => Math.max(0.7, z - 0.2))}
                      className="p-1 hover:bg-slate-200 dark:hover:bg-[#303030] rounded text-slate-600 dark:text-slate-300 shadow-none cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] font-mono px-1 text-slate-700 dark:text-slate-200">{Math.round(zoomLevel * 100)}%</span>
                    <button
                      onClick={() => setZoomLevel((z) => Math.min(2.0, z + 0.2))}
                      className="p-1 hover:bg-slate-200 dark:hover:bg-[#303030] rounded text-slate-600 dark:text-slate-300 shadow-none cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="p-1 hover:bg-slate-200 dark:hover:bg-[#303030] rounded ml-1 text-slate-600 dark:text-slate-300 shadow-none cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-[280px] overflow-hidden flex items-center justify-center p-4">
                  <div
                    style={{
                      transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                      transition: "transform 0.2s ease-in-out",
                    }}
                    className="w-56 bg-white dark:bg-[#191919] rounded-2xl shadow-none border border-slate-300 dark:border-[#2A2A2A] p-4 space-y-3 text-slate-800 dark:text-slate-200"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-2">
                      <span className="font-bold text-xs text-emerald-800 dark:text-emerald-400">สลิปโอนเงินสำเร็จ</span>
                      <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div className="text-center py-1">
                      <div className="text-[10px] text-slate-400 dark:text-slate-400">จำนวนเงินที่โอน</div>
                      <div className="text-lg font-bold text-slate-900 dark:text-white">
                        {formatBaht(inspectingSlip.transfer_amount)}
                      </div>
                    </div>
                    <div className="text-[10px] space-y-1 text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-[#2A2A2A] pt-2">
                      <div><span className="font-semibold text-slate-700 dark:text-slate-300">จาก:</span> {inspectingSlip.buyer_name}</div>
                      <div><span className="font-semibold text-slate-700 dark:text-slate-300">เข้า:</span> บจก. ปลูกปิ่นโต (Escrow)</div>
                      <div><span className="font-semibold text-slate-700 dark:text-slate-300">เวลา:</span> {inspectingSlip.transfer_time}</div>
                      <div><span className="font-semibold text-slate-700 dark:text-slate-300">ธนาคาร:</span> {inspectingSlip.bank_name}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Pane: Order Ledger & Validation Details */}
              <div className="space-y-4">
                <div className="bg-slate-50 dark:bg-[#202020] rounded-2xl p-4 border border-slate-200 dark:border-[#2A2A2A] space-y-3 shadow-none">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-[#2A2A2A] pb-2">
                    ข้อมูลคำสั่งซื้อเทียบยอดเงิน
                  </h4>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">ยอดโอนในสลิป:</span>
                      <span
                        className={`text-base font-bold ${
                          inspectingSlip.transfer_amount !== inspectingSlip.order_amount
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-700 dark:text-emerald-400"
                        }`}
                      >
                        {formatBaht(inspectingSlip.transfer_amount)}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">ยอดคำสั่งซื้อจริง:</span>
                      <span className="text-base font-bold text-slate-900 dark:text-white">
                        {formatBaht(inspectingSlip.order_amount)}
                      </span>
                    </div>
                  </div>

                  {inspectingSlip.transfer_amount !== inspectingSlip.order_amount && (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2 shadow-none">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        ยอดเงินไม่ตรงกัน ขาดไป {formatBaht(inspectingSlip.order_amount - inspectingSlip.transfer_amount)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Items List */}
                <div className="bg-slate-50 dark:bg-[#202020] rounded-2xl p-4 border border-slate-200 dark:border-[#2A2A2A] space-y-2 shadow-none">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-1">รายการผลผลิตในคำสั่งซื้อ</h4>
                  <div className="space-y-1.5 text-xs">
                    {inspectingSlip.items?.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-slate-700 dark:text-slate-300 border-b border-slate-100 dark:border-[#2A2A2A] pb-1">
                        <span>{item.name} x {item.quantity} {item.unit}</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{formatBaht(item.price)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
              <button
                onClick={() => setRejectingSlip(inspectingSlip)}
                className="py-2.5 px-4 rounded-xl border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer shadow-none"
              >
                ปฏิเสธสลิป (Reject Slip)
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setInspectingSlip(null)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] text-xs font-semibold cursor-pointer shadow-none"
                >
                  ปิดหน้าต่าง
                </button>
                <button
                  onClick={() => handleConfirm(inspectingSlip)}
                  disabled={actionLoading}
                  className="py-2.5 px-6 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5 shadow-none"
                >
                  {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>ยืนยันการชำระเงิน</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Reject Slip Modal */}
      {rejectingSlip && (
        <div className="fixed inset-0 z-60 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#191919] rounded-2xl max-w-md w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-[#2A2A2A] text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-base text-slate-900 dark:text-white">
                ปฏิเสธสลิปการโอนเงิน: {rejectingSlip.order_code}
              </h3>
            </div>

            <div className="py-4 space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ระบุเหตุผลในการปฏิเสธ เช่น ยอดเงินไม่ตรงกับคำสั่งซื้อ, สลิปซ้ำ หรือภาพไม่ชัดเจน ระบบจะแจ้งเตือนผู้ซื้อให้อัปโหลดใหม่
              </p>
              <textarea
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="เช่น ยอดเงินที่โอนไม่ครบตามจำนวนคำสั่งซื้อ กรุณาโอนส่วนที่เหลือ..."
                className="w-full p-3 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
              <button
                onClick={() => setRejectingSlip(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer shadow-none"
              >
                ยกเลิก
              </button>
              <button
                onClick={handleReject}
                disabled={actionLoading || !rejectReason.trim()}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5 shadow-none"
              >
                {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>ยืนยันปฏิเสธ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

