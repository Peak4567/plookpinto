"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  type SystemVersionPolicy,
  type UserModerationItem,
  type AiSettings,
  type ReviewModerationItem,
  validateVersionString,
} from "@/lib/settings/types";

const DEFAULT_TERMS = `# ข้อกำหนดและเงื่อนไขการใช้งาน Pinto Agri-Hub

1. การเป็นสมาชิกและการลงทะเบียนร้านค้า
   เกษตรกรผู้ขายต้องผ่านการรับรองมาตรฐานสินค้าปลอดภัย (GAP / Organic Thailand / PGS) หรือได้รับการตรวจสอบยืนยันแปลงปลูกจากเจ้าหน้าที่

2. มาตรฐานการควบคุมคุณภาพและการจัดส่งแบบควบคุมอุณหภูมิ (Cold-Chain)
   สินค้าผักผลไม้สดต้องรักษาอุณหภูมิตลอดกระบวนการขนส่งให้อยู่ในเกณฑ์ 4 - 8°C (หรือ 0 - 4°C สำหรับผลเบอร์รี)

3. นโยบายการคืนเงินและเคลมสินค้า
   กรณีผลผลิตมีความเสียหาย เกินเกณฑ์ KRI หรือช้ำเกิน 5% ผู้ซื้อสามารถเปิดเคลมได้ภายใน 24 ชั่วโมงหลังจากได้รับสินค้า`;

const DEFAULT_PRIVACY = `# นโยบายความเป็นส่วนตัว

1. ข้อมูลส่วนบุคคลที่จัดเก็บเพื่อการตรวจสอบคุณภาพและการขนส่ง
   แพลตฟอร์มจัดเก็บพิกัดแปลงเกษตร, ภาพถ่ายเอกสารรับรองมาตรฐาน, และบันทึกประวัติการส่งมอบสินค้า เพื่อรักษาความโปร่งใสและตรวจสอบย้อนกลับ (Traceability)

2. การแบ่งปันข้อมูล
   ข้อมูลเซ็นเซอร์อุณหภูมิและการจัดส่งจะเปิดเผยเฉพาะคู่สัญญาที่เกี่ยวข้อง (ผู้ซื้อ ผู้ขาย และผู้ขนส่ง)`;

export async function getSystemSettings(): Promise<{
  data: SystemVersionPolicy;
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const [{ data: sysData, error: sysError }, { data: docData }] = await Promise.all([
      supabase
        .from("system_settings")
        .select("latest_version, min_supported_version, is_maintenance_mode")
        .eq("id", 1)
        .maybeSingle(),
      supabase
        .from("legal_documents")
        .select("doc_type, content_md"),
    ]);

    if (sysError) {
      console.error("[getSystemSettings] query error:", sysError);
    }

    const docMap = new Map((docData || []).map((d) => [d.doc_type, d.content_md]));

    const policy: SystemVersionPolicy = {
      latest_version: sysData?.latest_version || "1.4.0",
      min_supported_version: sysData?.min_supported_version || "1.2.0",
      maintenance_mode: Boolean(sysData?.is_maintenance_mode),
      terms_markdown: docMap.get("terms") || DEFAULT_TERMS,
      privacy_markdown: docMap.get("privacy") || DEFAULT_PRIVACY,
    };

    return { data: policy, error: null };
  } catch (err: any) {
    console.error("[getSystemSettings] exception:", err);
    return {
      data: {
        latest_version: "1.4.0",
        min_supported_version: "1.2.0",
        maintenance_mode: false,
        terms_markdown: DEFAULT_TERMS,
        privacy_markdown: DEFAULT_PRIVACY,
      },
      error: err?.message || null,
    };
  }
}

export async function updateSystemSettings(
  policy: SystemVersionPolicy
): Promise<{ success: boolean; error: string | null }> {
  if (!validateVersionString(policy.latest_version)) {
    return {
      success: false,
      error: "รูปแบบเวอร์ชันล่าสุดไม่ถูกต้อง (ต้องเป็น X.Y.Z เช่น 1.4.0)",
    };
  }
  if (!validateVersionString(policy.min_supported_version)) {
    return {
      success: false,
      error: "รูปแบบเวอร์ชันขั้นต่ำไม่ถูกต้อง (ต้องเป็น X.Y.Z เช่น 1.2.0)",
    };
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from("system_settings")
      .update({
        latest_version: policy.latest_version,
        min_supported_version: policy.min_supported_version,
        is_maintenance_mode: policy.maintenance_mode,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);

    if (error) {
      console.error("[updateSystemSettings] update error:", error);
      return { success: false, error: error.message };
    }

    // Also sync legal documents if provided
    if (policy.terms_markdown) {
      await supabase
        .from("legal_documents")
        .update({ content_md: policy.terms_markdown, published_at: new Date().toISOString() })
        .eq("doc_type", "terms");
    }
    if (policy.privacy_markdown) {
      await supabase
        .from("legal_documents")
        .update({ content_md: policy.privacy_markdown, published_at: new Date().toISOString() })
        .eq("doc_type", "privacy");
    }

    revalidatePath("/settings/cms");
    return { success: true, error: null };
  } catch (err: any) {
    console.error("[updateSystemSettings] exception:", err);
    return { success: false, error: err?.message || "บันทึกการตั้งค่าไม่สำเร็จ" };
  }
}

export async function getModerationUsers(): Promise<{
  data: UserModerationItem[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data: users, error } = await supabase
      .from("users")
      .select("id, username, email, level, status, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("[getModerationUsers] query error:", error);
      return { data: [], error: error.message };
    }

    const mapped: UserModerationItem[] = (users || []).map((u) => {
      let role: "buyer" | "farmer" | "driver" = "buyer";
      if (u.level === "farmer" || u.level === "seller") role = "farmer";
      else if (u.level === "driver") role = "driver";

      return {
        id: `usr-${u.id}`,
        username: u.username || `user_${u.id}`,
        email: u.email || "-",
        role,
        status: u.status === "suspended" ? "suspended" : "active",
        created_at: u.created_at
          ? new Date(u.created_at).toISOString().split("T")[0]
          : "-",
        order_count: 0,
      };
    });

    return { data: mapped, error: null };
  } catch (err: any) {
    console.error("[getModerationUsers] exception:", err);
    return { data: [], error: err?.message || "โหลดข้อมูลผู้ใช้ไม่สำเร็จ" };
  }
}

export async function toggleUserStatus(
  userId: string,
  newStatus: "active" | "suspended"
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();
    const cleanId = parseInt(userId.replace("usr-", ""), 10);

    const { error } = await supabase
      .from("users")
      .update({
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", cleanId || userId);

    if (error) {
      console.error("[toggleUserStatus] update error:", error);
      return { success: false, error: error.message };
    }

    revalidatePath("/settings/cms");
    return { success: true, error: null };
  } catch (err: any) {
    console.error("[toggleUserStatus] exception:", err);
    return { success: false, error: err?.message || "เปลี่ยนสถานะผู้ใช้ไม่สำเร็จ" };
  }
}

export async function getAiSettings(): Promise<{
  data: AiSettings;
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ai_settings")
      .select(`
        id,
        model_id,
        max_tokens,
        temperature,
        daily_message_limit,
        per_minute_limit,
        history_messages,
        extra_system_prompt,
        api_key_hint
      `)
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      console.error("[getAiSettings] query error:", error);
    }

    const settings: AiSettings = {
      provider: "google",
      model: data?.model_id || "gemini-2.5-flash",
      temperature: data?.temperature ? Number(data.temperature) : 0.3,
      daily_quota_per_user: data?.daily_message_limit || 50,
      system_prompt:
        data?.extra_system_prompt ||
        "คุณคือ Pinto Agri-Assistant ผู้เชี่ยวชาญด้านมาตรฐานผลผลิตเกษตรปลอดภัย (GAP/Organic) การดูแลห่วงโซ่ความเย็น (Cold-Chain) และการวิเคราะห์คำสั่งซื้อสินค้าเกษตรสด ตอบคำถามด้วยความเป็นมิตร ชัดเจน และอ้างอิงเกณฑ์ KRI",
      vault_api_key_masked:
        data?.api_key_hint || "AIzaSy••••••••••••••••••••••••••••x9A",
    };

    return { data: settings, error: null };
  } catch (err: any) {
    console.error("[getAiSettings] exception:", err);
    return {
      data: {
        provider: "google",
        model: "gemini-2.5-flash",
        temperature: 0.3,
        daily_quota_per_user: 50,
        system_prompt:
          "คุณคือ Pinto Agri-Assistant ผู้เชี่ยวชาญด้านมาตรฐานผลผลิตเกษตรปลอดภัย (GAP/Organic) การดูแลห่วงโซ่ความเย็น (Cold-Chain) และการวิเคราะห์คำสั่งซื้อสินค้าเกษตรสด ตอบคำถามด้วยความเป็นมิตร ชัดเจน และอ้างอิงเกณฑ์ KRI",
        vault_api_key_masked: "AIzaSy••••••••••••••••••••••••••••x9A",
      },
      error: err?.message || null,
    };
  }
}

export async function updateAiSettings(
  settings: AiSettings,
  newApiKey?: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    const updatePayload: Record<string, any> = {
      model_id: settings.model,
      temperature: settings.temperature,
      daily_message_limit: settings.daily_quota_per_user,
      extra_system_prompt: settings.system_prompt,
      updated_at: new Date().toISOString(),
    };

    if (newApiKey) {
      updatePayload.api_key_hint = `${newApiKey.slice(0, 6)}••••••••••••••••${newApiKey.slice(-4)}`;
    }

    const { error } = await supabase
      .from("ai_settings")
      .update(updatePayload)
      .eq("id", 1);

    if (error) {
      console.error("[updateAiSettings] update error:", error);
      return { success: false, error: error.message };
    }

    revalidatePath("/settings/ai");
    return { success: true, error: null };
  } catch (err: any) {
    console.error("[updateAiSettings] exception:", err);
    return { success: false, error: err?.message || "บันทึกการตั้งค่า AI ไม่สำเร็จ" };
  }
}

export async function getModerationReviews(): Promise<{
  data: ReviewModerationItem[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data: revs, error } = await supabase
      .from("product_reviews")
      .select("id, product_id, user_id, rating, comment, status, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("[getModerationReviews] query error:", error);
      return { data: [], error: error.message };
    }

    const mapped: ReviewModerationItem[] = (revs || []).map((r) => ({
      id: Number(r.id),
      product_name: `สินค้าเกษตร #${r.product_id}`,
      customer_name: `ผู้ใช้ #${r.user_id}`,
      rating: r.rating || 5,
      comment: r.comment || "",
      is_hidden: r.status === "hidden",
      created_at: r.created_at
        ? new Date(r.created_at).toLocaleString("th-TH")
        : "-",
    }));

    return { data: mapped, error: null };
  } catch (err: any) {
    console.error("[getModerationReviews] exception:", err);
    return { data: [], error: err?.message || "โหลดข้อมูลรีวิวไม่สำเร็จ" };
  }
}

export async function toggleReviewVisibility(
  reviewId: number,
  isHidden: boolean
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from("product_reviews")
      .update({
        status: isHidden ? "hidden" : "approved",
        moderated_at: new Date().toISOString(),
      })
      .eq("id", reviewId);

    if (error) {
      console.error("[toggleReviewVisibility] update error:", error);
      return { success: false, error: error.message };
    }

    revalidatePath("/settings/cms");
    return { success: true, error: null };
  } catch (err: any) {
    console.error("[toggleReviewVisibility] exception:", err);
    return { success: false, error: err?.message || "เปลี่ยนสถานะการแสดงรีวิวไม่สำเร็จ" };
  }
}
