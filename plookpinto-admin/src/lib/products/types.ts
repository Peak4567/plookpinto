export type StandardCertification = "GAP" | "Organic" | "Q-Mark" | "PGS" | "มาตรฐานทั่วไป";

export type StorageCondition = "ห้องเย็น 2-4°C" | "ห้องเย็น 2°C" | "ห้องเย็น 6°C" | "ห้องเย็น 10°C" | "คลังแห้ง" | "อุณหภูมิห้อง";

export type ProduceStockStatus = "พร้อมจำหน่าย" | "รอตรวจสอบคุณภาพ" | "สต็อกใกล้หมด";

export interface ProduceItem {
  id: number;
  name: string;
  sku: string;
  farm_name: string;
  category: string;
  certification: StandardCertification;
  price_per_kg: number;
  stock_quantity: number;
  stock_unit: "กก." | "ตัน";
  storage_condition: StorageCondition;
  status: ProduceStockStatus;
}

export interface ProduceMetrics {
  totalCount: number;
  organicGapCount: number;
  organicPercent: number;
  coldChainStockTons: number;
  lowStockCount: number;
}

/**
 * Calculates stock status based on inventory level and KRI threshold
 */
export function calculateStockStatus(
  stock: number, 
  kriMinStock: number = 20, 
  isQcPending: boolean = false
): ProduceStockStatus {
  if (isQcPending) return "รอตรวจสอบคุณภาพ";
  if (stock <= kriMinStock) return "สต็อกใกล้หมด";
  return "พร้อมจำหน่าย";
}

/**
 * Filters produce items by multiple criteria (search query, standard, status, storage)
 */
export function filterProduceItems(
  items: ProduceItem[],
  filters: {
    query?: string;
    standard?: string;
    status?: string;
    storage?: string;
  }
): ProduceItem[] {
  return items.filter((item) => {
    // Search query match
    if (filters.query && filters.query.trim()) {
      const q = filters.query.toLowerCase().trim();
      const matchName = item.name.toLowerCase().includes(q);
      const matchSku = item.sku.toLowerCase().includes(q);
      const matchFarm = item.farm_name.toLowerCase().includes(q);
      if (!matchName && !matchSku && !matchFarm) return false;
    }

    // Standard filter
    if (filters.standard && filters.standard !== "all" && item.certification !== filters.standard) {
      return false;
    }

    // Status filter
    if (filters.status && filters.status !== "all" && item.status !== filters.status) {
      return false;
    }

    // Storage filter
    if (filters.storage && filters.storage !== "all" && item.storage_condition !== filters.storage) {
      return false;
    }

    return true;
  });
}
