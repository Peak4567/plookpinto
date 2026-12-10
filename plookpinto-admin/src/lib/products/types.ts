export type StandardCertification = "GAP" | "Organic" | "Q-Mark" | "PGS" | "Standard";

export type StorageCondition =
  | "Cold-Chain 2–4°C"
  | "Cold-Chain 2°C"
  | "Cold-Chain 6°C"
  | "Cold-Chain 10°C"
  | "Dry Storage"
  | "Ambient";

export type ProduceStockStatus = "Available" | "Pending QC" | "Low Stock";

export interface ProduceItem {
  id: number;
  name: string;
  sku: string;
  farm_name: string;
  category: string;
  certification: StandardCertification;
  price_per_kg: number;
  stock_quantity: number;
  stock_unit: "units" | "kg" | "tons";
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

export function calculateStockStatus(
  stock: number,
  kriMinStock: number = 20,
  isQcPending: boolean = false
): ProduceStockStatus {
  if (isQcPending) return "Pending QC";
  if (stock <= kriMinStock) return "Low Stock";
  return "Available";
}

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
    if (filters.query && filters.query.trim()) {
      const q = filters.query.toLowerCase().trim();
      const matchName = item.name.toLowerCase().includes(q);
      const matchSku = item.sku.toLowerCase().includes(q);
      const matchFarm = item.farm_name.toLowerCase().includes(q);
      if (!matchName && !matchSku && !matchFarm) return false;
    }

    if (filters.standard && filters.standard !== "all" && item.certification !== filters.standard) {
      return false;
    }
    if (filters.status && filters.status !== "all" && item.status !== filters.status) {
      return false;
    }
    if (filters.storage && filters.storage !== "all" && item.storage_condition !== filters.storage) {
      return false;
    }
    return true;
  });
}
