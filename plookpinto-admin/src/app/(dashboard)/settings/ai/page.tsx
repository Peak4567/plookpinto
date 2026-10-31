"use client";

import { useState, useEffect } from "react";
import { SettingsNav } from "@/components/layout/settings-nav";
import { type AiSettings } from "@/lib/settings/types";
import { getAiSettings, updateAiSettings } from "@/app/actions/settings";
import {
  Bot,
  Key,
  Sliders,
  Sparkles,
  Save,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Cpu,
} from "lucide-react";

export default function SettingsAiPage() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [newApiKey, setNewApiKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const res = await getAiSettings();
      if (res.data) setSettings(res.data);
      setLoading(false);
    }
    loadData();
  }, []);

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);

    const res = await updateAiSettings(settings, newApiKey.trim() || undefined);
    if (res.success) {
      setToastMessage("บันทึกการตั้งค่า AI Assistant และ Vault เรียบร้อยแล้ว");
      setNewApiKey("");
      setTimeout(() => setToastMessage(null), 4000);
    }
    setSaving(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <SettingsNav />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#00875a] text-white px-5 py-3 rounded-xl shadow-none border border-emerald-500/30 flex items-center gap-2 animate-in fade-in slide-in-from-top-4 duration-300">
          <CheckCircle2 className="w-5 h-5" />
          <span className="text-sm font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            ผู้ช่วย AI & ความปลอดภัย (AI Assistant & Vault)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            กำหนดค่าโมเดลตอบคำถามด้านการเกษตร เกณฑ์ GAP/KRI และการเข้ารหัสจัดเก็บ API Key
          </p>
        </div>
        <button
          type="button"
          disabled={saving || !settings}
          onClick={handleSave}
          className="px-5 py-2.5 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-none disabled:opacity-50 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? "กำลังบันทึก..." : "บันทึกการตั้งค่า AI"}</span>
        </button>
      </div>

      {settings && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* LEFT 2 COLS: Model & System Prompt */}
          <div className="lg:col-span-2 space-y-6">
            {/* Model Card */}
            <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-[#2A2A2A] pb-3">
                <Cpu className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                โมเดลปัญญาประดิษฐ์และพารามิเตอร์
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                    ผู้ให้บริการ AI (Provider)
                  </label>
                  <select
                    value={settings.provider}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        provider: e.target.value as "google" | "openai",
                      })
                    }
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-[#202020] hover:bg-slate-100 dark:hover:bg-[#303030] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white font-medium focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none cursor-pointer transition-colors"
                  >
                    <option value="google">Google Cloud (Gemini)</option>
                    <option value="openai">OpenAI</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                    ชื่อโมเดล (Model ID)
                  </label>
                  <select
                    value={settings.model}
                    onChange={(e) =>
                      setSettings({ ...settings, model: e.target.value })
                    }
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-[#202020] hover:bg-slate-100 dark:hover:bg-[#303030] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white font-medium focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none cursor-pointer transition-colors"
                  >
                    <option value="gemini-2.5-flash">gemini-2.5-flash (แนะนำ - รวดเร็วและแม่นยำ)</option>
                    <option value="gemini-1.5-pro">gemini-1.5-pro (การวิเคราะห์ผลผลิตเชิงลึก)</option>
                    <option value="gpt-4o-mini">gpt-4o-mini</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                    Temperature (ความสร้างสรรค์): {settings.temperature}
                  </label>
                  <input
                    type="range"
                    min="0.0"
                    max="1.0"
                    step="0.05"
                    value={settings.temperature}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        temperature: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-600 cursor-pointer shadow-none"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-400 mt-0.5">
                    <span>0.0 (แม่นยำสูง)</span>
                    <span>1.0 (สร้างสรรค์)</span>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                    โควตาการถามต่อวัน (ครั้ง / ผู้ใช้ / วัน)
                  </label>
                  <input
                    type="number"
                    value={settings.daily_quota_per_user}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        daily_quota_per_user: parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                  />
                </div>
              </div>
            </div>

            {/* System Prompt Card */}
            <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-[#2A2A2A] pb-3">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                คำสั่งชี้นำระบบ (System Instructions / Prompt)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                คำสั่งนี้จะถูกส่งเป็น Context พื้นฐานให้ผู้ช่วย AI เพื่อให้คำตอบสอดคล้องกับมาตรฐานเกษตรปลอดภัย Pinto
              </p>
              <textarea
                rows={6}
                value={settings.system_prompt}
                onChange={(e) =>
                  setSettings({ ...settings, system_prompt: e.target.value })
                }
                className="w-full text-xs p-3 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 leading-relaxed shadow-none"
                placeholder="ระบุคำสั่งระบบ..."
              />
            </div>
          </div>

          {/* RIGHT COL: Vault & Security */}
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-[#2A2A2A] pb-3">
                <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                กุญแจความปลอดภัย (Vault API Key)
              </h3>

              <div className="p-3.5 bg-slate-50 dark:bg-[#202020] border border-slate-200/80 dark:border-[#2A2A2A] rounded-xl space-y-1 shadow-none">
                <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-400 block">
                  API Key ที่กำลังใช้งานอยู่ใน Vault:
                </span>
                <span className="font-mono text-xs font-bold text-slate-800 dark:text-white">
                  {settings.vault_api_key_masked}
                </span>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  อัปเดต API Key ใหม่ (ระบุเฉพาะเมื่อต้องการเปลี่ยน):
                </label>
                <div className="relative">
                  <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    placeholder="AIzaSy... หรือ sk-proj-..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 font-mono shadow-none"
                  />
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-relaxed">
                  กุญแจนี้จะถูกเข้ารหัสระดับฮาร์ดแวร์และจัดเก็บอย่างปลอดภัยบน Supabase Vault
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

