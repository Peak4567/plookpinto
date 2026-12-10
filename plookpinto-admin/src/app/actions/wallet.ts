"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type WalletGatewayProvider = "kbank_qr" | "truemoney_qr";

export interface GatewayConfigSummary {
  mode: string;
  base_url: string;
  merchant_id: string;
  terminal_id: string;
  partner_id: string;
  consumer_id: string;
  app_id: string;
  has_api_token: boolean;
  has_consumer_secret: boolean;
  has_partner_secret: boolean;
  has_app_secret: boolean;
}

export interface PaymentGatewayItem {
  provider: WalletGatewayProvider;
  display_name: string;
  enabled: boolean;
  is_sandbox: boolean;
  ready: boolean;
  verified_at: string | null;
  last_check_status: "unconfigured" | "ready" | "error";
  last_check_message: string | null;
  updated_at: string | null;
  config_summary: GatewayConfigSummary;
}

export interface WalletUserRow {
  id: number;
  username: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  level: string;
  status: string;
  wallet_balance: number;
}

export interface WalletTransactionRow {
  id: number;
  user_id: number;
  amount: number;
  type: string;
  reason: string | null;
  created_by: string | null;
  created_at: string;
  username?: string;
}

export interface WalletTopupRow {
  id: number;
  user_id: number;
  amount: number;
  provider: string;
  status: string;
  provider_ref: string | null;
  created_at: string;
  paid_at: string | null;
  username?: string;
}

const BACKEND_BASE_URL = (
  process.env.PAYMENT_BACKEND_URL ||
  process.env.NEXT_PUBLIC_PAYMENT_API_URL?.replace(/\/api\/?$/, "") ||
  "http://127.0.0.1:8001"
).replace(/\/+$/, "");

export async function getWalletAdminData(): Promise<{
  users: WalletUserRow[];
  transactions: WalletTransactionRow[];
  topups: WalletTopupRow[];
  gateways: PaymentGatewayItem[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    const [usersRes, txRes, topupsRes, gwRes] = await Promise.all([
      supabase
        .from("users")
        .select("id, username, first_name, last_name, email, phone, level, status, wallet_balance")
        .order("id", { ascending: true }),
      supabase
        .from("wallet_transactions")
        .select("id, user_id, amount, type, reason, created_by, created_at")
        .order("id", { ascending: false })
        .limit(50),
      supabase
        .from("wallet_topups")
        .select("id, user_id, amount, provider, status, provider_ref, created_at, paid_at")
        .order("id", { ascending: false })
        .limit(30),
      supabase.rpc("admin_list_payment_gateways"),
    ]);

    if (usersRes.error) {
      return {
        users: [],
        transactions: [],
        topups: [],
        gateways: [],
        error: usersRes.error.message,
      };
    }

    const userNameMap = new Map<number, string>();
    const users: WalletUserRow[] = (usersRes.data || []).map((u: any) => {
      const bal = Number(u.wallet_balance ?? 0);
      userNameMap.set(u.id, u.username || `user_${u.id}`);
      return {
        id: u.id,
        username: u.username || `user_${u.id}`,
        first_name: u.first_name || null,
        last_name: u.last_name || null,
        email: u.email || null,
        phone: u.phone || null,
        level: u.level || "user",
        status: u.status || "active",
        wallet_balance: Number.isFinite(bal) ? bal : 0,
      };
    });

    const transactions: WalletTransactionRow[] = (txRes.data || []).map((t: any) => ({
      id: t.id,
      user_id: t.user_id,
      amount: Number(t.amount ?? 0),
      type: t.type,
      reason: t.reason,
      created_by: t.created_by,
      created_at: t.created_at,
      username: userNameMap.get(t.user_id) || `#${t.user_id}`,
    }));

    const topups: WalletTopupRow[] = (topupsRes.data || []).map((t: any) => ({
      id: t.id,
      user_id: t.user_id,
      amount: Number(t.amount ?? 0),
      provider: t.provider,
      status: t.status,
      provider_ref: t.provider_ref,
      created_at: t.created_at,
      paid_at: t.paid_at,
      username: userNameMap.get(t.user_id) || `#${t.user_id}`,
    }));

    const gateways: PaymentGatewayItem[] = Array.isArray(gwRes.data)
      ? (gwRes.data as PaymentGatewayItem[])
      : [];

    return {
      users,
      transactions,
      topups,
      gateways,
      error: gwRes.error ? gwRes.error.message : null,
    };
  } catch (err: any) {
    return {
      users: [],
      transactions: [],
      topups: [],
      gateways: [],
      error: err?.message || "Failed to load wallet data",
    };
  }
}

export async function adjustUserWalletAction(input: {
  userId: number;
  amount: number;
  type: "credit" | "debit";
  reason: string;
}): Promise<{ success: boolean; newBalance?: number; error?: string }> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("admin_adjust_user_wallet", {
      p_user_id: input.userId,
      p_amount: input.amount,
      p_type: input.type,
      p_reason: input.reason,
    });
    if (error) {
      return { success: false, error: error.message };
    }
    revalidatePath("/wallet");
    revalidatePath("/users");
    return {
      success: true,
      newBalance: Number((data as any)?.new_balance ?? 0),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to adjust wallet balance" };
  }
}

export async function savePaymentGatewayAction(input: {
  provider: WalletGatewayProvider;
  enabled: boolean;
  isSandbox: boolean;
  credentials: Record<string, string>;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_save_payment_gateway", {
      p_provider: input.provider,
      p_enabled: input.enabled,
      p_is_sandbox: input.isSandbox,
      p_credentials: input.credentials,
    });
    if (error) {
      return { success: false, error: error.message };
    }
    revalidatePath("/wallet");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save gateway configuration" };
  }
}

export async function verifyPaymentGatewayAction(
  provider: WalletGatewayProvider
): Promise<{ success: boolean; ready?: boolean; message: string }> {
  try {
    const supabase = await createClient();
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      return { success: false, message: "Admin session expired. Please sign in again." };
    }

    const res = await fetch(`${BACKEND_BASE_URL}/api/wallet/admin/gateways/${provider}/verify`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    });

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      ready?: boolean;
      message?: string;
      error?: string;
    };

    revalidatePath("/wallet");
    return {
      success: Boolean(json.success),
      ready: Boolean(json.ready),
      message: json.message || json.error || `Verification failed (HTTP ${res.status})`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Unable to reach Payment Server (${BACKEND_BASE_URL}): ${err?.message || "Network Error"}`,
    };
  }
}
