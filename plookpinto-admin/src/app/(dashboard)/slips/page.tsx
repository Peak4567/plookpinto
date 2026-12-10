"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  FileCheck2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  Landmark,
  ShieldCheck,
  Loader2,
  X,
} from "lucide-react";
import {
  getPaymentSlips,
  confirmSlipPayment,
  rejectSlipPayment,
} from "@/app/actions/slips";
import {
  type PaymentSlipRecord,
  evaluateSlipAmountMatch,
} from "@/lib/slips/types";
import { formatBaht } from "@/lib/utils";

export default function SlipsPage() {
  const [slips, setSlips] = useState<PaymentSlipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSlip, setSelectedSlip] = useState<PaymentSlipRecord | null>(null);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadSlips = useCallback(async () => {
    setLoading(true);
    const res = await getPaymentSlips();
    if (res.error) {
      setToast({ type: "error", text: res.error });
    } else {
      setSlips(res.data);
      setSelectedSlip((prev) => {
        if (!prev) return res.data[0] || null;
        return res.data.find((s) => s.id === prev.id) || res.data[0] || null;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadSlips();
  }, [loadSlips]);

  const handleConfirm = async (slip: PaymentSlipRecord) => {
    setProcessingId(slip.order_id);
    setToast(null);
    const res = await confirmSlipPayment(slip.order_id, slip.transfer_amount);
    setProcessingId(null);

    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to confirm payment." });
      return;
    }

    setToast({
      type: "success",
      text: `Payment confirmed for ${slip.order_code} (${formatBaht(slip.transfer_amount)}).`,
    });
    await loadSlips();
  };

  const handleReject = async () => {
    if (!selectedSlip || !rejectReason.trim()) return;
    setProcessingId(selectedSlip.order_id);
    setToast(null);
    const res = await rejectSlipPayment(selectedSlip.order_id, rejectReason.trim());
    setProcessingId(null);

    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to reject payment slip." });
      return;
    }

    setToast({
      type: "success",
      text: `Order ${selectedSlip.order_code} marked as rejected.`,
    });
    setRejectModalOpen(false);
    setRejectReason("");
    await loadSlips();
  };

  const pendingAmountTotal = slips.reduce((sum, s) => sum + s.transfer_amount, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Payment Slips Verification
          </h1>
          <p className="text-sm text-[#666666] mt-0.5">
            Verify pending bank transfers and PromptPay receipts to release orders into fulfillment.
          </p>
        </div>
        <button
          onClick={loadSlips}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#1F1F1F] hover:bg-[#F2FBF3] hover:border-[#C8E6C9] transition-colors shadow-xs disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 text-[#2E7D32] ${loading ? "animate-spin" : ""}`} />
          Refresh Queue
        </button>
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-medium ${
            toast.type === "success"
              ? "bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]"
              : "bg-[#FEECEB] border-[#FECACA] text-[#D92D20]"
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Pending Queue
            </p>
            <p className="text-2xl font-bold text-[#1F1F1F] mt-1">{slips.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#FFF1C2] flex items-center justify-center">
            <Clock className="w-5 h-5 text-[#B45309]" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Total Pending Value
            </p>
            <p className="text-2xl font-bold text-[#2E7D32] mt-1">
              {formatBaht(pendingAmountTotal)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
            <Landmark className="w-5 h-5 text-[#2E7D32]" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Settlement Guard
            </p>
            <p className="text-sm font-semibold text-[#1B5E20] mt-2">
              Live RPC Confirmation Ready
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
          </div>
        </div>
      </div>

      {/* Main Split View */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-16 text-center text-[#666666]">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-[#2E7D32]" />
          Loading pending payment slips...
        </div>
      ) : slips.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-16 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#E8F5E9] flex items-center justify-center mx-auto mb-4">
            <FileCheck2 className="w-7 h-7 text-[#2E7D32]" />
          </div>
          <h3 className="text-lg font-bold text-[#1F1F1F]">All Slips Verified</h3>
          <p className="text-sm text-[#666666] mt-1">
            There are currently no pending orders awaiting payment slip verification.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Queue */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
                Pending Verification ({slips.length})
              </span>
            </div>
            <div className="divide-y divide-[#EEEEEE] max-h-[560px] overflow-y-auto">
              {slips.map((slip) => {
                const isActive = selectedSlip?.id === slip.id;
                const match = evaluateSlipAmountMatch(
                  slip.transfer_amount,
                  slip.order_amount
                );
                return (
                  <button
                    key={slip.id}
                    onClick={() => setSelectedSlip(slip)}
                    className={`w-full text-left p-4 transition-colors ${
                      isActive ? "bg-[#F2FBF3] border-l-4 border-l-[#2E7D32]" : "hover:bg-[#FAFCFA]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm text-[#1F1F1F]">
                        {slip.order_code}
                      </span>
                      <span className="text-xs text-[#666666]">{slip.transfer_time}</span>
                    </div>
                    <p className="text-xs text-[#424242] mt-1">
                      {slip.buyer_name} · {slip.bank_name}
                    </p>
                    <div className="flex items-center justify-between mt-2.5">
                      <span className="text-base font-bold text-[#2E7D32]">
                        {formatBaht(slip.transfer_amount)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          match.isMatch
                            ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                            : "bg-[#FEECEB] text-[#D92D20] border-[#FECACA]"
                        }`}
                      >
                        {match.isMatch ? "Amount Match" : "Mismatch"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Inspection Panel */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E5EAE5] shadow-xs p-6 flex flex-col justify-between">
            {selectedSlip ? (
              <div className="space-y-6">
                <div className="flex items-start justify-between border-b border-[#EEEEEE] pb-4">
                  <div>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FFF1C2] text-[#B45309] border border-[#FDE68A]">
                      Awaiting Review
                    </span>
                    <h2 className="text-xl font-bold text-[#1F1F1F] mt-2">
                      {selectedSlip.order_code}
                    </h2>
                    <p className="text-sm text-[#666666]">
                      Buyer: {selectedSlip.buyer_name} ({selectedSlip.buyer_phone || "No phone"})
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-[#666666]">Expected Order Total</p>
                    <p className="text-2xl font-bold text-[#2E7D32]">
                      {formatBaht(selectedSlip.order_amount)}
                    </p>
                  </div>
                </div>

                {/* Bank / Transfer Details */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 bg-[#F9FBF9] p-4 rounded-xl border border-[#E5EAE5]">
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-[#666666]">Channel</p>
                    <p className="text-sm font-semibold text-[#1F1F1F] mt-1">
                      {selectedSlip.bank_name}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-[#666666]">
                      Transfer Amount
                    </p>
                    <p className="text-sm font-semibold text-[#1F1F1F] mt-1">
                      {formatBaht(selectedSlip.transfer_amount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-[#666666]">
                      Submitted Time
                    </p>
                    <p className="text-sm font-semibold text-[#1F1F1F] mt-1">
                      {selectedSlip.transfer_time}
                    </p>
                  </div>
                </div>

                {/* Line Items */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666] mb-2">
                    Order Breakdown
                  </h3>
                  <div className="divide-y divide-[#EEEEEE] border border-[#E5EAE5] rounded-xl">
                    {(selectedSlip.items || []).map((item, idx) => (
                      <div
                        key={idx}
                        className="px-4 py-2.5 flex items-center justify-between text-sm"
                      >
                        <span className="text-[#424242]">
                          {item.name} × {item.quantity}
                        </span>
                        <span className="font-semibold text-[#1F1F1F]">
                          {formatBaht(item.price * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t border-[#EEEEEE]">
                  <button
                    onClick={() => handleConfirm(selectedSlip)}
                    disabled={processingId === selectedSlip.order_id}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {processingId === selectedSlip.order_id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    Confirm Payment & Mark Paid
                  </button>
                  <button
                    onClick={() => setRejectModalOpen(true)}
                    disabled={processingId === selectedSlip.order_id}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#FEECEB] hover:bg-[#FECACA] text-[#D92D20] border border-[#FECACA] text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject Slip
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModalOpen && selectedSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#1F1F1F]">
                Reject Payment Slip ({selectedSlip.order_code})
              </h3>
              <button
                onClick={() => setRejectModalOpen(false)}
                className="text-[#666666] hover:text-[#1F1F1F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#666666]">
              Provide a clear reason for rejecting this slip. The order will be cancelled in
              Supabase.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Transfer amount does not match invoice or duplicate receipt..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#D92D20]"
            />
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setRejectModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E5EAE5] text-sm font-medium text-[#424242] hover:bg-[#F6F6F6]"
              >
                Cancel
              </button>
              <button
                onClick={handleReject}
                disabled={!rejectReason.trim() || processingId === selectedSlip.order_id}
                className="px-4 py-2 rounded-xl bg-[#D92D20] hover:bg-[#B42318] text-white text-sm font-semibold disabled:opacity-50"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
