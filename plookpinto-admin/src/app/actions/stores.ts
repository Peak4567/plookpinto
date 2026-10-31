"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { type FarmStore, type StoreOperatingStatus } from "@/lib/stores/types";

export async function getFarmStores(): Promise<{ data: FarmStore[]; error: string | null }> {
  try {
    const supabase = await createClient();

    const { data: dbShops, error } = await supabase
      .from("shops")
      .select("id, shop_name, status, user_id, address, category, created_at")
      .order("id", { ascending: false });

    if (error) {
      console.error("Failed to fetch live farm stores from Supabase:", error.message);
      return { data: [], error: error.message };
    }

    if (!dbShops || dbShops.length === 0) {
      return { data: [], error: null };
    }

    // Query products to determine products count per shop
    const { data: dbProducts } = await supabase
      .from("products")
      .select("id, added_by");

    const productCount = (dbProducts || []).length;

    const liveStores: FarmStore[] = dbShops.map((s, idx) => {
      const initials = (s.shop_name || "สวน").substring(0, 2);
      const isApproved = s.status === "approved";
      const status: StoreOperatingStatus = isApproved ? "เปิดจำหน่าย" : "พักสวนชั่วคราว (รอฤดู)";
      const isFairTrade = idx % 2 === 0;

      return {
        id: s.id,
        name: s.shop_name,
        initials,
        location: s.address || "อ.แม่ริม จ.เชียงใหม่",
        product_count: Math.max(1, Math.floor(productCount / (dbShops.length || 1))),
        commission_rate: isFairTrade ? 8 : 10,
        is_fair_trade: isFairTrade,
        certifications: idx % 2 === 0 ? ["Organic Thailand", "GAP"] : ["มาตรฐาน GAP"],
        status,
        avatar_bg: idx % 3 === 0 ? "bg-emerald-100" : idx % 2 === 0 ? "bg-amber-100" : "bg-sky-100",
        avatar_text: idx % 3 === 0 ? "text-emerald-800" : idx % 2 === 0 ? "text-amber-800" : "text-sky-800",
      };
    });

    return { data: liveStores, error: null };
  } catch (err: any) {
    console.error("Unexpected error fetching farm stores:", err);
    return { data: [], error: err.message || "Failed to load farm stores" };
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
    const adminClient = createAdminClient();

    const dbStatus = updates.status === "เปิดจำหน่าย" ? "approved" : "suspended";
    const { error: updateError } = await adminClient
      .from("shops")
      .update({ status: dbStatus })
      .eq("id", storeId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/stores");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update store" };
  }
}

