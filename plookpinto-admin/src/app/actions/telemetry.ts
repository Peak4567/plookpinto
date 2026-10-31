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
      { count: pendingAuditsCount, error: auditsErr },
      { count: pendingSlipsCount, error: slipsErr },
      { count: openIssuesCount, error: issuesErr },
    ] = await Promise.all([
      supabase
        .from("shops")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending"),
      supabase
        .from("orders")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending"),
      supabase
        .from("tickets")
        .select("*", { count: "exact", head: true })
        .in("status", ["open", "in_progress"]),
    ]);

    if (auditsErr) console.warn("[telemetry] audits error:", auditsErr.message);
    if (slipsErr) console.warn("[telemetry] slips error:", slipsErr.message);
    if (issuesErr) console.warn("[telemetry] issues error:", issuesErr.message);

    return {
      data: {
        pendingAudits: pendingAuditsCount || 0,
        pendingSlips: pendingSlipsCount || 0,
        openIssues: openIssuesCount || 0,
      },
      error: null,
    };
  } catch (err: any) {
    console.error("[getSidebarTelemetryBadges] exception:", err);
    return {
      data: {
        pendingAudits: 0,
        pendingSlips: 0,
        openIssues: 0,
      },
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

    // 1. Query Cold-chain temperature violations
    const { data: tempBreaches } = await supabase
      .from("shipment_cold_chain_logs")
      .select("id, logistics_code, origin_name, sensor_temp, target_temp_max, recorded_at")
      .eq("status", "อุณหภูมิเกินเกณฑ์")
      .order("recorded_at", { ascending: false })
      .limit(3);

    if (tempBreaches && tempBreaches.length > 0) {
      tempBreaches.forEach((b) => {
        notifications.push({
          id: `temp-${b.id || b.logistics_code}`,
          title: `อุณหภูมิเกินเกณฑ์ (${b.logistics_code || "Cold-chain"})`,
          detail: `รถขนส่ง ${b.origin_name || "เครือข่าย"} อุณหภูมิขึ้นสูง ${b.sensor_temp}°C (เกณฑ์ ≤ ${b.target_temp_max || 10}°C)`,
          time: b.recorded_at
            ? new Date(b.recorded_at).toLocaleTimeString("th-TH", {
                hour: "2-digit",
                minute: "2-digit",
              }) + " น."
            : "ไม่นานมานี้",
          href: "/reports",
          type: "critical",
          unread: true,
        });
      });
    }

    // 2. Query Pending Farm Audits
    const { data: pendingShops } = await supabase
      .from("shops")
      .select("id, shop_name, user_id, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(3);

    if (pendingShops && pendingShops.length > 0) {
      pendingShops.forEach((s) => {
        notifications.push({
          id: `audit-${s.id}`,
          title: `คำขอเปิดร้านรอตรวจรับรองมาตรฐาน GAP`,
          detail: `ร้าน "${s.shop_name}" ยื่นเอกสารรับรองมาตรฐานแปลงเกษตร รอการตรวจสอบ`,
          time: s.created_at
            ? new Date(s.created_at).toLocaleDateString("th-TH")
            : "วันนี้",
          href: "/stores/audits",
          type: "warning",
          unread: true,
        });
      });
    }

    // 3. Query Pending Order Slips
    const { data: pendingOrders } = await supabase
      .from("orders")
      .select("id, order_no, total_amount, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(3);

    if (pendingOrders && pendingOrders.length > 0) {
      pendingOrders.forEach((o) => {
        notifications.push({
          id: `order-${o.id}`,
          title: `สลิปโอนเงินรอตรวจสอบ (#${o.order_no || o.id})`,
          detail: `คำสั่งซื้อยอด ฿${Number(o.total_amount).toLocaleString()} แนบหลักฐานโอนเงินรอตรวจสอบ`,
          time: o.created_at
            ? new Date(o.created_at).toLocaleTimeString("th-TH", {
                hour: "2-digit",
                minute: "2-digit",
              }) + " น."
            : "เมื่อสักครู่",
          href: "/slips",
          type: "warning",
          unread: true,
        });
      });
    }

    // 4. Query Open Issue Tickets
    const { data: openTickets } = await supabase
      .from("tickets")
      .select("id, ticket_no, subject, created_at")
      .in("status", ["open", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(3);

    if (openTickets && openTickets.length > 0) {
      openTickets.forEach((t) => {
        notifications.push({
          id: `ticket-${t.id}`,
          title: `ข้อร้องเรียนผลผลิตใหม่ (${t.ticket_no || `#IS-${t.id}`})`,
          detail: t.subject || "มีรายการแจ้งปัญหาคุณภาพผลผลิตเปิดอยู่",
          time: t.created_at
            ? new Date(t.created_at).toLocaleTimeString("th-TH", {
                hour: "2-digit",
                minute: "2-digit",
              }) + " น."
            : "ไม่นานมานี้",
          href: "/chat/issues",
          type: "critical",
          unread: true,
        });
      });
    }

    return { data: notifications, error: null };
  } catch (err: any) {
    console.error("[getLiveHeaderNotifications] exception:", err);
    return { data: [], error: err?.message || null };
  }
}
