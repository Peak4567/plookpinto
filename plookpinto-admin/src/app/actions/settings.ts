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

const DEFAULT_TERMS = `# Pinto Agri-Hub Terms of Service

1. Membership & Shop Review
   All farmer shops must complete Shop Review verification before listing produce on the PlookPinto marketplace.

2. Quality Control & Cold-Chain Standards
   Fresh produce must maintain target cold-chain temperatures (2–4°C for leafy greens, 10–13°C for tropical fruits).

3. Refunds & Claims
   Buyers may open a quality claim within 24 hours of delivery for damaged produce exceeding KRI thresholds.`;

const DEFAULT_PRIVACY = `# PlookPinto Privacy Policy (PDPA)

1. Data Collection
   We collect account identity, delivery address, farm certification metadata, and transaction records strictly for order fulfillment and traceability.

2. Data Protection
   All account data is protected by Supabase Row Level Security (RLS) policies.`;

export async function getSystemSettings(): Promise<{
  data: SystemVersionPolicy;
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const [{ data: sysData }, { data: docData }] = await Promise.all([
      supabase
        .from("system_settings")
        .select("latest_version, min_supported_version, is_maintenance_mode")
        .eq("id", 1)
        .maybeSingle(),
      supabase.from("legal_documents").select("doc_type, content_md"),
    ]);

    const docMap = new Map((docData || []).map((d) => [d.doc_type, d.content_md]));

    return {
      data: {
        latest_version: sysData?.latest_version || "1.4.0",
        min_supported_version: sysData?.min_supported_version || "1.2.0",
        maintenance_mode: Boolean(sysData?.is_maintenance_mode),
        terms_markdown: docMap.get("terms") || DEFAULT_TERMS,
        privacy_markdown: docMap.get("privacy") || DEFAULT_PRIVACY,
      },
      error: null,
    };
  } catch (err: any) {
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
      error: "Invalid latest version format (must be X.Y.Z, e.g. 1.4.0)",
    };
  }
  if (!validateVersionString(policy.min_supported_version)) {
    return {
      success: false,
      error: "Invalid minimum version format (must be X.Y.Z, e.g. 1.2.0)",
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
      return { success: false, error: error.message };
    }

    if (policy.terms_markdown) {
      await supabase
        .from("legal_documents")
        .update({
          content_md: policy.terms_markdown,
          published_at: new Date().toISOString(),
        })
        .eq("doc_type", "terms");
    }
    if (policy.privacy_markdown) {
      await supabase
        .from("legal_documents")
        .update({
          content_md: policy.privacy_markdown,
          published_at: new Date().toISOString(),
        })
        .eq("doc_type", "privacy");
    }

    revalidatePath("/settings/cms");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save system settings" };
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
    return { data: [], error: err?.message || "Failed to load users" };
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
      return { success: false, error: error.message };
    }

    revalidatePath("/settings/cms");
    revalidatePath("/users");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update user status" };
  }
}

export async function getAiSettings(): Promise<{
  data: AiSettings;
  error: string | null;
}> {
  const defaultPrompt =
    "You are Pinto Agri-Assistant, an expert in safe agricultural standards (GAP/Organic), cold-chain logistics, and fresh produce recommendations for PlookPinto. Answer clearly, accurately, and concisely.";

  try {
    const supabase = await createClient();
    const { data } = await supabase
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

    return {
      data: {
        provider: "google",
        model: data?.model_id || "gemini-2.5-flash",
        temperature: data?.temperature != null ? Number(data.temperature) : 0.3,
        daily_quota_per_user: data?.daily_message_limit || 50,
        system_prompt: data?.extra_system_prompt || defaultPrompt,
        vault_api_key_masked: data?.api_key_hint || "Not configured",
      },
      error: null,
    };
  } catch (err: any) {
    return {
      data: {
        provider: "google",
        model: "gemini-2.5-flash",
        temperature: 0.3,
        daily_quota_per_user: 50,
        system_prompt: defaultPrompt,
        vault_api_key_masked: "Not configured",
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
      updatePayload.api_key_hint = `${newApiKey.slice(0, 6)}••••••••••••${newApiKey.slice(-4)}`;
    }

    const { error } = await supabase
      .from("ai_settings")
      .update(updatePayload)
      .eq("id", 1);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/settings/ai");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save AI settings" };
  }
}

export async function getModerationReviews(): Promise<{
  data: ReviewModerationItem[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data: revs, error } = await supabase
      .from("reviews")
      .select("id, product_id, user_id, rating, comment, is_hidden, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return { data: [], error: null };
    }

    const mapped: ReviewModerationItem[] = (revs || []).map((r: any) => ({
      id: Number(r.id),
      product_name: `Product #${r.product_id}`,
      customer_name: `User #${r.user_id}`,
      rating: r.rating || 5,
      comment: r.comment || "",
      is_hidden: Boolean(r.is_hidden),
      created_at: r.created_at ? new Date(r.created_at).toLocaleString("en-US") : "-",
    }));

    return { data: mapped, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load reviews" };
  }
}

export async function toggleReviewVisibility(
  reviewId: number,
  isHidden: boolean
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from("reviews")
      .update({ is_hidden: isHidden })
      .eq("id", reviewId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/settings/cms");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to toggle review visibility" };
  }
}
