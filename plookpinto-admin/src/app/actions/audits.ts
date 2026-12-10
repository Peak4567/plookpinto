"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAdminDbClient } from "@/lib/supabase/admin";
import { type StoreAuditRequest, validateRejectionReason } from "@/lib/audits/types";

export async function getStoreAuditRequests(): Promise<{
  data: StoreAuditRequest[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: dbShops, error } = await supabase
      .from("shops")
      .select("id, shop_name, status, user_id, reason, address, category, created_at")
      .eq("status", "pending")
      .order("id", { ascending: false });

    if (error) {
      return { data: [], error: error.message };
    }

    if (!dbShops || dbShops.length === 0) {
      return { data: [], error: null };
    }

    const userIds = dbShops.map((s) => s.user_id).filter(Boolean);
    const { data: dbUsers } = await supabase
      .from("users")
      .select("id, first_name, last_name, username")
      .in("id", userIds);

    const userMap = new Map<number, string>();
    (dbUsers || []).forEach((u) => {
      const name = u.first_name ? `${u.first_name} ${u.last_name || ""}`.trim() : u.username;
      userMap.set(u.id, name);
    });

    const liveAudits: StoreAuditRequest[] = dbShops.map((s, idx) => ({
      id: s.id,
      shop_id: s.id,
      farm_name: s.shop_name,
      owner_name: userMap.get(s.user_id) || `Farmer #${s.user_id}`,
      location: s.address || "School Farm Network",
      request_type: s.category || (idx % 2 === 0 ? "GAP Standard" : "Organic Certified"),
      badge_color:
        idx % 2 === 0
          ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
          : "bg-[#CCFBF1] text-[#0F766E] border-[#99F6E4]",
      cert_number: `PP-SHOP-2026-${String(s.id).padStart(4, "0")}`,
      issuing_body: "PlookPinto Quality Board",
      submitted_date: s.created_at
        ? new Date(s.created_at).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : "Today",
      status: "pending",
    }));

    return { data: liveAudits, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load Shop Review queue" };
  }
}

export async function reviewStoreAudit(
  shopId: number,
  decision: "approve" | "reject",
  reason?: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    if (decision === "reject") {
      const validation = validateRejectionReason(reason);
      if (!validation.valid) {
        return { success: false, error: validation.error || "Please provide a rejection reason" };
      }
    }

    const db = await getAdminDbClient();
    const nextStatus = decision === "approve" ? "approved" : "rejected";
    const { error: updateError } = await db
      .from("shops")
      .update({
        status: nextStatus,
        reason: decision === "reject" ? reason : null,
      })
      .eq("id", shopId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/stores/audits");
    revalidatePath("/stores");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to review shop application" };
  }
}
