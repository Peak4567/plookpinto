"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  FileText,
  Smartphone,
  Save,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Star,
  UserCheck,
  UserX,
} from "lucide-react";
import { SettingsNav } from "@/components/layout/settings-nav";
import {
  getSystemSettings,
  updateSystemSettings,
  getModerationUsers,
  toggleUserStatus,
  getModerationReviews,
  toggleReviewVisibility,
} from "@/app/actions/settings";
import {
  type SystemVersionPolicy,
  type UserModerationItem,
  type ReviewModerationItem,
} from "@/lib/settings/types";

export default function SettingsCmsPage() {
  const [policy, setPolicy] = useState<SystemVersionPolicy>({
    latest_version: "1.4.0",
    min_supported_version: "1.2.0",
    maintenance_mode: false,
    terms_markdown: "",
    privacy_markdown: "",
  });
  const [users, setUsers] = useState<UserModerationItem[]>([]);
  const [reviews, setReviews] = useState<ReviewModerationItem[]>([]);
  const [activeDoc, setActiveDoc] = useState<"terms" | "privacy">("terms");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [sysRes, usrRes, revRes] = await Promise.all([
      getSystemSettings(),
      getModerationUsers(),
      getModerationReviews(),
    ]);
    setPolicy(sysRes.data);
    setUsers(usrRes.data);
    setReviews(revRes.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSavePolicy = async () => {
    setSaving(true);
    setToast(null);
    const res = await updateSystemSettings(policy);
    setSaving(false);
    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to save system settings." });
      return;
    }
    setToast({
      type: "success",
      text: "App version policy and legal documents saved to Supabase.",
    });
  };

  const handleToggleUser = async (user: UserModerationItem) => {
    const next = user.status === "suspended" ? "active" : "suspended";
    const res = await toggleUserStatus(user.id, next);
    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to update user status." });
      return;
    }
    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, status: next } : u))
    );
    setToast({ type: "success", text: `Account @${user.username} updated to ${next}.` });
  };

  const handleToggleReview = async (rev: ReviewModerationItem) => {
    const nextHidden = !rev.is_hidden;
    const res = await toggleReviewVisibility(rev.id, nextHidden);
    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to update review visibility." });
      return;
    }
    setReviews((prev) =>
      prev.map((r) => (r.id === rev.id ? { ...r, is_hidden: nextHidden } : r))
    );
    setToast({
      type: "success",
      text: `Review #${rev.id} is now ${nextHidden ? "hidden" : "visible"}.`,
    });
  };

  return (
    <div>
      <SettingsNav />

      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
              CMS, Legal Policies & Moderation
            </h1>
            <p className="text-sm text-[#666666] mt-0.5">
              Control mobile app version gating, maintenance mode, PDPA/Terms copy, and review moderation.
            </p>
          </div>
          <button
            onClick={handleSavePolicy}
            disabled={saving || loading}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors shadow-xs disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Policy & Legal Docs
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
            Loading CMS & moderation data...
          </div>
        ) : (
          <>
            {/* App Version & Maintenance + Legal Docs */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
                    <Smartphone className="w-5 h-5 text-[#2E7D32]" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#1F1F1F]">Mobile Release Policy</h2>
                    <p className="text-xs text-[#666666]">Semantic version enforcement</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                      Latest App Version (X.Y.Z)
                    </label>
                    <input
                      type="text"
                      value={policy.latest_version}
                      onChange={(e) => setPolicy({ ...policy, latest_version: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                      Minimum Supported Version (Force Update)
                    </label>
                    <input
                      type="text"
                      value={policy.min_supported_version}
                      onChange={(e) =>
                        setPolicy({ ...policy, min_supported_version: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                    />
                  </div>

                  <div className="flex items-center justify-between p-4 rounded-xl bg-[#FAFCFA] border border-[#E5EAE5]">
                    <div>
                      <p className="text-sm font-semibold text-[#1F1F1F]">Maintenance Mode</p>
                      <p className="text-xs text-[#666666]">
                        Temporarily pause checkout and display maintenance banner.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={policy.maintenance_mode}
                      onChange={(e) =>
                        setPolicy({ ...policy, maintenance_mode: e.target.checked })
                      }
                      className="w-5 h-5 accent-[#2E7D32] cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E5EAE5] p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
                      <FileText className="w-5 h-5 text-[#1D4ED8]" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#1F1F1F]">Legal Documents</h2>
                      <p className="text-xs text-[#666666]">Markdown published to PlookPinto app</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setActiveDoc("terms")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        activeDoc === "terms"
                          ? "bg-[#2E7D32] text-white border-[#2E7D32]"
                          : "bg-white text-[#424242] border-[#E5EAE5]"
                      }`}
                    >
                      Terms of Service
                    </button>
                    <button
                      onClick={() => setActiveDoc("privacy")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        activeDoc === "privacy"
                          ? "bg-[#2E7D32] text-white border-[#2E7D32]"
                          : "bg-white text-[#424242] border-[#E5EAE5]"
                      }`}
                    >
                      Privacy Policy (PDPA)
                    </button>
                  </div>
                </div>

                <textarea
                  rows={10}
                  value={activeDoc === "terms" ? policy.terms_markdown : policy.privacy_markdown}
                  onChange={(e) =>
                    setPolicy(
                      activeDoc === "terms"
                        ? { ...policy, terms_markdown: e.target.value }
                        : { ...policy, privacy_markdown: e.target.value }
                    )
                  }
                  className="w-full p-4 rounded-xl bg-[#F9FBF9] border border-[#E5EAE5] font-mono text-xs text-[#1F1F1F] focus:outline-none focus:bg-white focus:border-[#2E7D32]"
                />
              </div>
            </div>

            {/* Reviews Moderation */}
            <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#1F1F1F]">Product Reviews Moderation</h2>
                <span className="text-xs font-semibold text-[#1B5E20] bg-[#E8F5E9] px-3 py-1 rounded-full">
                  {reviews.length} Reviews
                </span>
              </div>
              {reviews.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#666666]">
                  No customer reviews recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-[#EEEEEE]">
                  {reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-[#F6FAF6]"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs text-[#666666]">
                          <span className="font-semibold text-[#1F1F1F]">{rev.product_name}</span>
                          <span>·</span>
                          <span>{rev.customer_name}</span>
                          <span className="inline-flex items-center gap-0.5 text-[#B45309] font-semibold">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            {rev.rating}
                          </span>
                        </div>
                        <p className="text-sm text-[#424242]">{rev.comment || "(No comment)"}</p>
                      </div>
                      <button
                        onClick={() => handleToggleReview(rev)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border shrink-0 ${
                          rev.is_hidden
                            ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                            : "bg-white text-[#D92D20] border-[#FECACA] hover:bg-[#FEECEB]"
                        }`}
                      >
                        {rev.is_hidden ? (
                          <>
                            <Eye className="w-3.5 h-3.5" /> Restore
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5" /> Hide
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Account Moderation */}
            <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#1F1F1F]">Recent Accounts Moderation</h2>
                <span className="text-xs text-[#666666]">Showing latest {users.length} users</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                      <th className="py-3 px-6">Username</th>
                      <th className="py-3 px-6">Email</th>
                      <th className="py-3 px-6">Role</th>
                      <th className="py-3 px-6">Status</th>
                      <th className="py-3 px-6 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEEEEE] text-sm">
                    {users.slice(0, 10).map((u) => (
                      <tr key={u.id} className="hover:bg-[#F6FAF6]">
                        <td className="py-3 px-6 font-semibold text-[#1F1F1F]">@{u.username}</td>
                        <td className="py-3 px-6 text-[#424242]">{u.email}</td>
                        <td className="py-3 px-6 capitalize text-[#666666]">{u.role}</td>
                        <td className="py-3 px-6">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                              u.status === "suspended"
                                ? "bg-[#FEECEB] text-[#D92D20] border-[#FECACA]"
                                : "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                            }`}
                          >
                            {u.status === "suspended" ? "Suspended" : "Active"}
                          </span>
                        </td>
                        <td className="py-3 px-6 text-right">
                          <button
                            onClick={() => handleToggleUser(u)}
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold border ${
                              u.status === "suspended"
                                ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                                : "bg-white text-[#D92D20] border-[#FECACA] hover:bg-[#FEECEB]"
                            }`}
                          >
                            {u.status === "suspended" ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" /> Activate
                              </>
                            ) : (
                              <>
                                <UserX className="w-3.5 h-3.5" /> Suspend
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
