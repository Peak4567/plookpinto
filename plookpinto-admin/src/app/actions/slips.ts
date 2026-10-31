"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { type PaymentSlipRecord, evaluateSlipAmountMatch } from "@/lib/slips/types";

export async function getPaymentSlips(): Promise<{
  data: PaymentSlipRecord[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    // Query live pending payment orders
    const { data: dbOrders, error } = await supabase
      .from("orders")
      .select("id, order_no, total_amount, payment_method, status, created_at, user_id, order_items(*)")
      .in("status", ["pending", "pending_payment"])
      .order("id", { ascending: false });

    if (error) {
      console.error("Failed to fetch pending payment slips from Supabase:", error.message);
      return { data: [], error: error.message };
    }

    if (!dbOrders || dbOrders.length === 0) {
      return { data: [], error: null };
    }

    // Query users for buyer names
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
      const buyerInfo = userMap.get(o.user_id) || { name: `ผู้ซื้อ #${o.user_id || o.id}`, phone: "-" };
      const items = (o.order_items || []).map((item: any) => ({
        name: item.product_name || "ผลผลิตเกษตร",
        quantity: item.qty || 1,
        unit: "กก.",
        price: parseFloat(item.price || "0"),
      }));

      return {
        id: o.id + 1000,
        order_id: o.id,
        order_code: o.order_no || `#PT-26-${String(o.id).padStart(6, "0")}`,
        buyer_name: buyerInfo.name,
        buyer_phone: buyerInfo.phone,
        bank_name: o.payment_method === "promptpay" ? "PromptPay" : "กสิกรไทย",
        transfer_amount: orderAmount,
        order_amount: orderAmount,
        transfer_time: o.created_at ? new Date(o.created_at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) : "วันนี้",
        status: "pending",
        items: items.length > 0 ? items : [{ name: "ผลผลิตตามรายการสั่งซื้อ", quantity: 1, unit: "ชุด", price: orderAmount }],
      };
    });

    return { data: liveSlips, error: null };
  } catch (err: any) {
    console.error("Unexpected error fetching payment slips:", err);
    return { data: [], error: err.message || "Failed to load payment slips" };
  }
}


export async function confirmSlipPayment(
  orderId: number,
  amount: number
): Promise<{ success: boolean; error: string | null }> {
  try {
    const adminClient = createAdminClient();

    // Try confirm_payment RPC or direct update
    const { error: rpcError } = await adminClient.rpc("confirm_payment", {
      p_order_id: orderId,
      p_amount: amount,
      p_source: "admin_slip_verification",
      p_meta: { verified_by: "Admin", timestamp: new Date().toISOString() },
    });

    if (rpcError) {
      // Fallback direct order update
      await adminClient.from("orders").update({ status: "paid" }).eq("id", orderId);
    }

    revalidatePath("/slips");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to confirm payment" };
  }
}

export async function rejectSlipPayment(
  orderId: number,
  reason: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const adminClient = createAdminClient();

    await adminClient
      .from("orders")
      .update({ status: "cancelled", cancel_reason: reason })
      .eq("id", orderId);

    revalidatePath("/slips");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to reject slip" };
  }
}
