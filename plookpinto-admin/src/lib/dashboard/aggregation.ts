import {
  type ProduceTonnagePoint,
  type MultiTimeframeChartData,
} from "./types.ts";

export interface OrderItemInput {
  id?: number | string;
  qty: number;
  product_name: string;
  order_created_at?: string | null;
  orders?: {
    created_at?: string | null;
    status?: string | null;
  } | null;
}

export const THAI_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function classifyProduceType(productName: string): "organic" | "seasonal" {
  if (!productName) return "seasonal";
  const normalized = productName.toLowerCase();
  const isOrganic = /ออร์แกนิก|อินทรีย์|gap|ปลอดสาร|ไฮโดรโปนิกส์|organic/.test(normalized);
  return isOrganic ? "organic" : "seasonal";
}

export function createSparseWeeklyBuckets(): ProduceTonnagePoint[] {
  const buckets: ProduceTonnagePoint[] = [];
  for (let i = 1; i <= 7; i++) {
    const label = `Wk ${i}`;
    buckets.push({ period: label, week: label, organic: 0, seasonal: 0 });
  }
  return buckets;
}

export function createSparseMonthlyBuckets(): ProduceTonnagePoint[] {
  return THAI_MONTH_NAMES.map((name) => ({
    period: name,
    week: name,
    organic: 0,
    seasonal: 0,
  }));
}

export function createSparseYearlyBuckets(referenceYear: number = 2026): ProduceTonnagePoint[] {
  const buckets: ProduceTonnagePoint[] = [];
  const startYear = referenceYear - 4;
  for (let yr = startYear; yr <= referenceYear; yr++) {
    const label = String(yr);
    buckets.push({ period: label, week: label, organic: 0, seasonal: 0 });
  }
  return buckets;
}

export function aggregateOrderItemsToMultiTimeframe(
  items: OrderItemInput[],
  referenceDate: Date = new Date()
): MultiTimeframeChartData {
  const weekly = createSparseWeeklyBuckets();
  const monthly = createSparseMonthlyBuckets();
  const refYear = referenceDate.getFullYear();
  const yearly = createSparseYearlyBuckets(refYear);

  if (!items || items.length === 0) {
    return { weekly, monthly, yearly };
  }

  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const ONE_WEEK_MS = 7 * ONE_DAY_MS;
  const refTime = referenceDate.getTime();

  for (const item of items) {
    if (item.orders?.status === "cancelled") continue;

    const dateStr = item.order_created_at || item.orders?.created_at;
    if (!dateStr) continue;

    const orderDate = new Date(dateStr);
    if (isNaN(orderDate.getTime())) continue;

    const category = classifyProduceType(item.product_name);
    const tonnage = (Number(item.qty) || 0) / 1000;
    if (tonnage <= 0) continue;

    const diffMs = refTime - orderDate.getTime();
    if (diffMs >= 0 && diffMs < 7 * ONE_WEEK_MS) {
      const weeksAgo = Math.floor(diffMs / ONE_WEEK_MS);
      const weeklyIndex = 6 - weeksAgo;
      if (weeklyIndex >= 0 && weeklyIndex < 7) {
        weekly[weeklyIndex][category] += tonnage;
      }
    }

    if (orderDate.getFullYear() === refYear) {
      const monthIndex = orderDate.getMonth();
      if (monthIndex >= 0 && monthIndex < 12) {
        monthly[monthIndex][category] += tonnage;
      }
    }

    const itemYear = orderDate.getFullYear();
    const yearIndex = yearly.findIndex((b) => b.period === String(itemYear));
    if (yearIndex !== -1) {
      yearly[yearIndex][category] += tonnage;
    }
  }

  const roundBuckets = (list: ProduceTonnagePoint[]) => {
    for (const pt of list) {
      pt.organic = Math.round(pt.organic * 1000) / 1000;
      pt.seasonal = Math.round(pt.seasonal * 1000) / 1000;
    }
  };

  roundBuckets(weekly);
  roundBuckets(monthly);
  roundBuckets(yearly);

  return { weekly, monthly, yearly };
}
