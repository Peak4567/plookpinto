"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Search,
  CheckCircle2,
  Clock,
  Truck,
  Package,
  Store,
  MapPin,
  X,
  ExternalLink,
  Receipt,
  Phone,
  ChevronRight,
  Filter,
} from "lucide-react";
import {
  type OrderRecord,
  type OrderKpis,
  type OrderStatus,
  filterOrders,
  getOrderStatusBadge,
} from "@/lib/orders/types";
import {
  getOrders,
  getOrderKpis,
  updateOrderStatusAction,
} from "@/app/actions/orders";

const STATUS_FILTERS: { id: OrderStatus | "all"; label: string }[] = [
  { id: "all", label: "ทั้งหมด" },
  { id: "pending_payment", label: "รอตรวจสลิป / ชำระ" },
  { id: "preparing", label: "กำลังเตรียมผลผลิต" },
  { id: "shipped", label: "กำลังจัดส่งรถเย็น" },
  { id: "completed", label: "ส่งมอบสำเร็จ" },
];

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [kpis, setKpis] = useState<OrderKpis | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const [ordersRes, kpisRes] = await Promise.all([
        getOrders(),
        getOrderKpis(),
      ]);
      if (ordersRes.data) setOrders(ordersRes.data);
      if (kpisRes.data) setKpis(kpisRes.data);
      setLoading(false);
    }
    loadData();
  }, []);

  const filteredOrders = filterOrders(orders, searchQuery, statusFilter);

  const handleUpdateStatus = async (newStatus: OrderStatus) => {
    if (!selectedOrder) return;
    setUpdatingStatus(true);

    const res = await updateOrderStatusAction(selectedOrder.id, newStatus);
    if (res.success) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === selectedOrder.id ? { ...o, status: newStatus } : o
        )
      );
      setSelectedOrder((prev) => (prev ? { ...prev, status: newStatus } : null));
      setToastMessage(
        `อัปเดตสถานะคำสั่งซื้อ ${selectedOrder.order_no} เป็น "${getOrderStatusBadge(newStatus).label}" เรียบร้อย`
      );
      setTimeout(() => setToastMessage(null), 4000);
    }
    setUpdatingStatus(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#00875a] text-white px-5 py-3 rounded-xl shadow-none border border-emerald-500/30 flex items-center gap-2 animate-in fade-in slide-in-from-top-4 duration-300">
          <CheckCircle2 className="w-5 h-5" />
          <span className="text-sm font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Header Banner Card */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            จัดการคำสั่งซื้อและจุดรับมอบผลผลิต
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ติดตามสถานะคำสั่งซื้อ การจัดส่งห่วงโซ่ความเย็น และจุดรับมอบ Hub บางนา
          </p>
        </div>

        <Link
          href="/slips"
          className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0 shadow-none"
        >
          <Receipt className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          <span>ไปที่ระบบตรวจสลิป</span>
        </Link>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: คำสั่งซื้อทั้งหมด */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">คำสั่งซื้อทั้งหมด</span>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
            {kpis?.total_orders ?? 142}
          </div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-[#202020] text-slate-600 dark:text-slate-300 border border-transparent dark:border-white/[0.06] shadow-none">
            เดือนนี้
          </span>
        </div>

        {/* Card 2: รอชำระ / รอตรวจสลิป */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">รอตรวจสลิป / ชำระ</span>
          <div className="text-3xl font-extrabold text-rose-600 dark:text-rose-400">
            {kpis?.pending_payment_count ?? 1}
          </div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 shadow-none">
            ต้องตรวจสอบสลิป
          </span>
        </div>

        {/* Card 3: กำลังจัดส่ง / รถเย็น */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">กำลังจัดส่ง / พร้อมส่งมอบ</span>
          <div className="text-3xl font-extrabold text-sky-600 dark:text-sky-400">
            {kpis?.in_transit_count ?? 3}
          </div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-800 shadow-none">
            คุมอุณหภูมิ Cold-Chain
          </span>
        </div>

        {/* Card 4: สำเร็จแล้ว */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">ส่งมอบสำเร็จแล้ว</span>
          <div className="text-3xl font-extrabold text-[#00875a] dark:text-emerald-400">
            {kpis?.completed_count ?? 119}
          </div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shadow-none">
            อัตราความสำเร็จ 98.4%
          </span>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="bg-white dark:bg-[#191919] p-4 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Status Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {STATUS_FILTERS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shadow-none ${
                  statusFilter === tab.id
                    ? "bg-[#00875a] text-white shadow-none"
                    : "bg-slate-100 dark:bg-[#202020] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-[#303030] border border-transparent dark:border-white/[0.06]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-80 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหา เลขคำสั่งซื้อ, ลูกค้า, สวน, สินค้า..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-xs bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 transition shadow-none"
            />
          </div>
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#2A2A2A] text-slate-400 dark:text-slate-400 bg-slate-50/50 dark:bg-[#202020] font-semibold">
                <th className="py-4 px-6">เลขคำสั่งซื้อ</th>
                <th className="py-4 px-6">วันที่</th>
                <th className="py-4 px-6">ลูกค้า</th>
                <th className="py-4 px-6">สวนเกษตรกร</th>
                <th className="py-4 px-6">รายการสินค้า</th>
                <th className="py-4 px-6 text-right">ยอดรวม (บาท)</th>
                <th className="py-4 px-6">การจัดส่ง</th>
                <th className="py-4 px-6">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    กำลังโหลดข้อมูลคำสั่งซื้อ...
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 dark:text-slate-500">
                    {orders.length === 0
                      ? "ยังไม่มีรายการคำสั่งซื้อในระบบ Supabase"
                      : "ไม่พบคำสั่งซื้อที่ตรงกับเงื่อนไขการค้นหา"}
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const badge = getOrderStatusBadge(order.status);
                  return (
                    <tr
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      className="hover:bg-slate-50/80 dark:hover:bg-[#303030]/60 transition-colors cursor-pointer group"
                    >
                      <td className="py-4 px-6 font-bold text-slate-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                        {order.order_no}
                      </td>
                      <td className="py-4 px-6 text-slate-500 dark:text-slate-400">
                        {order.created_at}
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-800 dark:text-slate-200">
                        <div className="font-bold text-slate-900 dark:text-white">{order.customer_name}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">{order.customer_phone}</div>
                      </td>
                      <td className="py-4 px-6 text-slate-600 dark:text-slate-300">
                        <div>{order.farm_name}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">{order.farm_province}</div>
                      </td>
                      <td className="py-4 px-6">
                        <div className="max-w-[200px] truncate text-slate-700 dark:text-slate-300">
                          {order.items.map((i) => `${i.product_name} (${i.quantity} ${i.unit})`).join(", ")}
                        </div>
                      </td>
                      <td className="py-4 px-6 text-right font-extrabold text-[#00875a] dark:text-emerald-400">
                        ฿{order.total_amount.toLocaleString()}
                      </td>
                      <td className="py-4 px-6">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            order.delivery_method === "pickup"
                              ? "bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800"
                              : "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                          }`}
                        >
                          {order.delivery_method === "pickup" ? "รับที่ Hub" : "ส่งถึงที่"}
                        </span>
                      </td>
                      <td className="py-4 px-6">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-[11px] font-bold border ${badge.bg} ${badge.text}`}
                        >
                          {badge.label}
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

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#191919] rounded-2xl max-w-2xl w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] max-h-[90vh] overflow-y-auto space-y-6">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-base font-extrabold text-slate-900 dark:text-white">
                    {selectedOrder.order_no}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                      getOrderStatusBadge(selectedOrder.status).bg
                    } ${getOrderStatusBadge(selectedOrder.status).text}`}
                  >
                    {getOrderStatusBadge(selectedOrder.status).label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  สั่งซื้อเมื่อ: {selectedOrder.created_at} น.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-400 hover:text-slate-600 dark:hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Customer & Farm Info */}
            <div className="grid grid-cols-2 gap-4 bg-slate-50 dark:bg-[#202020] p-4 rounded-xl border border-slate-200/80 dark:border-[#2A2A2A] text-xs shadow-none">
              <div>
                <span className="text-slate-400 dark:text-slate-400 block mb-0.5">ผู้ซื้อ / ธุรกิจ:</span>
                <span className="font-bold text-slate-800 dark:text-white text-sm">
                  {selectedOrder.customer_name}
                </span>
                <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                  <Phone className="w-3 h-3 text-slate-400" />
                  <span>{selectedOrder.customer_phone}</span>
                </div>
              </div>

              <div>
                <span className="text-slate-400 dark:text-slate-400 block mb-0.5">สวนเกษตรกรผู้ผลิต:</span>
                <span className="font-bold text-slate-800 dark:text-white text-sm">
                  {selectedOrder.farm_name}
                </span>
                <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                  <MapPin className="w-3 h-3 text-slate-400" />
                  <span>{selectedOrder.farm_province}</span>
                </div>
              </div>
            </div>

            {/* Produce Items List */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                รายการผลผลิตในคำสั่งซื้อ
              </h3>

              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-[#2A2A2A] rounded-xl overflow-hidden shadow-none">
                {selectedOrder.items.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 flex items-center justify-between text-xs bg-white dark:bg-[#191919] hover:bg-slate-50/50 dark:hover:bg-[#202020]/50 transition"
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-white">
                        {item.product_name}
                      </div>
                      <div className="text-slate-400 dark:text-slate-400 text-[11px] mt-0.5 flex items-center gap-2">
                        <span>
                          {item.quantity} {item.unit} × ฿{item.price_per_unit.toLocaleString()}
                        </span>
                        {item.storage_condition && (
                          <span className="px-2 py-0.5 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-md font-medium text-[10px]">
                            {item.storage_condition}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="font-bold text-slate-800 dark:text-white text-sm">
                      ฿{item.total_price.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Total Summary */}
              <div className="p-4 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between shadow-none">
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  ยอดรวมคำสั่งซื้อสุทธิ:
                </span>
                <span className="text-lg font-extrabold text-[#00875a] dark:text-emerald-400">
                  ฿{selectedOrder.total_amount.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Delivery & Logistics Info */}
            <div className="space-y-2 text-xs bg-slate-50 dark:bg-[#202020] p-4 rounded-xl border border-slate-200/80 dark:border-[#2A2A2A] shadow-none">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">รูปแบบการจัดส่ง:</span>
                <span className="font-bold text-slate-800 dark:text-white">
                  {selectedOrder.delivery_method === "pickup"
                    ? "รับมอบที่ Hub (Self Pickup)"
                    : "จัดส่งตรงถึงสถานที่"}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">ที่อยู่ปลายทาง / จุดรับมอบ:</span>
                <span className="text-slate-800 dark:text-slate-200 text-right font-medium">
                  {selectedOrder.delivery_address}
                </span>
              </div>
              {selectedOrder.waybill_no && (
                <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-[#2A2A2A]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">เลข Waybill ขนส่งรถเย็น:</span>
                  <span className="font-mono font-bold text-sky-700 dark:text-sky-400">
                    {selectedOrder.waybill_no}
                  </span>
                </div>
              )}
            </div>

            {/* Status Transition Controls */}
            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                จัดการสถานะคำสั่งซื้อ:
              </h4>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleUpdateStatus("preparing")}
                  className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-semibold transition disabled:opacity-50 shadow-none cursor-pointer"
                >
                  กำลังเตรียมผลผลิต
                </button>

                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleUpdateStatus("shipped")}
                  className="px-3 py-1.5 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-800 rounded-xl text-xs font-semibold transition disabled:opacity-50 shadow-none cursor-pointer"
                >
                  ขึ้นรถเย็นจัดส่ง
                </button>

                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleUpdateStatus("completed")}
                  className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-semibold transition disabled:opacity-50 shadow-none cursor-pointer"
                >
                  ส่งมอบสำเร็จ
                </button>

                {selectedOrder.status === "pending_payment" && (
                  <Link
                    href="/slips"
                    className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold transition flex items-center gap-1 shadow-none"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>ไปหน้าตรวจสลิป</span>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

