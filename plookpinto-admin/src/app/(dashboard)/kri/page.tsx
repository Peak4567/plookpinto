"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Thermometer,
  Sparkles,
  ShieldAlert,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
} from "lucide-react";
import { getKriRules, updateKriRules } from "@/app/actions/kri";
import { type KriRuleset, DEFAULT_KRI_RULESET } from "@/lib/kri/types";

export default function KriPage() {
  const [rules, setRules] = useState<KriRuleset>(DEFAULT_KRI_RULESET);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadRules = useCallback(async () => {
    setLoading(true);
    const res = await getKriRules();
    setRules(res.data);
    if (res.error) {
      setToast({ type: "error", text: res.error });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  const handleSave = async () => {
    setSaving(true);
    setToast(null);
    const res = await updateKriRules(rules);
    setSaving(false);

    if (!res.success) {
      setToast({
        type: "error",
        text: res.errors.join(" ") || "Failed to save KRI threshold rules.",
      });
      return;
    }

    setToast({
      type: "success",
      text: "KRI cold-chain and quality threshold rules saved to Supabase.",
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            KRI & Cold-Chain Threshold Rules
          </h1>
          <p className="text-sm text-[#666666] mt-0.5">
            Configure Key Risk Indicator parameters for produce freshness, Brix sweetness, cold-chain transport, and claims.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setRules(DEFAULT_KRI_RULESET)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#424242] hover:bg-[#F6F6F6] transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Reset Defaults
          </button>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors shadow-xs disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Save Rules
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-medium ${
            toast.type === "success"
              ? "bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]"
              : "bg-[#FEECEB] border-[#FECACA] text-[#D92D20]"
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-14 text-center text-[#666666]">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-[#2E7D32]" />
          Loading KRI threshold rules from Supabase...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Cold-Chain Card */}
          <div className="bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
                <Thermometer className="w-5 h-5 text-[#1D4ED8]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">Cold-Chain Temperature</h2>
                <p className="text-xs text-[#666666]">Automated sensor breach triggers</p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Leafy Min (°C)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={rules.coldChain.leafy_temp_min}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        coldChain: {
                          ...rules.coldChain,
                          leafy_temp_min: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Leafy Max (°C)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={rules.coldChain.leafy_temp_max}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        coldChain: {
                          ...rules.coldChain,
                          leafy_temp_max: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Tropical Min (°C)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={rules.coldChain.tropical_temp_min}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        coldChain: {
                          ...rules.coldChain,
                          tropical_temp_min: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Tropical Max (°C)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={rules.coldChain.tropical_temp_max}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        coldChain: {
                          ...rules.coldChain,
                          tropical_temp_max: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                  Breach Alert Duration (Minutes)
                </label>
                <input
                  type="number"
                  value={rules.coldChain.alert_duration_minutes}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      coldChain: {
                        ...rules.coldChain,
                        alert_duration_minutes: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>
            </div>
          </div>

          {/* Freshness & Quality Card */}
          <div className="bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
                <Sparkles className="w-5 h-5 text-[#2E7D32]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">Freshness & QC Standards</h2>
                <p className="text-xs text-[#666666]">Intake inspection acceptance limits</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                  Minimum Brix Sweetness (°Bx)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={rules.freshness.min_brix}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      freshness: {
                        ...rules.freshness,
                        min_brix: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                  Max Bruise Tolerance (%)
                </label>
                <input
                  type="number"
                  value={rules.freshness.max_bruise_percent}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      freshness: {
                        ...rules.freshness,
                        max_bruise_percent: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                  Max Harvest Age at Hub (Hours)
                </label>
                <input
                  type="number"
                  value={rules.freshness.max_harvest_age_hours}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      freshness: {
                        ...rules.freshness,
                        max_harvest_age_hours: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>
            </div>
          </div>

          {/* Return & Penalty Policy Card */}
          <div className="bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FFDCE7] flex items-center justify-center">
                <ShieldAlert className="w-5 h-5 text-[#D92D20]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">Return & Claim Policy</h2>
                <p className="text-xs text-[#666666]">Buyer protection and farm SLA penalties</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                  Buyer Claim Window (Hours)
                </label>
                <input
                  type="number"
                  value={rules.returnPolicy.claim_window_hours}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      returnPolicy: {
                        ...rules.returnPolicy,
                        claim_window_hours: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                  Farm SLA Penalty Rate (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={rules.returnPolicy.farm_penalty_percent}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      returnPolicy: {
                        ...rules.returnPolicy,
                        farm_penalty_percent: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-[#F2FBF3] border border-[#C8E6C9]">
                <p className="text-xs font-semibold text-[#1B5E20]">Automatic Trigger</p>
                <p className="text-xs text-[#424242] mt-1">
                  100% buyer refund eligible upon verified{" "}
                  <span className="font-semibold">{rules.returnPolicy.compensation_trigger}</span>{" "}
                  within {rules.returnPolicy.claim_window_hours} hours of delivery.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
