"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { getFarmStores, updateFarmStore } from "@/app/actions/stores";
import { type FarmStore, formatCommissionBadge } from "@/lib/stores/types";
import { 
  Store, 
  MessageSquare, 
  Edit3, 
  UserPlus, 
  Loader2, 
  Check, 
  X, 
  ShieldCheck,
  Percent
} from "lucide-react";

export default function StoresPage() {
  const [stores, setStores] = useState<FarmStore[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingStore, setEditingStore] = useState<FarmStore | null>(null);
  const [saving, setSaving] = useState(false);
  const [newCommission, setNewCommission] = useState(8);
  const [newStatus, setNewStatus] = useState<FarmStore["status"]>("เปิดจำหน่าย");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const loadStores = async () => {
    setLoading(true);
    const res = await getFarmStores();
    setStores(res.data);
    setLoading(false);
  };

  useEffect(() => {
    loadStores();
  }, []);

  const handleOpenEdit = (store: FarmStore) => {
    setEditingStore(store);
    setNewCommission(store.commission_rate);
    setNewStatus(store.status);
  };

  const handleSaveEdit = async () => {
    if (!editingStore) return;
    setSaving(true);
    const res = await updateFarmStore(editingStore.id, {
      commission_rate: newCommission,
      status: newStatus,
    });

    if (res.success) {
      setToastMsg(`อัปเดตข้อมูล ${editingStore.name} เรียบร้อยแล้ว`);
      setTimeout(() => setToastMsg(null), 3000);
      setEditingStore(null);
      loadStores();
    }
    setSaving(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Toast */}
      {toastMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-emerald-800 dark:text-emerald-300 text-sm shadow-none animate-in fade-in">
          <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">{toastMsg}</span>
        </div>
      )}

      {/* 1. Header Card (#3 refweb) */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            จัดการร้านค้าสวนเกษตรกร (Store & Vendor Management)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            จัดการข้อมูลร้านค้าสวน, การอนุมัติเปิด/ปิดร้าน, เปอร์เซ็นต์ส่วนแบ่ง, และโปรโมชั่นหน้าร้าน
          </p>
        </div>

        <button
          onClick={() => alert("ระบบส่งคำเชิญฟาร์มใหม่ (Invite Farm) จะสร้างรหัสเชิญชวนส่งให้กลุ่มเกษตรกร")}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-semibold shadow-none transition cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>+ เชิญชวนฟาร์มใหม่</span>
        </button>
      </div>

      {/* 2. Store Cards Grid (#3 refweb) */}
      {loading ? (
        <div className="p-16 text-center text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-[#00875a]" />
          <span>กำลังโหลดรายชื่อสวนเกษตรกร...</span>
        </div>
      ) : stores.length === 0 ? (
        <div className="p-16 text-center text-slate-400 dark:text-slate-500 bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          ไม่พบรายชื่อร้านค้าเกษตรกรในระบบ Supabase
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {stores.map((store) => (
            <div
              key={store.id}
              className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none p-6 flex flex-col justify-between hover:border-slate-300 dark:hover:border-white/20 transition"
            >
              <div>
                {/* Top Row: Avatar, Name & Status */}
                <div className="flex items-start gap-3.5 mb-4">
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 shadow-none ${store.avatar_bg} ${store.avatar_text}`}
                  >
                    {store.initials}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-bold text-slate-900 dark:text-white text-sm truncate">{store.name}</h3>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                          store.status === "เปิดจำหน่าย"
                            ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                        }`}
                      >
                        {store.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{store.location}</p>
                  </div>
                </div>

                {/* Details Gray Box (#3 refweb) */}
                <div className="bg-slate-50/80 dark:bg-[#202020] rounded-xl p-4 border border-slate-100 dark:border-[#2A2A2A] space-y-2 text-xs shadow-none">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>ผลผลิตที่วางขาย:</span>
                    <span className="font-bold text-slate-900 dark:text-white">{store.product_count} รายการ</span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>ค่าธรรมเนียมแพลตฟอร์ม:</span>
                    <span
                      className={`font-bold ${
                        store.is_fair_trade ? "text-emerald-700 dark:text-emerald-400 font-bold" : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {formatCommissionBadge(store.commission_rate, store.is_fair_trade)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>มาตรฐานที่ได้รับ:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 text-[11px]">
                      {store.certifications.join(", ")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons (#3 refweb) */}
              <div className="flex items-center gap-3 pt-5 mt-4 border-t border-slate-100 dark:border-[#2A2A2A]">
                <button
                  onClick={() => handleOpenEdit(store)}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] transition cursor-pointer text-center shadow-none"
                >
                  แก้ไขข้อมูล
                </button>
                <Link
                  href="/chat/stores"
                  className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-[#00875a] dark:text-emerald-400 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40 transition cursor-pointer text-center flex items-center justify-center gap-1.5 shadow-none"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>แชทสวน</span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Store Modal */}
      {editingStore && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#191919] rounded-2xl max-w-md w-full p-6 shadow-none border border-slate-200 dark:border-[#2A2A2A] animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#2A2A2A]">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">
                แก้ไขข้อมูล: {editingStore.name}
              </h3>
              <button
                onClick={() => setEditingStore(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ค่าธรรมเนียมส่วนแบ่ง (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="30"
                    value={newCommission}
                    onChange={(e) => setNewCommission(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                  />
                  <Percent className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  สถานะการดำเนินงานสวน
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                >
                  <option value="เปิดจำหน่าย">เปิดจำหน่าย</option>
                  <option value="พักสวนชั่วคราว (รอฤดู)">พักสวนชั่วคราว (รอฤดู)</option>
                  <option value="ปิดปรับปรุง">ปิดปรับปรุง</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-[#2A2A2A]">
              <button
                onClick={() => setEditingStore(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer shadow-none"
              >
                ยกเลิก
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-bold transition cursor-pointer disabled:opacity-60 flex items-center gap-1.5 shadow-none"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>บันทึกการเปลี่ยนแปลง</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

