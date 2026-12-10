"use server";

import { createClient } from "@/lib/supabase/server";
import { hasServiceRoleKey } from "@/lib/supabase/admin";

export interface TableHealthCheck {
  tableName: string;
  label: string;
  accessible: boolean;
  rowCount: number;
  error: string | null;
  errorCode?: string;
  suggestedFixSql?: string;
}

export interface CriticalErrorItem {
  title: string;
  description: string;
  code?: string;
  remediationAction: string;
  remediationSql?: string;
}

export interface DatabaseHealthReport {
  overallStatus: "healthy" | "degraded" | "error";
  checkedAt: string;
  supabaseUrl: string;
  projectId: string;
  latencyMs: number;
  apiConnected: boolean;
  dbConnected: boolean;
  serviceRoleKeyConfigured: boolean;
  tables: TableHealthCheck[];
  criticalErrors: CriticalErrorItem[];
}

const MONITORED_TABLES = [
  { name: "users", label: "Platform Users & Admins" },
  { name: "shops", label: "Stores & Farms" },
  { name: "products", label: "Produce Catalog" },
  { name: "orders", label: "Marketplace Orders" },
  { name: "payments", label: "Payments & Settlements" },
  { name: "wallet_transactions", label: "Wallet Ledger" },
  { name: "wallet_topups", label: "Wallet Top-Ups (QR)" },
  { name: "payouts", label: "Farmer Payouts" },
  { name: "tickets", label: "Issue & Claim Tickets" },
  { name: "kri_threshold_rules", label: "KRI Threshold Rules" },
  { name: "ai_settings", label: "AI Assistant Settings" },
  { name: "legal_documents", label: "Legal & PDPA Documents" },
  { name: "system_settings", label: "System Settings" },
  { name: "shipment_cold_chain_logs", label: "Cold-Chain Telemetry Logs" },
];

export async function getDatabaseHealthDiagnostics(): Promise<{
  data: DatabaseHealthReport;
  error: string | null;
}> {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ppuuyzsyroexgoluabon.supabase.co";
  const projectId = supabaseUrl.replace("https://", "").split(".")[0] || "ppuuyzsyroexgoluabon";

  let apiConnected = false;
  let latencyMs = 0;
  let dbConnected = false;
  const criticalErrors: CriticalErrorItem[] = [];

  const t0 = Date.now();
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/`, {
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      },
      cache: "no-store",
    });
    latencyMs = Date.now() - t0;
    apiConnected = res.ok || res.status < 500;
  } catch (err: any) {
    latencyMs = -1;
    apiConnected = false;
    criticalErrors.push({
      title: "Unable to reach Supabase REST API",
      description: err?.message || "Network error or unreachable endpoint",
      remediationAction: "Verify internet connectivity and NEXT_PUBLIC_SUPABASE_URL in .env.local",
    });
  }

  let tableResults: TableHealthCheck[] = [];
  try {
    const supabase = await createClient();

    tableResults = await Promise.all(
      MONITORED_TABLES.map(async (table) => {
        try {
          const { count, error } = await supabase
            .from(table.name)
            .select("*", { count: "exact", head: true });

          if (error) {
            const isPermissionError =
              error.code === "42501" ||
              error.message.toLowerCase().includes("permission denied");
            const suggestedFixSql = isPermissionError
              ? `GRANT SELECT ON TABLE public.${table.name} TO authenticated;`
              : undefined;

            criticalErrors.push({
              title: isPermissionError
                ? `Permission denied on table "${table.name}"`
                : `Failed to query table "${table.name}"`,
              description: error.message,
              code: error.code,
              remediationAction: isPermissionError
                ? `Check RLS admin policy for table public.${table.name}`
                : "Inspect table schema and policies in Supabase Dashboard",
              remediationSql: suggestedFixSql,
            });

            return {
              tableName: table.name,
              label: table.label,
              accessible: false,
              rowCount: 0,
              error: error.message,
              errorCode: error.code,
              suggestedFixSql,
            };
          }

          dbConnected = true;
          return {
            tableName: table.name,
            label: table.label,
            accessible: true,
            rowCount: typeof count === "number" ? count : 0,
            error: null,
          };
        } catch (itemErr: any) {
          return {
            tableName: table.name,
            label: table.label,
            accessible: false,
            rowCount: 0,
            error: itemErr?.message || "Unknown error",
          };
        }
      })
    );
  } catch (dbErr: any) {
    dbConnected = false;
    criticalErrors.push({
      title: "Failed to initialize Supabase client",
      description: dbErr?.message || "Client initialization error",
      remediationAction: "Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY",
    });
  }

  const serviceRoleKeyConfigured = hasServiceRoleKey();
  const hasAccessFailure = tableResults.some((t) => !t.accessible) || !apiConnected;
  const overallStatus: "healthy" | "degraded" | "error" = hasAccessFailure
    ? "error"
    : "healthy";

  return {
    data: {
      overallStatus,
      checkedAt: new Date().toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      supabaseUrl,
      projectId,
      latencyMs: latencyMs > 0 ? latencyMs : 0,
      apiConnected,
      dbConnected,
      serviceRoleKeyConfigured,
      tables: tableResults,
      criticalErrors,
    },
    error: null,
  };
}
