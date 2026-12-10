"use server";

import { createClient } from "@/lib/supabase/server";
import {
  type DashboardOverviewStats,
  type ChartTimeframe,
  type ProduceTonnagePoint,
  type MultiTimeframeChartData,
} from "@/lib/dashboard/types";
import { aggregateOrderItemsToMultiTimeframe } from "@/lib/dashboard/aggregation";

export type {
  DashboardOverviewStats,
  ChartTimeframe,
  ProduceTonnagePoint,
  MultiTimeframeChartData,
};

export async function getDashboardOverviewStats(): Promise<{
  data: DashboardOverviewStats;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const [
      { count: usersCount },
      { count: shopsCount },
      { data: productsData },
      { data: ordersData },
      { data: itemsData },
      { data: logsData },
    ] = await Promise.all([
      supabase.from("users").select("*", { count: "exact", head: true }),
      supabase.from("shops").select("*", { count: "exact", head: true }),
      supabase
        .from("products")
        .select("id, name, stock, status, added_by, created_at")
        .order("id", { ascending: false })
        .limit(10),
      supabase.from("orders").select("id, total_amount, status, created_at"),
      supabase.from("order_items").select("id, order_id, qty, product_name"),
      supabase
        .from("shipment_cold_chain_logs")
        .select("*")
        .order("recorded_at", { ascending: false })
        .limit(8),
    ]);

    const liveGmv = (ordersData || []).reduce(
      (sum, ord) => sum + (Number(ord.total_amount) || 0),
      0
    );
    const gmvDisplay = `฿${liveGmv.toLocaleString("en-US")}`;

    const activeFarmCount = shopsCount ?? 0;
    const farmsDisplay = `${activeFarmCount} Farms`;

    const totalStock = (productsData || []).reduce(
      (acc, p) => acc + (Number(p.stock) || 0),
      0
    );
    const tonnageDisplay = `${totalStock.toLocaleString("en-US")} Units`;

    let qcRate = 100;
    if (logsData && logsData.length > 0) {
      const passLogs = logsData.filter(
        (l) => l.status !== "อุณหภูมิเกินเกณฑ์" && l.status !== "Over Temp"
      );
      qcRate = Math.round((passLogs.length / logsData.length) * 1000) / 10;
    }
    const qcDisplay = `${qcRate}%`;

    const orderMap = new Map((ordersData || []).map((o) => [o.id, o]));
    const itemsForAggregation = (itemsData || []).map((item) => {
      const parentOrder = orderMap.get(item.order_id);
      return {
        id: item.id,
        qty: item.qty,
        product_name: item.product_name,
        orders: parentOrder
          ? {
              created_at: parentOrder.created_at,
              status: parentOrder.status,
            }
          : null,
      };
    });
    const liveChartData = aggregateOrderItemsToMultiTimeframe(itemsForAggregation);

    // Build live feed from real Supabase cold-chain logs or live products
    const feedFromLogs = (logsData || []).slice(0, 6).map((log: any) => {
      const isOverTemp =
        log.status === "อุณหภูมิเกินเกณฑ์" ||
        (typeof log.sensor_temp === "number" &&
          typeof log.target_temp_max === "number" &&
          log.sensor_temp > log.target_temp_max);
      return {
        id: log.logistics_code || `LOG-${String(log.id).slice(0, 4)}`,
        name: log.waybill_number ? `Shipment ${log.waybill_number}` : "Cold-Chain Shipment",
        weight: log.carrier_type || "Cold-Chain",
        farm: log.origin_name || "PlookPinto Network",
        temp: log.sensor_temp != null ? `${log.sensor_temp}°C` : "4°C",
        tempTag: (isOverTemp ? "warning" : "optimal") as "optimal" | "warning",
        status: isOverTemp ? "Temperature Alert" : "Passed QC",
        statusType: (isOverTemp ? "pending" : "pass") as "pass" | "pending",
        arrival: log.recorded_at
          ? new Date(log.recorded_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })
          : "Live",
      };
    });

    const feedFromProducts = (productsData || []).slice(0, 6).map((p: any) => {
      const isPending = p.status === "รออนุมัติ" || p.status === "pending";
      return {
        id: `PRD-${String(p.id).padStart(4, "0")}`,
        name: p.name || `Product #${p.id}`,
        weight: `${Number(p.stock || 0)} units`,
        farm: p.added_by ? `@${p.added_by}` : "PlookPinto Farm",
        temp: "4°C",
        tempTag: "optimal" as const,
        status: isPending ? "Pending Review" : "Approved",
        statusType: (isPending ? "pending" : "pass") as "pass" | "pending",
        arrival: p.created_at
          ? new Date(p.created_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })
          : "Live",
      };
    });

    const feed = feedFromLogs.length > 0 ? feedFromLogs : feedFromProducts;

    return {
      data: {
        gmvRevenue: gmvDisplay,
        gmvDelta: `${(ordersData || []).length} orders`,
        inboundTonnage: tonnageDisplay,
        tonnageDelta: `${(productsData || []).length} SKUs`,
        activeFarms: farmsDisplay,
        farmsDelta: `${usersCount ?? 0} users`,
        qcPassRate: qcDisplay,
        qcDelta: "Live QC",
        chartData: liveChartData,
        inboundFeed: feed,
      },
      error: null,
    };
  } catch (err: any) {
    return {
      data: {
        gmvRevenue: "฿0",
        gmvDelta: "0 orders",
        inboundTonnage: "0 Units",
        tonnageDelta: "0 SKUs",
        activeFarms: "0 Farms",
        farmsDelta: "0 users",
        qcPassRate: "0%",
        qcDelta: "Offline",
        chartData: aggregateOrderItemsToMultiTimeframe([]),
        inboundFeed: [],
      },
      error: err?.message || "Failed to load overview metrics",
    };
  }
}
