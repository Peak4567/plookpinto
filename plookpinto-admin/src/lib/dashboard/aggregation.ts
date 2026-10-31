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
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
] as const;

/**
 * Classifies produce items into "organic" or "seasonal" based on naming keywords.
 */
export function classifyProduceType(productName: string): "organic" | "seasonal" {
  if (!productName) return "seasonal";
  const normalized = productName.toLowerCase();
  const isOrganic = /ออร์แกนิก|อินทรีย์|gap|ปลอดสาร|ไฮโดรโปนิกส์|organic/.test(normalized);
  return isOrganic ? "organic" : "seasonal";
}

/**
 * Creates 7 continuous rolling weekly buckets initialized with zero tonnage.
 * Bucket 7 represents the latest week (current week).
 */
export function createSparseWeeklyBuckets(): ProduceTonnagePoint[] {
  const buckets: ProduceTonnagePoint[] = [];
  for (let i = 1; i <= 7; i++) {
    const label = `สัปดาห์ ${i}`;
    buckets.push({
      period: label,
      week: label,
      organic: 0,
      seasonal: 0,
    });
  }
  return buckets;
}

/**
 * Creates 12 calendar monthly buckets (ม.ค. - ธ.ค.) initialized with zero tonnage.
 */
export function createSparseMonthlyBuckets(): ProduceTonnagePoint[] {
  return THAI_MONTH_NAMES.map((name) => ({
    period: name,
    week: name,
    organic: 0,
    seasonal: 0,
  }));
}

/**
 * Creates 5 consecutive yearly buckets ending in the reference year initialized with zero tonnage.
 */
export function createSparseYearlyBuckets(referenceYear: number = 2026): ProduceTonnagePoint[] {
  const buckets: ProduceTonnagePoint[] = [];
  const startYear = referenceYear - 4; // e.g. 2022 to 2026
  for (let yr = startYear; yr <= referenceYear; yr++) {
    const label = String(yr);
    buckets.push({
      period: label,
      week: label,
      organic: 0,
      seasonal: 0,
    });
  }
  return buckets;
}

/**
 * Aggregates live order items into multi-timeframe buckets (weekly, monthly, yearly)
 * with sparse zero-padding for periods without transactions.
 */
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
    // Exclude cancelled orders
    if (item.orders?.status === "cancelled") {
      continue;
    }

    const dateStr = item.order_created_at || item.orders?.created_at;
    if (!dateStr) continue;

    const orderDate = new Date(dateStr);
    if (isNaN(orderDate.getTime())) continue;

    const category = classifyProduceType(item.product_name);
    // Convert units (kg) to metric tons (qty / 1000)
    const tonnage = (Number(item.qty) || 0) / 1000;
    if (tonnage <= 0) continue;

    // 1. Weekly Bucket Mapping (Rolling 7 weeks: index 6 = week 7 [latest], index 0 = week 1 [oldest])
    const diffMs = refTime - orderDate.getTime();
    if (diffMs >= 0 && diffMs < 7 * ONE_WEEK_MS) {
      const weeksAgo = Math.floor(diffMs / ONE_WEEK_MS); // 0 (current) to 6 (oldest)
      const weeklyIndex = 6 - weeksAgo; // 6 -> week 7, 0 -> week 1
      if (weeklyIndex >= 0 && weeklyIndex < 7) {
        weekly[weeklyIndex][category] += tonnage;
      }
    }

    // 2. Monthly Bucket Mapping (current reference year, months 0 - 11)
    if (orderDate.getFullYear() === refYear) {
      const monthIndex = orderDate.getMonth();
      if (monthIndex >= 0 && monthIndex < 12) {
        monthly[monthIndex][category] += tonnage;
      }
    }

    // 3. Yearly Bucket Mapping (5-year window: refYear - 4 to refYear)
    const itemYear = orderDate.getFullYear();
    const yearIndex = yearly.findIndex((b) => b.period === String(itemYear));
    if (yearIndex !== -1) {
      yearly[yearIndex][category] += tonnage;
    }
  }

  // Clean rounding to 3 decimal places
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
