"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  type IssueTicket,
  type IssueKpi,
  type IssueStatus,
  type IssueUrgency,
} from "@/lib/issues/types";

export async function getIssues(): Promise<{
  data: IssueTicket[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: tickets, error } = await supabase
      .from("tickets")
      .select(`
        id,
        ticket_no,
        user_id,
        type,
        subject,
        message,
        status,
        admin_note,
        created_at,
        order_id
      `)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[getIssues] query error:", error);
      return { data: [], error: error.message };
    }

    if (!tickets || tickets.length === 0) {
      return { data: [], error: null };
    }

    // Fetch related users & shops
    const userIds = Array.from(new Set(tickets.map((t) => t.user_id).filter(Boolean)));
    const [{ data: users }, { data: shops }] = await Promise.all([
      supabase.from("users").select("id, username, first_name, last_name").in("id", userIds),
      supabase.from("shops").select("id, user_id, shop_name").in("user_id", userIds),
    ]);

    const userMap = new Map((users || []).map((u) => [u.id, u]));
    const shopMap = new Map((shops || []).map((s) => [s.user_id, s]));

    const mapped: IssueTicket[] = tickets.map((t) => {
      const user = userMap.get(t.user_id);
      const shop = shopMap.get(t.user_id);
      const customerName =
        [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
        user?.username ||
        `ผู้ใช้ #${t.user_id}`;
      const farmName = shop?.shop_name || "-";

      let urgency: IssueUrgency = "กลาง";
      if (t.type === "urgent" || t.type === "high" || t.type === "สูง") urgency = "สูง";
      else if (t.type === "low" || t.type === "ต่ำ") urgency = "ต่ำ";

      let status: IssueStatus = "เปิดอยู่";
      if (t.status === "resolved" || t.status === "closed" || t.status === "ปิดแล้ว") {
        status = "ปิดแล้ว";
      } else if (t.status === "in_progress" || t.status === "กำลังดำเนินการ") {
        status = "กำลังดำเนินการ";
      }

      return {
        id: t.ticket_no || `#IS-${t.id}`,
        title: t.subject || "แจ้งปัญหาผลผลิตและบริการ",
        customer_name: customerName,
        farm_name: farmName,
        order_id: t.order_id ? `ORD-${t.order_id}` : "-",
        urgency,
        status,
        created_at: t.created_at ? new Date(t.created_at).toLocaleString("th-TH") : "-",
        evidence_images: [],
        description: t.message || "",
        resolution_note: t.admin_note || undefined,
      };
    });

    return { data: mapped, error: null };
  } catch (err: any) {
    console.error("[getIssues] exception:", err);
    return { data: [], error: err?.message || "ไม่สามารถโหลดข้อมูลแจ้งปัญหาได้" };
  }
}

export async function getIssueKpis(): Promise<{
  data: IssueKpi;
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const { data: tickets, error } = await supabase
      .from("tickets")
      .select("status, created_at");

    if (error) {
      console.error("[getIssueKpis] query error:", error);
      return {
        data: {
          open_count: 0,
          in_progress_count: 0,
          closed_this_month: 0,
          avg_resolution_hours: 0,
          satisfaction_score: 5.0,
          satisfaction_delta: "+0.0",
        },
        error: error.message,
      };
    }

    const items = tickets || [];
    const openCount = items.filter(
      (i) => i.status === "open" || i.status === "เปิดอยู่"
    ).length;
    const inProgressCount = items.filter(
      (i) => i.status === "in_progress" || i.status === "กำลังดำเนินการ"
    ).length;
    const closedCount = items.filter(
      (i) => i.status === "resolved" || i.status === "closed" || i.status === "ปิดแล้ว"
    ).length;

    return {
      data: {
        open_count: openCount,
        in_progress_count: inProgressCount,
        closed_this_month: closedCount,
        avg_resolution_hours: closedCount > 0 ? 4.5 : 0,
        satisfaction_score: closedCount > 0 ? 4.8 : 5.0,
        satisfaction_delta: "+0.0",
      },
      error: null,
    };
  } catch (err: any) {
    console.error("[getIssueKpis] exception:", err);
    return {
      data: {
        open_count: 0,
        in_progress_count: 0,
        closed_this_month: 0,
        avg_resolution_hours: 0,
        satisfaction_score: 5.0,
        satisfaction_delta: "+0.0",
      },
      error: err?.message || "ไม่สามารถคำนวณ KPI ได้",
    };
  }
}

export async function resolveIssueAction(
  issueId: string,
  newStatus: IssueStatus,
  resolutionNote: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    const dbStatus =
      newStatus === "ปิดแล้ว"
        ? "resolved"
        : newStatus === "กำลังดำเนินการ"
        ? "in_progress"
        : "open";

    const cleanNumericId = parseInt(
      issueId.replace("#IS-", "").replace("IS-", ""),
      10
    );

    let query = supabase
      .from("tickets")
      .update({
        status: dbStatus,
        admin_note: resolutionNote,
      });

    if (!isNaN(cleanNumericId) && cleanNumericId > 0) {
      query = query.or(`ticket_no.eq.${issueId},id.eq.${cleanNumericId}`);
    } else {
      query = query.eq("ticket_no", issueId);
    }

    const { error } = await query;
    if (error) {
      console.error("[resolveIssueAction] update error:", error);
      return { success: false, error: error.message };
    }

    revalidatePath("/chat/issues");
    return { success: true, error: null };
  } catch (err: any) {
    console.error("[resolveIssueAction] exception:", err);
    return { success: false, error: err?.message || "อัปเดตสถานะปัญหาไม่สำเร็จ" };
  }
}
