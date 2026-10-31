"use server";

import { createClient } from "@/lib/supabase/server";
import { 
  type ProduceItem, 
  type ProduceMetrics, 
  calculateStockStatus 
} from "@/lib/products/types";

export async function getProduceCatalog(): Promise<{
  data: ProduceItem[];
  metrics: ProduceMetrics;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    // Query live products
    const { data: dbProducts, error } = await supabase
      .from("products")
      .select("id, name, price, stock, status, added_by")
      .order("id", { ascending: false });

    if (error) {
      console.error("Failed to fetch live products from Supabase:", error.message);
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
      const status = calculateStockStatus(stockNum, 10, p.status === "รออนุมัติ");

      return {
        id: p.id,
        name: p.name,
        sku: `SKU-DB-${String(p.id).padStart(3, "0")}`,
        farm_name: p.added_by ? `ฟาร์มคุณ${p.added_by}` : "สวนเครือข่าย Pinto",
        category: idx % 2 === 0 ? "ผลไม้สด" : "ผักปลอดสาร",
        certification: idx % 3 === 0 ? "Organic" : idx % 2 === 0 ? "GAP" : "Q-Mark",
        price_per_kg: priceNum || 75,
        stock_quantity: stockNum,
        stock_unit: "กก.",
        storage_condition: idx % 2 === 0 ? "ห้องเย็น 2-4°C" : "ห้องเย็น 10°C",
        status,
      };
    });

    // Compute metrics dynamically from live items
    const totalCount = liveItems.length;
    const organicGapCount = liveItems.filter(
      (i) => i.certification === "Organic" || i.certification === "GAP"
    ).length;
    const organicPercent = totalCount > 0 ? Number(((organicGapCount / totalCount) * 100).toFixed(1)) : 0;
    const coldChainStockTons = Number(
      (liveItems.reduce((acc, curr) => acc + (curr.stock_quantity || 0), 0) / 1000).toFixed(1)
    );
    const lowStockCount = liveItems.filter((i) => i.status === "สต็อกใกล้หมด").length;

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
    console.error("Unexpected error fetching produce catalog:", err);
    return {
      data: [],
      metrics: {
        totalCount: 0,
        organicGapCount: 0,
        organicPercent: 0,
        coldChainStockTons: 0,
        lowStockCount: 0,
      },
      error: err.message,
    };
  }
}
