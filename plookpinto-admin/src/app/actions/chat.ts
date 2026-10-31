"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { type ChatConversation, type ChatMessage } from "@/lib/chat/types";

export async function getConversations(): Promise<{
  data: ChatConversation[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    // 1. Fetch conversations from Supabase
    const { data: convs, error: convErr } = await supabase
      .from("conversations")
      .select("id, user_id, status, needs_admin, updated_at, created_at")
      .order("updated_at", { ascending: false });

    if (convErr) {
      console.error("[getConversations] query error:", convErr);
      return { data: [], error: convErr.message };
    }

    if (!convs || convs.length === 0) {
      return { data: [], error: null };
    }

    // 2. Fetch related users, shops, latest messages, and product counts
    const userIds = Array.from(new Set(convs.map((c) => c.user_id).filter(Boolean)));
    const convIds = convs.map((c) => c.id);

    const [{ data: users }, { data: shops }, { data: allMessages }, { data: products }] =
      await Promise.all([
        supabase
          .from("users")
          .select("id, username, first_name, last_name, province")
          .in("id", userIds),
        supabase
          .from("shops")
          .select("id, user_id, shop_name, address")
          .in("user_id", userIds),
        supabase
          .from("messages")
          .select("id, conversation_id, sender_type, message, is_read, created_at")
          .in("conversation_id", convIds)
          .order("created_at", { ascending: false }),
        supabase.from("products").select("added_by"),
      ]);

    const userMap = new Map((users || []).map((u) => [u.id, u]));
    const shopMap = new Map((shops || []).map((s) => [s.user_id, s]));

    const bgColors = [
      "bg-emerald-600",
      "bg-amber-600",
      "bg-blue-600",
      "bg-purple-600",
      "bg-rose-600",
      "bg-teal-600",
    ];

    const result: ChatConversation[] = convs.map((conv, index) => {
      const user = userMap.get(conv.user_id);
      const shop = shopMap.get(conv.user_id);
      const farmName =
        shop?.shop_name ||
        [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
        user?.username ||
        `ผู้ใช้ #${conv.user_id}`;

      const initials = farmName.slice(0, 2);

      const msgsForConv = (allMessages || []).filter(
        (m) => m.conversation_id === conv.id
      );
      const latestMsg = msgsForConv[0];
      const unreadCount = msgsForConv.filter(
        (m) => !m.is_read && m.sender_type !== "admin"
      ).length;

      const prodCount = (products || []).filter(
        (p) =>
          p.added_by &&
          (p.added_by === shop?.shop_name || p.added_by === user?.username)
      ).length;

      let lastTime = "เมื่อสักครู่";
      if (latestMsg?.created_at) {
        const d = new Date(latestMsg.created_at);
        lastTime = d.toLocaleTimeString("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
        });
      } else if (conv.updated_at) {
        const d = new Date(conv.updated_at);
        lastTime = d.toLocaleTimeString("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
        });
      }

      return {
        id: conv.id,
        shop_id: shop?.id || conv.user_id,
        farm_name: farmName,
        location: user?.province || "กรุงเทพมหานคร",
        initials,
        avatar_bg: bgColors[index % bgColors.length],
        avatar_text: "text-white",
        last_message:
          latestMsg?.message ||
          (conv.needs_admin
            ? "ต้องการความช่วยเหลือจากแอดมิน"
            : "ยังไม่มีข้อความสนทนา"),
        last_time: lastTime,
        unread_count: unreadCount,
        product_count: prodCount,
      };
    });

    return { data: result, error: null };
  } catch (err: any) {
    console.error("[getConversations] exception:", err);
    return { data: [], error: err?.message || "เกิดข้อผิดพลาดในการโหลดบทสนทนา" };
  }
}

export async function getMessages(
  conversationId: number
): Promise<{ data: ChatMessage[]; error: string | null }> {
  try {
    const supabase = await createClient();
    const { data: msgs, error } = await supabase
      .from("messages")
      .select("id, conversation_id, sender_type, message, is_read, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("[getMessages] query error:", error);
      return { data: [], error: error.message };
    }

    const formatted: ChatMessage[] = (msgs || []).map((m) => {
      const timeStr = m.created_at
        ? new Date(m.created_at).toLocaleTimeString("th-TH", {
            hour: "2-digit",
            minute: "2-digit",
          }) + " น."
        : "เมื่อสักครู่";

      const isAdmin = m.sender_type === "admin";
      return {
        id: String(m.id),
        conversation_id: m.conversation_id,
        sender_type: isAdmin ? "admin" : "vendor",
        sender_name: isAdmin ? "Admin ปลูกปิ่นโต" : "เกษตรกร / ร้านค้า",
        content: m.message || "",
        created_at: timeStr,
      };
    });

    return { data: formatted, error: null };
  } catch (err: any) {
    console.error("[getMessages] exception:", err);
    return { data: [], error: err?.message || "ไม่สามารถโหลดข้อความได้" };
  }
}

export async function sendChatMessage(
  conversationId: number,
  content: string
): Promise<{ data: ChatMessage; error: string | null }> {
  const fallbackMsg: ChatMessage = {
    id: `m-${Date.now()}`,
    conversation_id: conversationId,
    sender_type: "admin",
    sender_name: "Admin ปลูกปิ่นโต",
    content,
    created_at:
      new Date().toLocaleTimeString("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
      }) + " น.",
  };

  try {
    const supabase = await createClient();

    const { data: newRow, error: insertErr } = await supabase
      .from("messages")
      .insert({
        conversation_id: conversationId,
        sender_type: "admin",
        message: content,
        is_read: true,
      })
      .select()
      .single();

    if (insertErr) {
      console.error("[sendChatMessage] insert error:", insertErr);
      return { data: fallbackMsg, error: insertErr.message };
    }

    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", conversationId);

    revalidatePath("/chat/stores");

    const createdMsg: ChatMessage = {
      id: String(newRow.id),
      conversation_id: newRow.conversation_id,
      sender_type: "admin",
      sender_name: "Admin ปลูกปิ่นโต",
      content: newRow.message,
      created_at:
        new Date(newRow.created_at).toLocaleTimeString("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
        }) + " น.",
    };

    return { data: createdMsg, error: null };
  } catch (err: any) {
    console.error("[sendChatMessage] exception:", err);
    return { data: fallbackMsg, error: err?.message || "ส่งข้อความไม่สำเร็จ" };
  }
}
