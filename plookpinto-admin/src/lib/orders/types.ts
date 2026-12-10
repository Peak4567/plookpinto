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
        label: "Pending Payment",
        bg: "bg-[#FEECEB] border-[#FECACA]",
        text: "text-[#D92D20]",
      };
    case "paid":
      return {
        label: "Paid",
        bg: "bg-[#DBEAFE] border-[#BFDBFE]",
        text: "text-[#1D4ED8]",
      };
    case "preparing":
      return {
        label: "Preparing",
        bg: "bg-[#FEF3C7] border-[#FDE68A]",
        text: "text-[#B45309]",
      };
    case "to_school":
    case "shipped":
      return {
        label: "In Transit",
        bg: "bg-[#DBEAFE] border-[#BFDBFE]",
        text: "text-[#1D4ED8]",
      };
    case "ready_for_pickup":
      return {
        label: "Ready for Pickup",
        bg: "bg-[#F3E8FF] border-[#E9D5FF]",
        text: "text-[#7E22CE]",
      };
    case "completed":
      return {
        label: "Completed",
        bg: "bg-[#E8F5E9] border-[#C8E6C9]",
        text: "text-[#1B5E20]",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        bg: "bg-[#F3F4F6] border-[#E5E7EB]",
        text: "text-[#666666]",
      };
    default:
      return {
        label: String(status),
        bg: "bg-[#F3F4F6] border-[#E5E7EB]",
        text: "text-[#424242]",
      };
  }
}
