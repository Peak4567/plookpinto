export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "preparing"
  | "to_school"
  | "ready_for_pickup"
  | "shipped"
  | "completed"
  | "cancelled";

export interface OrderItem {
  id: number;
  product_name: string;
  quantity: number;
  unit: string;
  price_per_unit: number;
  total_price: number;
  storage_condition?: string;
}

export interface OrderRecord {
  id: number;
  order_no: string;
  customer_name: string;
  customer_phone: string;
  farm_name: string;
  farm_province: string;
  items: OrderItem[];
  total_amount: number;
  status: OrderStatus;
  delivery_method: "pickup" | "delivery";
  delivery_address: string;
  created_at: string;
  waybill_no?: string;
  notes?: string;
}

export interface OrderKpis {
  total_orders: number;
  pending_payment_count: number;
  in_transit_count: number;
  completed_count: number;
}

export function filterOrders(
  orders: OrderRecord[],
  query: string,
  statusFilter?: OrderStatus | "all"
): OrderRecord[] {
  const q = query.trim().toLowerCase();
  return orders.filter((order) => {
    const matchesQuery =
      !q ||
      order.order_no.toLowerCase().includes(q) ||
      order.customer_name.toLowerCase().includes(q) ||
      order.farm_name.toLowerCase().includes(q) ||
      order.items.some((item) => item.product_name.toLowerCase().includes(q));

    const matchesStatus =
      !statusFilter || statusFilter === "all" || order.status === statusFilter;

    return matchesQuery && matchesStatus;
  });
}

export function getOrderStatusBadge(status: OrderStatus): {
  label: string;
  bg: string;
  text: string;
} {
  switch (status) {
    case "pending_payment":
      return {
        label: "รอตรวจสลิป / ชำระ",
        bg: "bg-rose-50 border-rose-200",
        text: "text-rose-700",
      };
    case "paid":
      return {
        label: "ชำระแล้ว",
        bg: "bg-sky-50 border-sky-200",
        text: "text-sky-700",
      };
    case "preparing":
      return {
        label: "กำลังเตรียมผลผลิต",
        bg: "bg-amber-50 border-amber-200",
        text: "text-amber-700",
      };
    case "to_school":
    case "shipped":
      return {
        label: "กำลังจัดส่งรถเย็น",
        bg: "bg-blue-50 border-blue-200",
        text: "text-blue-700",
      };
    case "ready_for_pickup":
      return {
        label: "พร้อมรับมอบที่ Hub",
        bg: "bg-purple-50 border-purple-200",
        text: "text-purple-700",
      };
    case "completed":
      return {
        label: "ส่งมอบสำเร็จ",
        bg: "bg-emerald-50 border-emerald-200",
        text: "text-emerald-700",
      };
    case "cancelled":
      return {
        label: "ยกเลิกคำสั่งซื้อ",
        bg: "bg-slate-100 border-slate-200",
        text: "text-slate-600",
      };
  }
}
