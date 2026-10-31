"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { type StoreAuditRequest, validateRejectionReason } from "@/lib/audits/types";

export async function getStoreAuditRequests(): Promise<{
  data: StoreAuditRequest[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    // 1. Query pending shops from database
    const { data: dbShops, error } = await supabase
      .from("shops")
      .select("id, shop_name, status, user_id, reason, address, category, created_at")
      .eq("status", "pending")
      .order("id", { ascending: false });

    if (error) {
      console.error("Failed to fetch pending store audits from Supabase:", error.message);
      return { data: [], error: error.message };
    }

    if (!dbShops || dbShops.length === 0) {
      return { data: [], error: null };
    }

    // 2. Query users for owner information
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
      owner_name: userMap.get(s.user_id) || `เกษตรกรสมาชิก #${s.user_id}`,
      location: s.address || "ภาคเหนือ ประเทศไทย",
      request_type: idx % 2 === 0 ? "มาตรฐาน GAP มกษ. 9001" : "Organic Thailand",
      badge_color: idx % 2 === 0 ? "bg-emerald-50 text-emerald-700 border-emerald-300" : "bg-teal-50 text-teal-700 border-teal-300",
      cert_number: `TH-AGRI-2026-${String(s.id).padStart(4, "0")}`,
      issuing_body: "กรมวิชาการเกษตร",
      submitted_date: s.created_at ? new Date(s.created_at).toLocaleDateString("th-TH") : "วันนี้",
      status: "pending",
    }));

    return { data: liveAudits, error: null };
  } catch (err: any) {
    console.error("Unexpected error fetching store audit requests:", err);
    return { data: [], error: err.message || "Failed to load store audit requests" };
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
        return { success: false, error: validation.error || "กรุณาระบุเหตุผลในการปฏิเสธ" };
      }
    }

    const adminClient = createAdminClient();

    // Update status in public.shops
    const nextStatus = decision === "approve" ? "approved" : "rejected";
    const { error: updateError } = await adminClient
      .from("shops")
      .update({
        status: nextStatus,
        reason: decision === "reject" ? reason : null,
      })
      .eq("id", shopId);

    if (updateError) {
      console.warn("Direct update fallback note:", updateError.message);
      return { success: false, error: updateError.message };
    }

    revalidatePath("/stores/audits");
    revalidatePath("/stores");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to review store application" };
  }
}

