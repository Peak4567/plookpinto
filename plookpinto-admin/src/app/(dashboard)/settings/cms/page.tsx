"use client";

import { useState, useEffect } from "react";
import { SettingsNav } from "@/components/layout/settings-nav";
import {
  type SystemVersionPolicy,
  type UserModerationItem,
  type ReviewModerationItem,
} from "@/lib/settings/types";
import {
  getSystemSettings,
  updateSystemSettings,
  getModerationUsers,
  toggleUserStatus,
  getModerationReviews,
  toggleReviewVisibility,
} from "@/app/actions/settings";
import {
  Smartphone,
  Users,
  MessageSquare,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Save,
  Eye,
  EyeOff,
  UserCheck,
  UserX,
  Star,
} from "lucide-react";

export default function SettingsCmsPage() {
  const [policy, setPolicy] = useState<SystemVersionPolicy | null>(null);
  const [users, setUsers] = useState<UserModerationItem[]>([]);
  const [reviews, setReviews] = useState<ReviewModerationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const [polRes, usrRes, revRes] = await Promise.all([
        getSystemSettings(),
        getModerationUsers(),
        getModerationReviews(),
      ]);
      if (polRes.data) setPolicy(polRes.data);
      if (usrRes.data) setUsers(usrRes.data);
      if (revRes.data) setReviews(revRes.data);
      setLoading(false);
    }
    loadData();
  }, []);

  const handleSavePolicy = async () => {
    if (!policy) return;
    setSavingPolicy(true);
    setPolicyError(null);

    const res = await updateSystemSettings(policy);
    if (res.success) {
      setToastMessage("บันทึกนโยบายเวอร์ชันและข้อกำหนดเรียบร้อยแล้ว");
      setTimeout(() => setToastMessage(null), 4000);
    } else {
      setPolicyError(res.error);
    }
    setSavingPolicy(false);
  };

  const handleToggleUser = async (user: UserModerationItem) => {
    const nextStatus = user.status === "active" ? "suspended" : "active";
    const res = await toggleUserStatus(user.id, nextStatus);
    if (res.success) {
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, status: nextStatus } : u))
      );
      setToastMessage(`เปลี่ยนสถานะผู้ใช้ ${user.username} เป็น ${nextStatus} เรียบร้อย`);
      setTimeout(() => setToastMessage(null), 3000);
    }
  };

  const handleToggleReview = async (review: ReviewModerationItem) => {
    const nextHidden = !review.is_hidden;
    const res = await toggleReviewVisibility(review.id, nextHidden);
    if (res.success) {
      setReviews((prev) =>
        prev.map((r) => (r.id === review.id ? { ...r, is_hidden: nextHidden } : r))
      );
      setToastMessage(nextHidden ? "ซ่อนรีวิวนี้จากหน้าเว็บเรียบร้อย" : "เปิดแสดงรีวิวเรียบร้อย");
      setTimeout(() => setToastMessage(null), 3000);
    }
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
            จัดการเนื้อหาเว็บไซต์ & นโยบายระบบ (CMS & Policy)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            เวอร์ชันแอปพลิเคชัน โหมดปิดปรับปรุง นโยบายความเป็นส่วนตัว และตรวจสอบผู้ใช้งาน
          </p>
        </div>
      </div>

      {/* SECTION 1: App Version & Maintenance */}
      {policy && (
        <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-3">
            <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              นโยบายเวอร์ชันแอป & โหมดปิดปรับปรุงระบบ
            </h3>
            <button
              type="button"
              disabled={savingPolicy}
              onClick={handleSavePolicy}
              className="px-4 py-2 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-none disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingPolicy ? "กำลังบันทึก..." : "บันทึกการตั้งค่า"}</span>
            </button>
          </div>

          {policyError && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2 shadow-none">
              <AlertTriangle className="w-4 h-4" />
              <span>{policyError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                เวอร์ชันล่าสุด (Latest Version)
              </label>
              <input
                type="text"
                value={policy.latest_version}
                onChange={(e) =>
                  setPolicy({ ...policy, latest_version: e.target.value })
                }
                className="w-full text-xs p-2.5 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                placeholder="1.4.0"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                เวอร์ชันขั้นต่ำที่รองรับ (Min Supported Version)
              </label>
              <input
                type="text"
                value={policy.min_supported_version}
                onChange={(e) =>
                  setPolicy({ ...policy, min_supported_version: e.target.value })
                }
                className="w-full text-xs p-2.5 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 shadow-none"
                placeholder="1.2.0"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                โหมดปิดปรับปรุงระบบ (Maintenance Mode)
              </label>
              <div className="flex items-center gap-3 mt-2">
                <button
                  type="button"
                  onClick={() =>
                    setPolicy({ ...policy, maintenance_mode: !policy.maintenance_mode })
                  }
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shadow-none ${
                    policy.maintenance_mode ? "bg-rose-600 dark:bg-rose-500" : "bg-slate-300 dark:bg-slate-700"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      policy.maintenance_mode ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {policy.maintenance_mode
                    ? "เปิดโหมดปรับปรุง (ผู้ใช้ไม่สามารถสั่งซื้อได้)"
                    : "ระบบทำงานปกติ"}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: User Moderation */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-[#2A2A2A] flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            จัดการและระงับบัญชีผู้ใช้ทั่วไป (User Moderation)
          </h3>
          <span className="text-xs text-slate-400 dark:text-slate-400">
            ทั้งหมด {users.length} บัญชี
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#2A2A2A] text-slate-400 dark:text-slate-400 bg-slate-50/50 dark:bg-[#202020] font-semibold">
                <th className="py-3 px-5">ชื่อผู้ใช้</th>
                <th className="py-3 px-5">อีเมล</th>
                <th className="py-3 px-5">บทบาท</th>
                <th className="py-3 px-5">คำสั่งซื้อ</th>
                <th className="py-3 px-5">สถานะ</th>
                <th className="py-3 px-5 text-right">การจัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    ไม่พบข้อมูลผู้ใช้ในระบบ
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-[#303030]/60 transition-colors">
                    <td className="py-3 px-5 font-semibold text-slate-800 dark:text-white">
                      {u.username}
                    </td>
                    <td className="py-3 px-5 text-slate-500 dark:text-slate-400">{u.email}</td>
                    <td className="py-3 px-5">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          u.role === "farmer"
                            ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            : u.role === "buyer"
                            ? "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-800"
                            : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                        }`}
                      >
                        {u.role === "farmer"
                          ? "เกษตรกร"
                          : u.role === "buyer"
                          ? "ผู้ซื้อ / ธุรกิจ"
                          : "ผู้ขนส่ง"}
                      </span>
                    </td>
                    <td className="py-3 px-5 font-medium text-slate-800 dark:text-slate-200">{u.order_count} รายการ</td>
                    <td className="py-3 px-5">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          u.status === "active"
                            ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
                        }`}
                      >
                        {u.status === "active" ? "ใช้งานปกติ" : "ถูกระงับ"}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleUser(u)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer shadow-none ${
                          u.status === "active"
                            ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 border border-rose-200 dark:border-rose-800"
                            : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800"
                        }`}
                      >
                        {u.status === "active" ? "ระงับการใช้งาน" : "ปลดระงับ"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 3: Review Moderation */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-[#2A2A2A] flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ตรวจสอบรีวิวสินค้าเกษตร (Review Moderation)
          </h3>
          <span className="text-xs text-slate-400 dark:text-slate-400">
            {reviews.length} รายการ
          </span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
          {reviews.length === 0 ? (
            <div className="p-8 text-center text-slate-400 dark:text-slate-500 text-xs">
              ไม่มีรีวิวที่ต้องตรวจสอบในขณะนี้
            </div>
          ) : (
            reviews.map((rev) => (
              <div
                key={rev.id}
                className={`p-4 flex items-start justify-between gap-4 transition-colors ${
                  rev.is_hidden ? "bg-slate-50/80 dark:bg-[#202020]/80 opacity-70" : "hover:bg-slate-50/50 dark:hover:bg-[#202020]/50"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-slate-800 dark:text-white">
                      {rev.product_name}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500 text-[11px]">• โดย {rev.customer_name}</span>
                    <div className="flex items-center text-amber-500 text-xs">
                      <Star className="w-3.5 h-3.5 fill-amber-400 stroke-none" />
                      <span className="font-bold ml-1 text-slate-900 dark:text-white">{rev.rating}</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{rev.comment}</p>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block">{rev.created_at}</span>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  {rev.is_hidden && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 dark:bg-[#202020] text-slate-600 dark:text-slate-300 font-semibold border border-transparent dark:border-white/[0.06]">
                      ซ่อนอยู่
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleToggleReview(rev)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors border cursor-pointer shadow-none ${
                      rev.is_hidden
                        ? "bg-white dark:bg-[#202020] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#2A2A2A] hover:bg-slate-100 dark:hover:bg-[#303030]"
                        : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/40"
                    }`}
                  >
                    {rev.is_hidden ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>แสดงบนเว็บ</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>ซ่อนรีวิว</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

