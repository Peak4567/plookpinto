"use client";

import { useState, useEffect } from "react";
import {
  Search,
  Bell,
  Snowflake,
  Check,
  RotateCcw,
  CheckCircle2,
  Sliders,
  Edit3,
  X,
  AlertTriangle,
  Save,
} from "lucide-react";
import {
  type KriRuleset,
  DEFAULT_KRI_RULESET,
  validateKriRules,
} from "@/lib/kri/types";
import { getKriRules, updateKriRules } from "@/app/actions/kri";

export default function KriRulesPage() {
  const [rules, setRules] = useState<KriRuleset>(DEFAULT_KRI_RULESET);
  const [isEditing, setIsEditing] = useState(false);
  const [draftRules, setDraftRules] = useState<KriRuleset>(DEFAULT_KRI_RULESET);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const res = await getKriRules();
      if (res.data) {
        setRules(res.data);
        setDraftRules(res.data);
      }
      setLoading(false);
    }
    loadData();
  }, []);

  const handleOpenEdit = () => {
    setDraftRules(rules);
    setErrors([]);
    setIsEditing(true);
  };

  const handleSave = async () => {
    const validation = validateKriRules(draftRules);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setSaving(true);
    setErrors([]);
    const res = await updateKriRules(draftRules);
    if (res.success) {
      setRules(draftRules);
      setIsEditing(false);
      setToastMessage("บันทึกการตั้งค่าเกณฑ์ KRI & ขนส่งสดเรียบร้อยแล้ว");
      setTimeout(() => setToastMessage(null), 4000);
    } else {
      setErrors(res.errors);
    }
    setSaving(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#00875a] text-white px-5 py-3 rounded-xl shadow-none border border-emerald-500/30 flex items-center gap-2 animate-in fade-in slide-in-from-top-4 duration-300">
          <CheckCircle2 className="w-5 h-5" />
          <span className="text-sm font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Header Bar matching #7 KRI Rules.png */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            เกณฑ์ KRI & ขนส่งสด
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            ตัวชี้วัดความเสี่ยงและเงื่อนไขการรับเข้า
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหา คำสั่งซื้อ, ฟาร์ม, สินค้า..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-none transition-all"
            />
          </div>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("open-notifications"))}
            className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] hover:bg-slate-50 dark:hover:bg-[#303030] rounded-xl flex items-center gap-2 shadow-none transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <span>แจ้งเตือน (3)</span>
          </button>
        </div>
      </div>

      {/* Top Banner Card */}
      <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            เกณฑ์ KRI & การตรวจรับเข้าผลผลิตสด (#11 KRI & Inbound Rules)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            กำหนดตัวชี้วัดความเสี่ยง เกณฑ์ความสด การคุมอุณหภูมิ และเงื่อนไขการส่งคืนสินค้าเกษตร
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-2">
          <button
            type="button"
            onClick={handleOpenEdit}
            className="px-5 py-2.5 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-none transition-all flex items-center gap-2 cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            <span>บันทึกการตั้งค่าเกณฑ์</span>
          </button>
        </div>
      </div>

      {/* 3 Categories Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* CARD 1: การควบคุมห่วงโซ่ความเย็น (Cold Chain) */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3.5 mb-5">
              <div className="w-10 h-10 rounded-full bg-sky-50 dark:bg-sky-950/60 border border-sky-100 dark:border-sky-800 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0 shadow-none">
                <Snowflake className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  การควบคุมห่วงโซ่ความเย็น (Cold Chain)
                </h3>
                <p className="text-[11px] text-slate-400 dark:text-slate-400 mt-0.5">
                  คุมอุณหภูมิตลอดเส้นทางจากสวนถึงคลัง KRI
                </p>
              </div>
            </div>

            <div className="bg-slate-50/70 dark:bg-[#202020] border border-slate-100 dark:border-[#2A2A2A] rounded-xl p-4 space-y-3.5 shadow-none">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">อุณหภูมิผักใบ</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.coldChain.leafy_temp_min}-{rules.coldChain.leafy_temp_max} °C
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">อุณหภูมิผลไม้เมืองร้อน</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.coldChain.tropical_temp_min}-{rules.coldChain.tropical_temp_max} °C
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">แจ้งเตือนเมื่อเกิน</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  &gt; {rules.coldChain.alert_duration_minutes} นาที
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* CARD 2: เกณฑ์ความสดและคุณภาพ */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3.5 mb-5">
              <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0 shadow-none">
                <Check className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  เกณฑ์ความสดและคุณภาพ
                </h3>
                <p className="text-[11px] text-slate-400 dark:text-slate-400 mt-0.5">
                  ค่ามาตรฐานขั้นต่ำก่อนรับเข้าคลัง
                </p>
              </div>
            </div>

            <div className="bg-slate-50/70 dark:bg-[#202020] border border-slate-100 dark:border-[#2A2A2A] rounded-xl p-4 space-y-3.5 shadow-none">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">ค่า Brix ผลไม้ขั้นต่ำ</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.freshness.min_brix.toFixed(1)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">รอยช้ำ/ตำหนิสูงสุด</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.freshness.max_bruise_percent}%
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">อายุหลังเก็บเกี่ยว</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  ≤ {rules.freshness.max_harvest_age_hours} ชม.
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* CARD 3: เงื่อนไขการส่งคืนสินค้า */}
        <div className="bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl p-6 shadow-none flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3.5 mb-5">
              <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-100 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 shadow-none">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  เงื่อนไขการส่งคืนสินค้า
                </h3>
                <p className="text-[11px] text-slate-400 dark:text-slate-400 mt-0.5">
                  กติกาการคืนสินค้าและชดเชยผู้ซื้อ
                </p>
              </div>
            </div>

            <div className="bg-slate-50/70 dark:bg-[#202020] border border-slate-100 dark:border-[#2A2A2A] rounded-xl p-4 space-y-3.5 shadow-none">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">ระยะเวลาแจ้งคืน</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.returnPolicy.claim_window_hours} ชม.
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">ชดเชยเต็มจำนวนเมื่อ</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.returnPolicy.compensation_trigger}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">หักค่าปรับฟาร์ม</span>
                <span className="font-bold text-[#00875a] dark:text-emerald-400 text-sm">
                  {rules.returnPolicy.farm_penalty_percent}%
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Calibration Modal */}
      {isEditing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#191919] rounded-2xl max-w-2xl w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] max-h-[90vh] overflow-y-auto space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ปรับแต่งเกณฑ์ KRI & การรับเข้าผลผลิตสด
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  การแก้ไขเกณฑ์จะมีผลบังคับใช้กับสินค้าทุกล็อตที่กำลังเดินทางเข้าคลัง
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errors.length > 0 && (
              <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 p-4 rounded-xl space-y-1 shadow-none">
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-xs">
                  <AlertTriangle className="w-4 h-4" />
                  <span>โปรดตรวจสอบข้อมูลต่อไปนี้:</span>
                </div>
                <ul className="list-disc list-inside text-xs text-rose-600 dark:text-rose-400 space-y-0.5 pl-2">
                  {errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Form Sections */}
            <div className="space-y-5">
              {/* Cold chain */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Snowflake className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  1. การควบคุมห่วงโซ่ความเย็น (Cold Chain)
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      อุณหภูมิผักใบ ต่ำสุด-สูงสุด (°C)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={draftRules.coldChain.leafy_temp_min}
                        onChange={(e) =>
                          setDraftRules({
                            ...draftRules,
                            coldChain: {
                              ...draftRules.coldChain,
                              leafy_temp_min: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                      />
                      <span className="text-xs text-slate-400">-</span>
                      <input
                        type="number"
                        value={draftRules.coldChain.leafy_temp_max}
                        onChange={(e) =>
                          setDraftRules({
                            ...draftRules,
                            coldChain: {
                              ...draftRules.coldChain,
                              leafy_temp_max: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      อุณหภูมิผลไม้เมืองร้อน (°C)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={draftRules.coldChain.tropical_temp_min}
                        onChange={(e) =>
                          setDraftRules({
                            ...draftRules,
                            coldChain: {
                              ...draftRules.coldChain,
                              tropical_temp_min: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                      />
                      <span className="text-xs text-slate-400">-</span>
                      <input
                        type="number"
                        value={draftRules.coldChain.tropical_temp_max}
                        onChange={(e) =>
                          setDraftRules({
                            ...draftRules,
                            coldChain: {
                              ...draftRules.coldChain,
                              tropical_temp_max: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                    ระยะเวลาแจ้งเตือนเมื่ออุณหภูมิหลุดเกณฑ์ (นาที)
                  </label>
                  <input
                    type="number"
                    value={draftRules.coldChain.alert_duration_minutes}
                    onChange={(e) =>
                      setDraftRules({
                        ...draftRules,
                        coldChain: {
                          ...draftRules.coldChain,
                          alert_duration_minutes: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                  />
                </div>
              </div>

              {/* Freshness */}
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  2. เกณฑ์ความสดและคุณภาพ
                </h4>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      ค่า Brix ต่ำสุด
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={draftRules.freshness.min_brix}
                      onChange={(e) =>
                        setDraftRules({
                          ...draftRules,
                          freshness: {
                            ...draftRules.freshness,
                            min_brix: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      รอยช้ำสูงสุด (%)
                    </label>
                    <input
                      type="number"
                      value={draftRules.freshness.max_bruise_percent}
                      onChange={(e) =>
                        setDraftRules({
                          ...draftRules,
                          freshness: {
                            ...draftRules.freshness,
                            max_bruise_percent: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      อายุหลังเก็บเกี่ยว (ชม.)
                    </label>
                    <input
                      type="number"
                      value={draftRules.freshness.max_harvest_age_hours}
                      onChange={(e) =>
                        setDraftRules({
                          ...draftRules,
                          freshness: {
                            ...draftRules.freshness,
                            max_harvest_age_hours: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                    />
                  </div>
                </div>
              </div>

              {/* Policy */}
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  3. เงื่อนไขการส่งคืนสินค้า
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      ระยะเวลาแจ้งคืนสินค้า (ชม.)
                    </label>
                    <input
                      type="number"
                      value={draftRules.returnPolicy.claim_window_hours}
                      onChange={(e) =>
                        setDraftRules({
                          ...draftRules,
                          returnPolicy: {
                            ...draftRules.returnPolicy,
                            claim_window_hours: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block mb-1">
                      หักค่าปรับฟาร์มเมื่อเคลม (%)
                    </label>
                    <input
                      type="number"
                      value={draftRules.returnPolicy.farm_penalty_percent}
                      onChange={(e) =>
                        setDraftRules({
                          ...draftRules,
                          returnPolicy: {
                            ...draftRules.returnPolicy,
                            farm_penalty_percent: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full text-xs p-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#2A2A2A]">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#303030] rounded-xl transition-colors cursor-pointer shadow-none"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-5 py-2.5 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-none transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? "กำลังบันทึก..." : "ยืนยันและบันทึกเกณฑ์"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

