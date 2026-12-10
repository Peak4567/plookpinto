export type ShipmentStatus =
  | "In Transit"
  | "Delivered"
  | "Over Temp"
  | "Awaiting Pickup";

export interface ColdChainShipment {
  id: string;
  origin_farm: string;
  destination: string;
  vehicle_type: string;
  current_temp: number | null;
  status: ShipmentStatus;
  waybill_number: string;
}

export interface PayoutBatch {
  id: string;
  cycle_name: string;
  farm_count: number;
  total_amount: number;
  status: "Pending Approval" | "Completed";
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
  lines.push(`Gross Merchandise Value (GMV),${summary.gmv}`);
  lines.push(`Farmer Payouts,${summary.farmer_payouts}`);
  lines.push(`Cold-Chain Logistics Cost,${summary.cold_chain_cost}`);
  lines.push(`Packaging & QC Cost,${summary.packaging_qc_cost}`);
  lines.push(`Net Platform Profit,${summary.net_profit}`);
  lines.push("");
  lines.push("Payout Cycle,Farms,Total Amount (THB),Status");
  for (const b of batches) {
    lines.push(`"${b.cycle_name}",${b.farm_count},${b.total_amount},${b.status}`);
  }
  return lines.join("\n");
}
