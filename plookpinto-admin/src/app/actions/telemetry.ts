"use server";

import { createClient } from "@/lib/supabase/server";

export interface SidebarTelemetryBadges {
  pendingAudits: number;
  pendingSlips: number;
  openIssues: number;
}

export interface HeaderNotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  href: string;
  type: "critical" | "warning" | "info";
  unread: boolean;
}

export async function getSidebarTelemetryBadges(): Promise<{
  data: SidebarTelemetryBadges;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const [
      { count: pendingAuditsCount },
      { count: pendingSlipsCount },
      { count: openIssuesCount },
    ] = await Promise.all([
      supabase.from("shops").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase
        .from("orders")
        .select("*", { count: "exact", head: true })
        .in("status", ["pending", "pending_payment"]),
      supabase
        .from("tickets")
        .select("*", { count: "exact", head: true })
        .in("status", ["open", "in_progress"]),
    ]);

    return {
      data: {
        pendingAudits: pendingAuditsCount || 0,
        pendingSlips: pendingSlipsCount || 0,
        openIssues: openIssuesCount || 0,
      },
      error: null,
    };
  } catch (err: any) {
    return {
      data: { pendingAudits: 0, pendingSlips: 0, openIssues: 0 },
      error: err?.message || null,
    };
  }
}

export async function getLiveHeaderNotifications(): Promise<{
  data: HeaderNotificationItem[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const notifications: HeaderNotificationItem[] = [];

    const { data: tempBreaches } = await supabase
      .from("shipment_cold_chain_logs")
      .select("id, logistics_code, origin_name, sensor_temp, target_temp_max, recorded_at")
      .in("status", ["อุณหภูมิเกินเกณฑ์", "Over Temp"])
      .order("recorded_at", { ascending: false })
      .limit(3);

    (tempBreaches || []).forEach((b) => {
      notifications.push({
        id: `temp-${b.id || b.logistics_code}`,
        title: `Temperature Breach (${b.logistics_code || "Cold-Chain"})`,
        detail: `${b.origin_name || "Shipment"} sensor reached ${b.sensor_temp}°C (limit ≤ ${b.target_temp_max || 10}°C)`,
        time: b.recorded_at
          ? new Date(b.recorded_at).toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "Recent",
        href: "/reports",
        type: "critical",
        unread: true,
      });
    });

    const { data: pendingShops } = await supabase
      .from("shops")
      .select("id, shop_name, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(3);

    (pendingShops || []).forEach((s) => {
      notifications.push({
        id: `audit-${s.id}`,
        title: "Pending Shop Review Application",
        detail: `Store "${s.shop_name}" submitted application awaiting Shop Review approval.`,
        time: s.created_at
          ? new Date(s.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })
          : "Today",
        href: "/stores/audits",
        type: "warning",
        unread: true,
      });
    });

    const { data: pendingOrders } = await supabase
      .from("orders")
      .select("id, order_no, total_amount, created_at")
      .in("status", ["pending", "pending_payment"])
      .order("created_at", { ascending: false })
      .limit(3);

    (pendingOrders || []).forEach((o) => {
      notifications.push({
        id: `order-${o.id}`,
        title: `Pending Payment Slip (#${o.order_no || o.id})`,
        detail: `Order total ฿${Number(o.total_amount).toLocaleString("en-US")} awaiting verification.`,
        time: o.created_at
          ? new Date(o.created_at).toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "Recent",
        href: "/slips",
        type: "warning",
        unread: true,
      });
    });

    const { data: openTickets } = await supabase
      .from("tickets")
      .select("id, ticket_no, subject, created_at")
      .in("status", ["open", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(3);

    (openTickets || []).forEach((t) => {
      notifications.push({
        id: `ticket-${t.id}`,
        title: `Open Issue Claim (${t.ticket_no || `#IS-${t.id}`})`,
        detail: t.subject || "A customer quality claim requires review.",
        time: t.created_at
          ? new Date(t.created_at).toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "Recent",
        href: "/chat/issues",
        type: "critical",
        unread: true,
      });
    });

    return { data: notifications, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || null };
  }
}
