"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAdminDbClient } from "@/lib/supabase/admin";
import {
  type OrderRecord,
  type OrderKpis,
  type OrderStatus,
} from "@/lib/orders/types";

export async function getOrders(): Promise<{
  data: OrderRecord[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: dbOrders, error } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .order("id", { ascending: false });

    if (error) {
      return { data: [], error: error.message };
    }

    if (!dbOrders || dbOrders.length === 0) {
      return { data: [], error: null };
    }

    const liveOrders: OrderRecord[] = dbOrders.map((o: any) => {
      const items = (o.order_items || []).map((item: any) => ({
        id: item.id,
        product_name: item.product_name || "Fresh Produce",
        quantity: item.qty || 1,
        unit: "unit",
        price_per_unit: parseFloat(item.price || "0"),
        total_price:
          parseFloat(item.subtotal || "0") ||
          parseFloat(item.price || "0") * (item.qty || 1),
        storage_condition: "Cold-Chain",
      }));

      return {
        id: o.id,
        order_no: o.order_no || `ORD-2026-${String(o.id).padStart(4, "0")}`,
        customer_name: o.received_by || `Customer #${o.user_id || o.id}`,
        customer_phone: "-",
        farm_name: o.seller_username ? `@${o.seller_username}` : "PlookPinto Farm",
        farm_province: "Thailand",
        items:
          items.length > 0
            ? items
            : [
                {
                  id: o.id,
                  product_name: "Order Items",
                  quantity: 1,
                  unit: "set",
                  price_per_unit: parseFloat(o.total_amount || "0"),
                  total_price: parseFloat(o.total_amount || "0"),
                  storage_condition: "Standard",
                },
              ],
        total_amount: parseFloat(o.total_amount || "0"),
        status: (o.status as OrderStatus) || "pending_payment",
        delivery_method: o.delivery_method === "pickup" ? "pickup" : "delivery",
        delivery_address: o.shipping_address || "Pinto Central Hub",
        created_at: o.created_at
          ? new Date(o.created_at).toLocaleString("en-US")
          : "Today",
        notes: o.cancel_reason || undefined,
        waybill_no: o.tracking_number || undefined,
      };
    });

    return { data: liveOrders, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load orders" };
  }
}

export async function getOrderKpis(): Promise<{
  data: OrderKpis;
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data: dbOrders, error } = await supabase
      .from("orders")
      .select("id, status");

    if (error) {
      return {
        data: {
          total_orders: 0,
          pending_payment_count: 0,
          in_transit_count: 0,
          completed_count: 0,
        },
        error: error.message,
      };
    }

    const orders = dbOrders || [];
    return {
      data: {
        total_orders: orders.length,
        pending_payment_count: orders.filter(
          (o) => o.status === "pending" || o.status === "pending_payment"
        ).length,
        in_transit_count: orders.filter((o) =>
          ["shipped", "to_school", "ready_for_pickup", "preparing"].includes(o.status)
        ).length,
        completed_count: orders.filter(
          (o) => o.status === "completed" || o.status === "paid"
        ).length,
      },
      error: null,
    };
  } catch (err: any) {
    return {
      data: {
        total_orders: 0,
        pending_payment_count: 0,
        in_transit_count: 0,
        completed_count: 0,
      },
      error: err?.message || "Failed to load order KPIs",
    };
  }
}

export async function updateOrderStatusAction(
  orderId: number,
  newStatus: OrderStatus,
  note?: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();
    const updatePayload: Record<string, any> = { status: newStatus };
    if (note) updatePayload.cancel_reason = note;

    const { error: updateError } = await db
      .from("orders")
      .update(updatePayload)
      .eq("id", orderId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/orders");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update order status" };
  }
}
