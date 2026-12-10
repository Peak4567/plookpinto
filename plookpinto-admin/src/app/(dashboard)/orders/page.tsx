"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ShoppingBag,
  Search,
  RefreshCw,
  Clock,
  Truck,
  CheckCircle2,
  Package,
  MapPin,
  X,
  AlertCircle,
  Loader2,
  ChevronRight,
} from "lucide-react";
import {
  getOrders,
  getOrderKpis,
  updateOrderStatusAction,
} from "@/app/actions/orders";
import {
  type OrderRecord,
  type OrderKpis,
  type OrderStatus,
  filterOrders,
  getOrderStatusBadge,
} from "@/lib/orders/types";
import { formatBaht } from "@/lib/utils";

const STATUS_OPTIONS: { value: OrderStatus | "all"; label: string }[] = [
  { value: "all", label: "All Statuses" },
  { value: "pending_payment", label: "Pending Payment" },
  { value: "paid", label: "Paid" },
  { value: "preparing", label: "Preparing" },
  { value: "shipped", label: "In Transit" },
  { value: "ready_for_pickup", label: "Ready for Pickup" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

const WORKFLOW_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: "pending_payment", label: "Pending Payment" },
  { value: "paid", label: "Paid" },
  { value: "preparing", label: "Preparing" },
  { value: "shipped", label: "In Transit" },
  { value: "ready_for_pickup", label: "Ready for Pickup" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [kpis, setKpis] = useState<OrderKpis>({
    total_orders: 0,
    pending_payment_count: 0,
    in_transit_count: 0,
    completed_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [nextStatus, setNextStatus] = useState<OrderStatus>("paid");
  const [statusNote, setStatusNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    const [ordersRes, kpiRes] = await Promise.all([getOrders(), getOrderKpis()]);
    if (ordersRes.error) {
      setToast({ type: "error", text: ordersRes.error });
    } else {
      setOrders(ordersRes.data);
    }
    if (!kpiRes.error) {
      setKpis(kpiRes.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = filterOrders(orders, query, statusFilter);

  const openDetail = (order: OrderRecord) => {
    setSelectedOrder(order);
    setNextStatus(order.status);
    setStatusNote(order.notes || "");
  };

  const handleUpdateStatus = async () => {
    if (!selectedOrder) return;
    setSaving(true);
    setToast(null);
    const res = await updateOrderStatusAction(
      selectedOrder.id,
      nextStatus,
      statusNote.trim() || undefined
    );
    setSaving(false);

    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to update order status." });
      return;
    }

    setToast({
      type: "success",
      text: `Order ${selectedOrder.order_no} updated to ${getOrderStatusBadge(nextStatus).label}.`,
    });
    setSelectedOrder(null);
    await loadData();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Orders Management
          </h1>
          <p className="text-sm text-[#666666] mt-0.5">
            Track live marketplace orders, cold-chain fulfillment, and update order lifecycle states.
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#1F1F1F] hover:bg-[#F2FBF3] hover:border-[#C8E6C9] transition-colors shadow-xs disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 text-[#2E7D32] ${loading ? "animate-spin" : ""}`} />
          Refresh Orders
        </button>
      </div>

      {/* Toast */}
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

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Total Orders
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
              <ShoppingBag className="w-4 h-4 text-[#2E7D32]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpis.total_orders}</p>
          <p className="text-xs text-[#666666] mt-1">All recorded platform orders</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Pending Payment
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#FFDCE7] flex items-center justify-center">
              <Clock className="w-4 h-4 text-[#D92D20]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpis.pending_payment_count}</p>
          <p className="text-xs text-[#666666] mt-1">Awaiting slip or QR verification</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              In Fulfillment
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
              <Truck className="w-4 h-4 text-[#1D4ED8]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpis.in_transit_count}</p>
          <p className="text-xs text-[#666666] mt-1">Preparing, shipped, or ready</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Completed / Paid
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#FFF1C2] flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-[#B45309]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpis.completed_count}</p>
          <p className="text-xs text-[#666666] mt-1">Settled and delivered orders</p>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
        <div className="p-4 border-b border-[#E5EAE5] flex flex-col md:flex-row gap-3 md:items-center md:justify-between bg-[#FAFCFA]">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#9E9E9E] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search order #, customer, farm, or produce..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#2E7D32] focus:ring-2 focus:ring-[#2E7D32]/15"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setStatusFilter(opt.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                  statusFilter === opt.value
                    ? "bg-[#2E7D32] text-white border-[#2E7D32]"
                    : "bg-white text-[#424242] border-[#E5EAE5] hover:bg-[#F2FBF3]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                <th className="py-3.5 px-5">Order #</th>
                <th className="py-3.5 px-5">Customer</th>
                <th className="py-3.5 px-5">Farm / Seller</th>
                <th className="py-3.5 px-5">Items</th>
                <th className="py-3.5 px-5">Total</th>
                <th className="py-3.5 px-5">Status</th>
                <th className="py-3.5 px-5">Created</th>
                <th className="py-3.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#666666]">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                    Loading live orders from Supabase...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#666666]">
                    No orders match your current search or filter.
                  </td>
                </tr>
              ) : (
                filtered.map((order) => {
                  const badge = getOrderStatusBadge(order.status);
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-[#F6FAF6] transition-colors cursor-pointer"
                      onClick={() => openDetail(order)}
                    >
                      <td className="py-3.5 px-5 font-semibold text-[#1F1F1F]">
                        {order.order_no}
                      </td>
                      <td className="py-3.5 px-5 text-[#424242]">{order.customer_name}</td>
                      <td className="py-3.5 px-5 text-[#424242]">{order.farm_name}</td>
                      <td className="py-3.5 px-5 text-[#666666]">
                        {order.items.length} item{order.items.length === 1 ? "" : "s"}
                      </td>
                      <td className="py-3.5 px-5 font-semibold text-[#1F1F1F]">
                        {formatBaht(order.total_amount)}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${badge.bg} ${badge.text}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-[#666666]">{order.created_at}</td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openDetail(order);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#2E7D32] bg-[#E8F5E9] hover:bg-[#DDF3D9] transition-colors"
                        >
                          Manage
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Order Detail & Status Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xl max-w-xl w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5EAE5] flex items-center justify-between bg-[#FAFCFA]">
              <div>
                <h2 className="text-lg font-bold text-[#1F1F1F]">{selectedOrder.order_no}</h2>
                <p className="text-xs text-[#666666]">
                  Placed {selectedOrder.created_at} · {selectedOrder.farm_name}
                </p>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-lg text-[#666666] hover:bg-[#EEEEEE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {/* Shipping Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F9FBF9] rounded-xl p-4 border border-[#E5EAE5]">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                    Customer
                  </p>
                  <p className="text-sm font-semibold text-[#1F1F1F] mt-1">
                    {selectedOrder.customer_name}
                  </p>
                  <p className="text-xs text-[#666666] mt-0.5">
                    Method: {selectedOrder.delivery_method === "pickup" ? "Hub Pickup" : "Delivery"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                    Destination
                  </p>
                  <p className="text-sm text-[#424242] mt-1 flex items-start gap-1.5">
                    <MapPin className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
                    <span>{selectedOrder.delivery_address}</span>
                  </p>
                </div>
              </div>

              {/* Line Items */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666] mb-2">
                  Produce Items
                </h3>
                <div className="divide-y divide-[#EEEEEE] border border-[#E5EAE5] rounded-xl overflow-hidden">
                  {selectedOrder.items.map((item) => (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between text-sm bg-white"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#E8F5E9] flex items-center justify-center">
                          <Package className="w-4 h-4 text-[#2E7D32]" />
                        </div>
                        <div>
                          <p className="font-medium text-[#1F1F1F]">{item.product_name}</p>
                          <p className="text-xs text-[#666666]">
                            {item.quantity} × {formatBaht(item.price_per_unit)}
                          </p>
                        </div>
                      </div>
                      <span className="font-semibold text-[#1F1F1F]">
                        {formatBaht(item.total_price)}
                      </span>
                    </div>
                  ))}
                  <div className="px-4 py-3 bg-[#FAFCFA] flex items-center justify-between font-bold text-[#1F1F1F]">
                    <span>Order Total</span>
                    <span className="text-[#2E7D32]">{formatBaht(selectedOrder.total_amount)}</span>
                  </div>
                </div>
              </div>

              {/* Status Update Controls */}
              <div className="space-y-3 pt-2 border-t border-[#EEEEEE]">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#666666]">
                  Update Live Order Status
                </label>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as OrderStatus)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                >
                  {WORKFLOW_STATUSES.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Optional admin note or cancellation reason..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-[#FAFCFA] border-t border-[#E5EAE5] flex items-center justify-end gap-3">
              <button
                onClick={() => setSelectedOrder(null)}
                className="px-4 py-2 rounded-xl border border-[#E5EAE5] bg-white text-sm font-medium text-[#424242] hover:bg-[#F6F6F6]"
              >
                Close
              </button>
              <button
                onClick={handleUpdateStatus}
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Status
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
