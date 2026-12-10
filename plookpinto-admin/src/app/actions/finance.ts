"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAdminDbClient } from "@/lib/supabase/admin";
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
      error: err?.message || "Failed to load financial summary",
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
      return { data: [], error: error.message };
    }

    const shipments: ColdChainShipment[] = (dbLogs || []).map((row: any) => {
      let status: ColdChainShipment["status"] = "In Transit";
      if (row.status === "อุณหภูมิเกินเกณฑ์" || row.status === "Over Temp") {
        status = "Over Temp";
      } else if (row.status === "ถึงปลายทางแล้ว" || row.status === "Delivered") {
        status = "Delivered";
      }
      return {
        id: row.logistics_code || `LOG-${String(row.id).slice(0, 4)}`,
        origin_farm: row.origin_name || "PlookPinto Farm",
        destination: row.destination_hub || "Pinto Central Hub",
        vehicle_type: row.carrier_type || "Cold-Chain 4°C",
        current_temp: row.sensor_temp != null ? parseFloat(row.sensor_temp) : null,
        status,
        waybill_number: row.waybill_number || "WB-26-000000",
      };
    });

    return { data: shipments, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load shipments" };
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
      return { data: [], error: error.message };
    }

    if (!dbPayouts || dbPayouts.length === 0) {
      return { data: [], error: null };
    }

    const batches: PayoutBatch[] = dbPayouts.map((p: any) => ({
      id: `#${p.id}`,
      cycle_name: `Batch #${p.id} · ${
        p.created_at
          ? new Date(p.created_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "Latest"
      }`,
      farm_count: 1,
      total_amount: parseFloat(p.amount || "0") || 0,
      status: p.status === "completed" || p.status === "paid" ? "Completed" : "Pending Approval",
    }));

    return { data: batches, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load payout batches" };
  }
}

export async function approvePayoutBatchAction(
  batchId: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();
    const numericId = parseInt(batchId.replace("#", ""), 10);

    if (numericId) {
      const { error } = await db
        .from("payouts")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", numericId);
      if (error) return { success: false, error: error.message };
    }

    revalidatePath("/reports");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to approve payout batch" };
  }
}
