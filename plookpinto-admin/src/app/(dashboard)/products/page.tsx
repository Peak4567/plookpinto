"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Package,
  Search,
  RefreshCw,
  Leaf,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { getProduceCatalog, updateProductStatusAction } from "@/app/actions/products";
import {
  filterProduceItems,
  type ProduceItem,
  type ProduceMetrics,
} from "@/lib/products/types";

export default function ProductsPage() {
  const [items, setItems] = useState<ProduceItem[]>([]);
  const [metrics, setMetrics] = useState<ProduceMetrics>({
    totalCount: 0,
    organicGapCount: 0,
    organicPercent: 0,
    coldChainStockTons: 0,
    lowStockCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [toast, setToast] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await getProduceCatalog();
    setItems(res.data);
    setMetrics(res.metrics);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleApproval = async (item: ProduceItem) => {
    const approve = item.status === "Pending QC";
    const res = await updateProductStatusAction(item.id, approve);
    if (res.success) {
      setToast(`Updated "${item.name}" to ${approve ? "Approved" : "Pending QC"}.`);
      setTimeout(() => setToast(null), 4000);
      await loadData();
    }
  };

  const filtered = filterProduceItems(items, { query, status: statusFilter });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">Produce Catalog</h1>
          <p className="text-xs text-[#666666] mt-0.5">
            Live product listings, pricing, stock levels, and QC approval controls.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] text-xs font-semibold transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {toast && (
        <div className="p-3.5 rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] text-[#1B5E20] text-xs font-semibold">
          {toast}
        </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#DDF3D9] text-[#1B5E20] flex items-center justify-center">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#666666]">Total SKUs</div>
            <div className="text-2xl font-bold text-[#1F1F1F]">{metrics.totalCount}</div>
          </div>
        </div>
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#E8F5E9] text-[#2E7D32] flex items-center justify-center">
            <Leaf className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#666666]">Organic / GAP Certified</div>
            <div className="text-2xl font-bold text-[#1F1F1F]">
              {metrics.organicGapCount} ({metrics.organicPercent}%)
            </div>
          </div>
        </div>
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#666666]">Low Stock Items</div>
            <div className="text-2xl font-bold text-[#1F1F1F]">{metrics.lowStockCount}</div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E5EAE5] rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-[#EEEEEE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-[#F6F6F6] p-1 rounded-xl border border-[#EEEEEE]">
            {["all", "Available", "Pending QC", "Low Stock"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  statusFilter === st
                    ? "bg-[#2E7D32] text-white"
                    : "text-[#666666] hover:text-[#1F1F1F]"
                }`}
              >
                {st === "all" ? "All" : st}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9E9E9E]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU, product name, farm..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F6F7F6] border-b border-[#EEEEEE] text-[11px] font-bold uppercase text-[#666666]">
                <th className="px-5 py-3">Product</th>
                <th className="px-5 py-3">Farm / Seller</th>
                <th className="px-5 py-3">Price</th>
                <th className="px-5 py-3">Stock</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#666666]">
                    Loading live produce catalog...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#666666]">
                    No products matched your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBF8]">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#1F1F1F]">{item.name}</div>
                      <div className="text-[11px] text-[#666666]">
                        {item.sku} · {item.certification} · {item.storage_condition}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-[#424242]">{item.farm_name}</td>
                    <td className="px-5 py-3.5 font-bold text-[#2E7D32]">
                      ฿{item.price_per_kg.toLocaleString("en-US")}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-[#1F1F1F]">
                      {item.stock_quantity} {item.stock_unit}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.status === "Available"
                            ? "bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]"
                            : item.status === "Low Stock"
                            ? "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]"
                            : "bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE]"
                        }`}
                      >
                        {item.status === "Available" ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {item.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleApproval(item)}
                        className="px-3 py-1 rounded-lg bg-[#E8F5E9] hover:bg-[#DDF3D9] text-[#1B5E20] border border-[#C8E6C9] text-[11px] font-semibold cursor-pointer"
                      >
                        {item.status === "Pending QC" ? "Approve" : "Mark Pending"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
