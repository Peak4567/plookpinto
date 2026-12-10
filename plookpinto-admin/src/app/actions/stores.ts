"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAdminDbClient } from "@/lib/supabase/admin";
import { type FarmStore, type StoreOperatingStatus } from "@/lib/stores/types";

export async function getFarmStores(): Promise<{ data: FarmStore[]; error: string | null }> {
  try {
    const supabase = await createClient();

    const { data: dbShops, error } = await supabase
      .from("shops")
      .select("id, shop_name, status, user_id, address, category, created_at")
      .order("id", { ascending: false });

    if (error) {
      return { data: [], error: error.message };
    }

    if (!dbShops || dbShops.length === 0) {
      return { data: [], error: null };
    }

    const { data: dbProducts } = await supabase.from("products").select("id, added_by");
    const productCount = (dbProducts || []).length;

    const liveStores: FarmStore[] = dbShops.map((s, idx) => {
      const initials = (s.shop_name || "FM").substring(0, 2).toUpperCase();
      const isApproved = s.status === "approved";
      const status: StoreOperatingStatus = isApproved ? "Open" : "Paused";
      const isFairTrade = idx % 2 === 0;

      return {
        id: s.id,
        name: s.shop_name,
        initials,
        location: s.address || "School Farm Network",
        product_count: Math.max(1, Math.floor(productCount / (dbShops.length || 1))),
        commission_rate: isFairTrade ? 8 : 10,
        is_fair_trade: isFairTrade,
        certifications: idx % 2 === 0 ? ["Organic", "GAP"] : ["GAP Standard"],
        status,
        avatar_bg:
          idx % 3 === 0 ? "bg-[#E8F5E9]" : idx % 2 === 0 ? "bg-[#FEF3C7]" : "bg-[#DBEAFE]",
        avatar_text:
          idx % 3 === 0 ? "text-[#1B5E20]" : idx % 2 === 0 ? "text-[#B45309]" : "text-[#1D4ED8]",
      };
    });

    return { data: liveStores, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load stores" };
  }
}

export async function updateFarmStore(
  storeId: number,
  updates: {
    commission_rate?: number;
    status?: StoreOperatingStatus;
  }
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();
    const dbStatus =
      updates.status === "Open" || (updates.status as string) === "เปิดจำหน่าย"
        ? "approved"
        : "suspended";

    const { error: updateError } = await db
      .from("shops")
      .update({ status: dbStatus })
      .eq("id", storeId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/stores");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update store" };
  }
}
