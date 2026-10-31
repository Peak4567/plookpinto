export type StoreOperatingStatus = "เปิดจำหน่าย" | "พักสวนชั่วคราว (รอฤดู)" | "ปิดปรับปรุง";

export interface FarmStore {
  id: number;
  name: string;
  initials: string;
  location: string;
  product_count: number;
  commission_rate: number;
  is_fair_trade?: boolean;
  certifications: string[];
  status: StoreOperatingStatus;
  avatar_bg: string;
  avatar_text: string;
}

export function formatCommissionBadge(rate: number, isFairTrade: boolean = false): string {
  if (isFairTrade) {
    return `${rate}% (Fair-trade)`;
  }
  return `${rate}%`;
}

export function filterFarmStores(
  stores: FarmStore[],
  query?: string,
  statusFilter?: string
): FarmStore[] {
  return stores.filter((s) => {
    if (query && query.trim()) {
      const q = query.toLowerCase().trim();
      const matchName = s.name.toLowerCase().includes(q);
      const matchLoc = s.location.toLowerCase().includes(q);
      if (!matchName && !matchLoc) return false;
    }

    if (statusFilter && statusFilter !== "all" && s.status !== statusFilter) {
      return false;
    }

    return true;
  });
}
