export type ShipmentStatus =
  | "กำลังขนส่ง"
  | "ส่งถึงแล้ว"
  | "อุณหภูมิเกินเกณฑ์"
  | "รอรับสินค้า";

export interface ColdChainShipment {
  id: string; // e.g. "LOG-8821"
  origin_farm: string;
  destination: string;
  vehicle_type: string; // "Cold-chain 4°C", "Cold-chain 10°C", "Kerry Express", "Cold-chain 13°C"
  current_temp: number | null; // null for ambient Kerry
  status: ShipmentStatus;
  waybill_number: string;
}

export interface PayoutBatch {
  id: string; // "#44"
  cycle_name: string; // "รอบ #44 · 30 ต.ค. 2026"
  farm_count: number;
  total_amount: number;
  status: "รออนุมัติ" | "โอนสำเร็จ";
}

export interface FinancialSummary {
  gmv: number;
  farmer_payouts: number;
  cold_chain_cost: number;
  packaging_qc_cost: number;
  platform_commission: number;
  commission_rate: string;
  net_profit: number;
}

export function isTemperatureBreached(
  vehicleType: string,
  temp: number | null
): boolean {
  if (temp === null) return false;
  if (vehicleType.includes("4°C") && (temp < 1.0 || temp > 5.0)) return true;
  if (vehicleType.includes("10°C") && (temp < 8.0 || temp > 12.0)) return true;
  if (vehicleType.includes("13°C") && (temp < 10.0 || temp > 15.0)) return true;
  return false;
}

export function calculateNetProfit(summary: {
  gmv: number;
  farmer_payouts: number;
  cold_chain_cost: number;
  packaging_qc_cost: number;
}): number {
  return (
    summary.gmv -
    summary.farmer_payouts -
    summary.cold_chain_cost -
    summary.packaging_qc_cost
  );
}

export function generateAccountingCsv(
  summary: FinancialSummary,
  batches: PayoutBatch[]
): string {
  const lines: string[] = [];
  lines.push("Pinto Agri-Hub Accounting Summary");
  lines.push(`ยอดขายรวม (GMV),${summary.gmv}`);
  lines.push(`จ่ายเกษตรกร,${summary.farmer_payouts}`);
  lines.push(`ค่าขนส่งรถเย็น,${summary.cold_chain_cost}`);
  lines.push(`ค่าบรรจุภัณฑ์ & QC,${summary.packaging_qc_cost}`);
  lines.push(`กำไรสุทธิ,${summary.net_profit}`);
  lines.push("");
  lines.push("รอบการจ่ายเงิน,จำนวนฟาร์ม,ยอดโอน (บาท),สถานะ");
  for (const b of batches) {
    lines.push(`"${b.cycle_name}",${b.farm_count},${b.total_amount},${b.status}`);
  }
  return lines.join("\n");
}
