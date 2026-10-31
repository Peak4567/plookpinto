"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  type ColdChainShipment,
  type PayoutBatch,
  type FinancialSummary,
  calculateNetProfit,
} from "@/lib/finance/types";

export async function getFinancialSummary(): Promise<{
  data: FinancialSummary;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    // Query GMV from payments table
    const { data: dbPayments, error: paymentErr } = await supabase
      .from("payments")
      .select("amount, status");

    const gmv = (dbPayments || []).reduce(
      (sum, p) => sum + (parseFloat(p.amount || "0") || 0),
      0
    );

    const farmerPayouts = Math.round(gmv * 0.85);
    const coldChainCost = Math.round(gmv * 0.05);
    const packagingQcCost = Math.round(gmv * 0.015);
    const platformCommission = Math.round(gmv * 0.08);

    const summary: FinancialSummary = {
      gmv,
      farmer_payouts: farmerPayouts,
      cold_chain_cost: coldChainCost,
      packaging_qc_cost: packagingQcCost,
      platform_commission: platformCommission,
      commission_rate: "8%",
      net_profit: calculateNetProfit({
        gmv,
        farmer_payouts: farmerPayouts,
        cold_chain_cost: coldChainCost,
        packaging_qc_cost: packagingQcCost,
      }),
    };

    return { data: summary, error: paymentErr ? paymentErr.message : null };
  } catch (err: any) {
    return {
      data: {
        gmv: 0,
        farmer_payouts: 0,
        cold_chain_cost: 0,
        packaging_qc_cost: 0,
        platform_commission: 0,
        commission_rate: "8%",
        net_profit: 0,
      },
      error: err.message,
    };
  }
}

export async function getShipments(): Promise<{
  data: ColdChainShipment[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: dbLogs, error } = await supabase
      .from("shipment_cold_chain_logs")
      .select("*")
      .order("recorded_at", { ascending: false });

    if (error) {
      console.error("Failed to query shipment cold chain logs:", error.message);
      return { data: [], error: error.message };
    }

    const shipments: ColdChainShipment[] = (dbLogs || []).map((row: any) => ({
      id: row.logistics_code || `LOG-${String(row.id).slice(0, 4)}`,
      origin_farm: row.origin_name || "สวนเครือข่าย Pinto",
      destination: row.destination_hub || "คลัง KRI บางนา",
      vehicle_type: row.carrier_type || "Cold-chain 4°C",
      current_temp: row.sensor_temp ? parseFloat(row.sensor_temp) : null,
      status: (row.status as any) || "กำลังขนส่ง",
      waybill_number: row.waybill_number || "WB-26-000000",
    }));

    return { data: shipments, error: null };
  } catch (err: any) {
    console.error("Unexpected error fetching shipments:", err);
    return { data: [], error: err.message };
  }
}

export async function getPayoutBatches(): Promise<{
  data: PayoutBatch[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: dbPayouts, error } = await supabase
      .from("payouts")
      .select("*")
      .order("id", { ascending: false });

    if (error) {
      console.warn("Could not query payouts table:", error.message);
      return { data: [], error: error.message };
    }

    if (!dbPayouts || dbPayouts.length === 0) {
      return { data: [], error: null };
    }

    const batches: PayoutBatch[] = dbPayouts.map((p: any) => ({
      id: `#${p.id}`,
      cycle_name: `รอบ #${p.id} · ${p.created_at ? new Date(p.created_at).toLocaleDateString("th-TH") : "รอบล่าสุด"}`,
      farm_count: 1,
      total_amount: parseFloat(p.amount || "0") || 0,
      status: p.status === "completed" ? "โอนสำเร็จ" : "รออนุมัติ",
    }));

    return { data: batches, error: null };
  } catch (err: any) {
    return { data: [], error: err.message };
  }
}

export async function approvePayoutBatchAction(
  batchId: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const adminClient = createAdminClient();
    const numericId = parseInt(batchId.replace("#", ""), 10);

    if (numericId) {
      await adminClient
        .from("payouts")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", numericId);
    }

    revalidatePath("/reports");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to approve payout batch" };
  }
}

