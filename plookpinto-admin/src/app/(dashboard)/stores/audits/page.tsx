"use client";

import { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  RefreshCw,
  MapPin,
  FileCheck2,
  AlertCircle,
} from "lucide-react";
import { getStoreAuditRequests, reviewStoreAudit } from "@/app/actions/audits";
import type { StoreAuditRequest } from "@/lib/audits/types";

export default function ShopReviewPage() {
  const [audits, setAudits] = useState<StoreAuditRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectTarget, setRejectTarget] = useState<StoreAuditRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await getStoreAuditRequests();
    setAudits(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleApprove = async (req: StoreAuditRequest) => {
    setBusyId(req.shop_id);
    const res = await reviewStoreAudit(req.shop_id, "approve");
    setBusyId(null);
    if (!res.success) {
      setToast({ type: "err", text: res.error || "Failed to approve store." });
      return;
    }
    setToast({ type: "ok", text: `Approved "${req.farm_name}" via Shop Review.` });
    await loadData();
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyId(rejectTarget.shop_id);
    const res = await reviewStoreAudit(rejectTarget.shop_id, "reject", rejectReason);
    setBusyId(null);
    if (!res.success) {
      setToast({ type: "err", text: res.error || "Failed to reject store." });
      return;
    }
    setToast({ type: "ok", text: `Rejected "${rejectTarget.farm_name}".` });
    setRejectTarget(null);
    setRejectReason("");
    await loadData();
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">Shop Review Queue</h1>
          <p className="text-xs text-[#666666] mt-0.5">
            Verify pending farm shop applications before approving them to sell on PlookPinto.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] text-xs font-semibold transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === "ok"
              ? "bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]"
              : "bg-[#FEECEB] border-[#FECACA] text-[#D92D20]"
          }`}
        >
          {toast.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-12 text-center text-xs text-[#666666]">
          Loading pending Shop Review applications...
        </div>
      ) : audits.length === 0 ? (
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-12 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#E8F5E9] text-[#2E7D32] flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="text-sm font-bold text-[#1F1F1F]">All Caught Up</div>
          <div className="text-xs text-[#666666]">
            There are currently no pending store applications awaiting Shop Review.
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {audits.map((req) => (
            <div
              key={req.id}
              className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-[#1F1F1F]">{req.farm_name}</h3>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${req.badge_color}`}>
                    {req.request_type}
                  </span>
                </div>
                <div className="text-xs text-[#424242]">
                  Owner: <span className="font-semibold">{req.owner_name}</span> · Ref:{" "}
                  <span className="font-mono">{req.cert_number}</span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#666666]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#2E7D32]" />
                    {req.location}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <FileCheck2 className="w-3.5 h-3.5 text-[#2E7D32]" />
                    Submitted {req.submitted_date}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={busyId === req.shop_id}
                  onClick={() => handleApprove(req)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Approve Shop</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === req.shop_id}
                  onClick={() => setRejectTarget(req)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-[#FEECEB] text-[#D92D20] border border-[#FECACA] text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Reject</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {rejectTarget && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleReject}
            className="bg-white border border-[#E5EAE5] rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4"
          >
            <h2 className="text-base font-bold text-[#1F1F1F]">
              Reject "{rejectTarget.farm_name}"
            </h2>
            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                Rejection Reason (shown to applicant)
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain what needs to be updated before re-applying..."
                className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#F6F6F6] text-[#424242] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#D92D20] hover:bg-[#B42318] text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
