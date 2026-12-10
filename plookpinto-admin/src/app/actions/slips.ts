"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAdminDbClient } from "@/lib/supabase/admin";
import { type PaymentSlipRecord } from "@/lib/slips/types";

export async function getPaymentSlips(): Promise<{
  data: PaymentSlipRecord[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: dbOrders, error } = await supabase
      .from("orders")
      .select("id, order_no, total_amount, payment_method, status, created_at, user_id, order_items(*)")
      .in("status", ["pending", "pending_payment"])
      .order("id", { ascending: false });

    if (error) {
      return { data: [], error: error.message };
    }

    if (!dbOrders || dbOrders.length === 0) {
      return { data: [], error: null };
    }

    const userIds = dbOrders.map((o) => o.user_id).filter(Boolean);
    const { data: dbUsers } = await supabase
      .from("users")
      .select("id, first_name, last_name, phone, username")
      .in("id", userIds);

    const userMap = new Map<number, { name: string; phone: string }>();
    (dbUsers || []).forEach((u) => {
      const name = u.first_name ? `${u.first_name} ${u.last_name || ""}`.trim() : u.username;
      userMap.set(u.id, { name, phone: u.phone || "-" });
    });

    const liveSlips: PaymentSlipRecord[] = dbOrders.map((o: any) => {
      const orderAmount = parseFloat(o.total_amount || "0") || 0;
      const buyerInfo = userMap.get(o.user_id) || {
        name: `Customer #${o.user_id || o.id}`,
        phone: "-",
      };
      const items = (o.order_items || []).map((item: any) => ({
        name: item.product_name || "Fresh Produce",
        quantity: item.qty || 1,
        unit: "unit",
        price: parseFloat(item.price || "0"),
      }));

      return {
        id: o.id + 1000,
        order_id: o.id,
        order_code: o.order_no || `#PT-26-${String(o.id).padStart(6, "0")}`,
        buyer_name: buyerInfo.name,
        buyer_phone: buyerInfo.phone,
        bank_name: o.payment_method === "promptpay" ? "PromptPay" : "KBank",
        transfer_amount: orderAmount,
        order_amount: orderAmount,
        transfer_time: o.created_at
          ? new Date(o.created_at).toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "Today",
        status: "pending",
        items:
          items.length > 0
            ? items
            : [{ name: "Order Items", quantity: 1, unit: "set", price: orderAmount }],
      };
    });

    return { data: liveSlips, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load payment slips" };
  }
}

export async function confirmSlipPayment(
  orderId: number,
  amount: number
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();

    const { error: rpcError } = await db.rpc("confirm_payment", {
      p_order_id: orderId,
      p_amount: amount,
      p_source: "admin_slip_verification",
      p_meta: { verified_by: "Admin", timestamp: new Date().toISOString() },
    });

    if (rpcError) {
      const { error: updErr } = await db
        .from("orders")
        .update({ status: "paid" })
        .eq("id", orderId);
      if (updErr) return { success: false, error: updErr.message };
    }

    revalidatePath("/slips");
    revalidatePath("/orders");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to confirm payment" };
  }
}

export async function rejectSlipPayment(
  orderId: number,
  reason: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();

    const { error } = await db
      .from("orders")
      .update({ status: "cancelled", cancel_reason: reason })
      .eq("id", orderId);

    if (error) return { success: false, error: error.message };

    revalidatePath("/slips");
    revalidatePath("/orders");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to reject slip" };
  }
}
