"use server";

import { revalidatePath } from "next/cache";
import { getAdminDbClient } from "@/lib/supabase/admin";
import {
  type KriRuleset,
  DEFAULT_KRI_RULESET,
  validateKriRules,
} from "@/lib/kri/types";

export async function getKriRules(): Promise<{
  data: KriRuleset;
  error: string | null;
}> {
  try {
    const supabase = await getAdminDbClient();
    const { data, error } = await supabase.from("kri_threshold_rules").select("*");

    if (error || !data || data.length === 0) {
      return { data: DEFAULT_KRI_RULESET, error: error ? error.message : null };
    }

    const ruleset: KriRuleset = { ...DEFAULT_KRI_RULESET };

    data.forEach((row: any) => {
      if (row.key === "cold_chain_temp" && row.value) {
        ruleset.coldChain = {
          leafy_temp_min: Number(row.value.leafy_temp_min ?? 2),
          leafy_temp_max: Number(row.value.leafy_temp_max ?? 4),
          tropical_temp_min: Number(row.value.tropical_temp_min ?? 10),
          tropical_temp_max: Number(row.value.tropical_temp_max ?? 13),
          alert_duration_minutes: Number(row.value.alert_duration_minutes ?? 15),
        };
      } else if (row.key === "freshness_quality" && row.value) {
        ruleset.freshness = {
          min_brix: Number(row.value.min_brix ?? 12.0),
          max_bruise_percent: Number(row.value.max_bruise_percent ?? 5),
          max_harvest_age_hours: Number(row.value.max_harvest_age_hours ?? 48),
        };
      } else if (row.key === "return_policy" && row.value) {
        ruleset.returnPolicy = {
          claim_window_hours: Number(row.value.claim_window_hours ?? 24),
          compensation_trigger: "QC Failure",
          farm_penalty_percent: Number(row.value.farm_penalty_percent ?? 3),
        };
      }
    });

    return { data: ruleset, error: null };
  } catch (err: any) {
    return { data: DEFAULT_KRI_RULESET, error: err?.message || "Failed to load KRI rules" };
  }
}

export async function updateKriRules(
  ruleset: KriRuleset
): Promise<{ success: boolean; errors: string[] }> {
  const validation = validateKriRules(ruleset);
  if (!validation.valid) {
    return { success: false, errors: validation.errors };
  }

  try {
    const supabase = await getAdminDbClient();

    const updates = [
      {
        key: "cold_chain_temp",
        category: "logistics",
        title: "Cold-Chain Temperature Control",
        value: ruleset.coldChain,
        updated_at: new Date().toISOString(),
      },
      {
        key: "freshness_quality",
        category: "quality",
        title: "Freshness & Quality Standards",
        value: ruleset.freshness,
        updated_at: new Date().toISOString(),
      },
      {
        key: "return_policy",
        category: "policy",
        title: "Return & Claim Policy",
        value: {
          claim_window_hours: ruleset.returnPolicy.claim_window_hours,
          qc_failure_refund_percent: 100,
          farm_penalty_percent: ruleset.returnPolicy.farm_penalty_percent,
        },
        updated_at: new Date().toISOString(),
      },
    ];

    for (const item of updates) {
      const { error } = await (supabase.from("kri_threshold_rules") as any).upsert(item);
      if (error) {
        return { success: false, errors: [error.message] };
      }
    }

    revalidatePath("/kri");
    return { success: true, errors: [] };
  } catch (err: any) {
    return { success: false, errors: [err?.message || "Failed to save KRI rules"] };
  }
}
