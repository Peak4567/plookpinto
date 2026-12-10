"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Store,
  Search,
  RefreshCw,
  ShieldCheck,
  MapPin,
  Package,
  CheckCircle2,
  PauseCircle,
  AlertCircle,
} from "lucide-react";
import { getFarmStores, updateFarmStore } from "@/app/actions/stores";
import {
  filterFarmStores,
  formatCommissionBadge,
  type FarmStore,
  type StoreOperatingStatus,
} from "@/lib/stores/types";

export default function StoresPage() {
  const [stores, setStores] = useState<FarmStore[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await getFarmStores();
    setStores(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleStatus = async (store: FarmStore) => {
    const nextStatus: StoreOperatingStatus = store.status === "Open" ? "Paused" : "Open";
    const res = await updateFarmStore(store.id, { status: nextStatus });
    if (!res.success) {
      setToast({ type: "err", text: res.error || "Failed to update store status." });
      return;
    }
    setToast({ type: "ok", text: `Updated "${store.name}" status to ${nextStatus}.` });
    await loadData();
  };

  const filtered = filterFarmStores(stores, query, statusFilter);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">Stores & Farms</h1>
          <p className="text-xs text-[#666666] mt-0.5">
            Live directory of farm shops, operating statuses, and commission rates on PlookPinto.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/stores/audits"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold transition"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Open Shop Review</span>
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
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

      {/* Search & Filter */}
      <div className="bg-white border border-[#E5EAE5] rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex bg-[#F6F6F6] p-1 rounded-xl border border-[#EEEEEE]">
          {["all", "Open", "Paused"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition cursor-pointer ${
                statusFilter === st
                  ? "bg-[#2E7D32] text-white"
                  : "text-[#666666] hover:text-[#1F1F1F]"
              }`}
            >
              {st === "all" ? `All (${stores.length})` : st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9E9E9E]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search store name or location..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
          />
        </div>
      </div>

      {/* Store Cards Grid */}
      {loading ? (
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-12 text-center text-xs text-[#666666]">
          Loading stores from Supabase...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-12 text-center text-xs text-[#666666]">
          No stores matched your search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((store) => (
            <div
              key={store.id}
              className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-xl ${store.avatar_bg} ${store.avatar_text} font-bold text-sm flex items-center justify-center shrink-0`}
                    >
                      {store.initials}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#1F1F1F] truncate">{store.name}</h3>
                      <div className="flex items-center gap-1 text-[11px] text-[#666666] mt-0.5 truncate">
                        <MapPin className="w-3 h-3 shrink-0 text-[#2E7D32]" />
                        <span className="truncate">{store.location}</span>
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      store.status === "Open"
                        ? "bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]"
                        : "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]"
                    }`}
                  >
                    {store.status}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-3">
                  {store.certifications.map((c) => (
                    <span
                      key={c}
                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F6F6F6] text-[#424242] border border-[#EEEEEE]"
                    >
                      {c}
                    </span>
                  ))}
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#DBEAFE] text-[#1D4ED8]">
                    {formatCommissionBadge(store.commission_rate, store.is_fair_trade)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-[#EEEEEE] flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666]">
                  <Package className="w-3.5 h-3.5 text-[#2E7D32]" />
                  {store.product_count} products
                </span>

                <button
                  type="button"
                  onClick={() => handleToggleStatus(store)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border transition ${
                    store.status === "Open"
                      ? "bg-white hover:bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]"
                      : "bg-[#2E7D32] hover:bg-[#1B5E20] text-white border-transparent"
                  }`}
                >
                  {store.status === "Open" ? (
                    <>
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Pause Store</span>
                    </>
                  ) : (
                    <>
                      <Store className="w-3.5 h-3.5" />
                      <span>Approve / Open</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
