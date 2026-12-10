"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAdminDbClient } from "@/lib/supabase/admin";
import {
  type ProduceItem,
  type ProduceMetrics,
  calculateStockStatus,
} from "@/lib/products/types";

export async function getProduceCatalog(): Promise<{
  data: ProduceItem[];
  metrics: ProduceMetrics;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: dbProducts, error } = await supabase
      .from("products")
      .select("id, name, price, stock, status, added_by")
      .order("id", { ascending: false });

    if (error) {
      return {
        data: [],
        metrics: {
          totalCount: 0,
          organicGapCount: 0,
          organicPercent: 0,
          coldChainStockTons: 0,
          lowStockCount: 0,
        },
        error: error.message,
      };
    }

    const liveItems: ProduceItem[] = (dbProducts || []).map((p, idx) => {
      const stockNum = typeof p.stock === "number" ? p.stock : parseInt(p.stock || "0", 10);
      const priceNum = typeof p.price === "number" ? p.price : parseFloat(p.price || "0");
      const isPending = p.status === "รออนุมัติ" || p.status === "pending";
      const status = calculateStockStatus(stockNum, 10, isPending);

      return {
        id: p.id,
        name: p.name,
        sku: `SKU-${String(p.id).padStart(4, "0")}`,
        farm_name: p.added_by ? `@${p.added_by}` : "PlookPinto Farm",
        category: idx % 2 === 0 ? "Fresh Fruits" : "Organic Vegetables",
        certification: idx % 3 === 0 ? "Organic" : idx % 2 === 0 ? "GAP" : "Q-Mark",
        price_per_kg: priceNum || 0,
        stock_quantity: stockNum,
        stock_unit: "units",
        storage_condition: idx % 2 === 0 ? "Cold-Chain 2–4°C" : "Cold-Chain 10°C",
        status,
      };
    });

    const totalCount = liveItems.length;
    const organicGapCount = liveItems.filter(
      (i) => i.certification === "Organic" || i.certification === "GAP"
    ).length;
    const organicPercent =
      totalCount > 0 ? Number(((organicGapCount / totalCount) * 100).toFixed(1)) : 0;
    const coldChainStockTons = Number(
      (liveItems.reduce((acc, curr) => acc + (curr.stock_quantity || 0), 0) / 1000).toFixed(2)
    );
    const lowStockCount = liveItems.filter((i) => i.status === "Low Stock").length;

    return {
      data: liveItems,
      metrics: {
        totalCount,
        organicGapCount,
        organicPercent,
        coldChainStockTons,
        lowStockCount,
      },
      error: null,
    };
  } catch (err: any) {
    return {
      data: [],
      metrics: {
        totalCount: 0,
        organicGapCount: 0,
        organicPercent: 0,
        coldChainStockTons: 0,
        lowStockCount: 0,
      },
      error: err?.message || "Failed to load produce catalog",
    };
  }
}

export async function updateProductStatusAction(
  productId: number,
  approve: boolean
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();
    const { error } = await db
      .from("products")
      .update({ status: approve ? "อนุมัติ" : "รออนุมัติ" })
      .eq("id", productId);
    if (error) return { success: false, error: error.message };
    revalidatePath("/products");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update product status" };
  }
}
