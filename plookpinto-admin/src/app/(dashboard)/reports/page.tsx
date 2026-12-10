"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  TrendingUp,
  Download,
  RefreshCw,
  Truck,
  Landmark,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Thermometer,
  Loader2,
  X,
} from "lucide-react";
import {
  getFinancialSummary,
  getShipments,
  getPayoutBatches,
  approvePayoutBatchAction,
} from "@/app/actions/finance";
import {
  type FinancialSummary,
  type ColdChainShipment,
  type PayoutBatch,
  isTemperatureBreached,
  generateAccountingCsv,
} from "@/lib/finance/types";
import { formatBaht } from "@/lib/utils";

export default function ReportsPage() {
  const [summary, setSummary] = useState<FinancialSummary>({
    gmv: 0,
    farmer_payouts: 0,
    cold_chain_cost: 0,
    packaging_qc_cost: 0,
    platform_commission: 0,
    commission_rate: "8%",
    net_profit: 0,
  });
  const [shipments, setShipments] = useState<ColdChainShipment[]>([]);
  const [batches, setBatches] = useState<PayoutBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    const [sumRes, shipRes, payRes] = await Promise.all([
      getFinancialSummary(),
      getShipments(),
      getPayoutBatches(),
    ]);
    setSummary(sumRes.data);
    setShipments(shipRes.data);
    setBatches(payRes.data);
    if (sumRes.error || shipRes.error || payRes.error) {
      setToast({
        type: "error",
        text: sumRes.error || shipRes.error || payRes.error || "Partial data error",
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleApproveBatch = async (batchId: string) => {
    setApprovingId(batchId);
    setToast(null);
    const res = await approvePayoutBatchAction(batchId);
    setApprovingId(null);

    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to approve payout batch." });
      return;
    }

    setToast({
      type: "success",
      text: `Payout batch ${batchId} approved and marked completed.`,
    });
    await loadData();
  };

  const handleExportCsv = () => {
    const csv = generateAccountingCsv(summary, batches);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pinto-agri-hub-finance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Finance, Payouts & Cold-Chain Reports
          </h1>
          <p className="text-sm text-[#666666] mt-0.5">
            Monitor live GMV, net platform margins, farmer settlement batches, and cold-chain sensor logs.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#1F1F1F] hover:bg-[#F2FBF3] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 text-[#2E7D32] ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors shadow-xs"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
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

      {/* Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Gross Merchandise Value
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-[#2E7D32]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{formatBaht(summary.gmv)}</p>
          <p className="text-xs text-[#666666] mt-1">Total settled payments volume</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Farmer Payouts (85%)
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
              <Landmark className="w-4 h-4 text-[#1D4ED8]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">
            {formatBaht(summary.farmer_payouts)}
          </p>
          <p className="text-xs text-[#666666] mt-1">Allocated to verified partner farms</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Logistics & QC Cost
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#FFF1C2] flex items-center justify-center">
              <Truck className="w-4 h-4 text-[#B45309]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">
            {formatBaht(summary.cold_chain_cost + summary.packaging_qc_cost)}
          </p>
          <p className="text-xs text-[#666666] mt-1">
            Cold-chain {formatBaht(summary.cold_chain_cost)} + QC{" "}
            {formatBaht(summary.packaging_qc_cost)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Net Platform Profit
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#E8F5E9] flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-[#1B5E20]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#2E7D32] mt-3">
            {formatBaht(summary.net_profit)}
          </p>
          <p className="text-xs text-[#666666] mt-1">
            Platform commission rate: {summary.commission_rate}
          </p>
        </div>
      </div>

      {/* Payout Batches Table */}
      <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#1F1F1F]">Farmer Payout Batches</h2>
            <p className="text-xs text-[#666666]">
              Approve pending farm disbursements directly in Supabase.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#2E7D32] bg-[#E8F5E9] px-3 py-1 rounded-full">
            {batches.length} Batches
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                <th className="py-3 px-6">Batch ID</th>
                <th className="py-3 px-6">Settlement Cycle</th>
                <th className="py-3 px-6">Farms</th>
                <th className="py-3 px-6">Total Amount</th>
                <th className="py-3 px-6">Status</th>
                <th className="py-3 px-6 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#666666]">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                    Loading payout batches...
                  </td>
                </tr>
              ) : batches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#666666]">
                    No farmer payout batches recorded yet.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F6FAF6]">
                    <td className="py-3.5 px-6 font-semibold text-[#1F1F1F]">{b.id}</td>
                    <td className="py-3.5 px-6 text-[#424242]">{b.cycle_name}</td>
                    <td className="py-3.5 px-6 text-[#666666]">{b.farm_count} farm</td>
                    <td className="py-3.5 px-6 font-semibold text-[#1F1F1F]">
                      {formatBaht(b.total_amount)}
                    </td>
                    <td className="py-3.5 px-6">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold border ${
                          b.status === "Completed"
                            ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                            : "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {b.status === "Pending Approval" ? (
                        <button
                          onClick={() => handleApproveBatch(b.id)}
                          disabled={approvingId === b.id}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                        >
                          {approvingId === b.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          Approve Payout
                        </button>
                      ) : (
                        <span className="text-xs text-[#666666]">Settled</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cold-Chain Telemetry Table */}
      <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#1F1F1F]">Cold-Chain Shipment Telemetry</h2>
            <p className="text-xs text-[#666666]">
              Live temperature logs from refrigerated farm-to-hub vehicles.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#1D4ED8] bg-[#DBEAFE] px-3 py-1 rounded-full">
            {shipments.length} Active Logs
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                <th className="py-3 px-6">Logistics ID</th>
                <th className="py-3 px-6">Origin Farm</th>
                <th className="py-3 px-6">Destination</th>
                <th className="py-3 px-6">Carrier Type</th>
                <th className="py-3 px-6">Sensor Temp</th>
                <th className="py-3 px-6">Status</th>
                <th className="py-3 px-6">Waybill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#666666]">
                    Loading cold-chain logs...
                  </td>
                </tr>
              ) : shipments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#666666]">
                    No cold-chain telemetry records found.
                  </td>
                </tr>
              ) : (
                shipments.map((s) => {
                  const breached =
                    s.status === "Over Temp" ||
                    isTemperatureBreached(s.vehicle_type, s.current_temp);
                  return (
                    <tr key={s.id} className="hover:bg-[#F6FAF6]">
                      <td className="py-3.5 px-6 font-semibold text-[#1F1F1F]">{s.id}</td>
                      <td className="py-3.5 px-6 text-[#424242]">{s.origin_farm}</td>
                      <td className="py-3.5 px-6 text-[#424242]">{s.destination}</td>
                      <td className="py-3.5 px-6 text-[#666666]">{s.vehicle_type}</td>
                      <td className="py-3.5 px-6">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            breached ? "text-[#D92D20]" : "text-[#1B5E20]"
                          }`}
                        >
                          <Thermometer className="w-3.5 h-3.5" />
                          {s.current_temp != null ? `${s.current_temp.toFixed(1)}°C` : "N/A"}
                        </span>
                      </td>
                      <td className="py-3.5 px-6">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            s.status === "Over Temp"
                              ? "bg-[#FEECEB] text-[#D92D20] border-[#FECACA]"
                              : s.status === "Delivered"
                              ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                              : "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]"
                          }`}
                        >
                          {s.status === "Over Temp" && <AlertTriangle className="w-3 h-3" />}
                          {s.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs text-[#666666]">
                        {s.waybill_number}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
