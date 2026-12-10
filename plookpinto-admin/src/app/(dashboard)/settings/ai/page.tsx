"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Bot,
  KeyRound,
  Save,
  Sliders,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
} from "lucide-react";
import { SettingsNav } from "@/components/layout/settings-nav";
import { getAiSettings, updateAiSettings } from "@/app/actions/settings";
import { type AiSettings } from "@/lib/settings/types";

const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
  "gemini-1.5-pro",
];

export default function SettingsAiPage() {
  const [settings, setSettings] = useState<AiSettings>({
    provider: "google",
    model: "gemini-2.5-flash",
    temperature: 0.3,
    daily_quota_per_user: 50,
    system_prompt: "",
    vault_api_key_masked: "Not configured",
  });
  const [newApiKey, setNewApiKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await getAiSettings();
    setSettings(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async () => {
    setSaving(true);
    setToast(null);
    const res = await updateAiSettings(settings, newApiKey.trim() || undefined);
    setSaving(false);

    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to save AI assistant settings." });
      return;
    }

    setNewApiKey("");
    setToast({
      type: "success",
      text: "AI Assistant configuration saved to Supabase.",
    });
    await loadData();
  };

  return (
    <div>
      <SettingsNav />

      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
              AI Assistant & Key Vault
            </h1>
            <p className="text-sm text-[#666666] mt-0.5">
              Configure the PlookPinto agricultural assistant model, safety prompt, user quotas, and API key hint.
            </p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors shadow-xs disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save AI Settings
          </button>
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
            <button onClick={() => setToast(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-[#E5EAE5] p-14 text-center text-[#666666]">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-[#2E7D32]" />
            Loading AI configuration...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Model Parameters */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
                    <Sliders className="w-5 h-5 text-[#2E7D32]" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#1F1F1F]">Model & Quotas</h2>
                    <p className="text-xs text-[#666666]">Google Gemini inference settings</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Active Gemini Model
                  </label>
                  <select
                    value={settings.model}
                    onChange={(e) => setSettings({ ...settings, model: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                  >
                    {GEMINI_MODELS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-[#424242]">Temperature</label>
                    <span className="text-xs font-bold text-[#2E7D32]">
                      {settings.temperature.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.1"
                    value={settings.temperature}
                    onChange={(e) =>
                      setSettings({ ...settings, temperature: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#2E7D32]"
                  />
                  <div className="flex justify-between text-[11px] text-[#9E9E9E]">
                    <span>Precise (0.0)</span>
                    <span>Balanced (0.5)</span>
                    <span>Creative (1.0)</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Daily Messages Quota / User
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={settings.daily_quota_per_user}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        daily_quota_per_user: Number(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                  />
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#FFF1C2] flex items-center justify-center">
                    <KeyRound className="w-5 h-5 text-[#B45309]" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#1F1F1F]">API Key Vault</h2>
                    <p className="text-xs text-[#666666]">Current key hint stored safely</p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#F9FBF9] border border-[#E5EAE5] font-mono text-xs text-[#424242]">
                  {settings.vault_api_key_masked}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                    Rotate Gemini API Key (Optional)
                  </label>
                  <input
                    type="password"
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    placeholder="AIzaSy... (leave blank to keep existing key)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#2E7D32]"
                  />
                </div>
              </div>
            </div>

            {/* Right System Prompt */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs flex flex-col">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
                  <Bot className="w-5 h-5 text-[#1D4ED8]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#1F1F1F]">
                    Agricultural Assistant System Prompt
                  </h2>
                  <p className="text-xs text-[#666666]">
                    Defines tone, GAP/Organic domain guidance, and guardrails for PlookPinto AI Chat.
                  </p>
                </div>
              </div>

              <textarea
                rows={15}
                value={settings.system_prompt}
                onChange={(e) => setSettings({ ...settings, system_prompt: e.target.value })}
                className="flex-1 w-full p-4 rounded-xl bg-[#F9FBF9] border border-[#E5EAE5] text-sm text-[#1F1F1F] leading-relaxed focus:outline-none focus:bg-white focus:border-[#2E7D32]"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
