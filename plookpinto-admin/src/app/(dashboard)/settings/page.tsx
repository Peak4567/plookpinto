"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  Users,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
} from "lucide-react";
import { SettingsNav } from "@/components/layout/settings-nav";
import {
  getAdminUsers,
  getRolePermissions,
  saveRolePermissions,
  updateAdminRole,
  updateAdminStatus,
} from "@/app/actions/rbac";
import {
  type AdminUser,
  type AdminRoleId,
  type ModulePermission,
  type PermissionAction,
  PLATFORM_MODULES,
} from "@/lib/rbac/permissions";
import { createClient } from "@/lib/supabase/client";

const ROLE_OPTIONS: { id: AdminRoleId; label: string; desc: string }[] = [
  { id: "super_admin", label: "Super Admin", desc: "Full access across all modules and security" },
  { id: "audit_manager", label: "Shop Review Manager", desc: "Farm onboarding, audits, and KRI QC" },
  { id: "finance", label: "Finance & Payouts", desc: "Slips, wallet top-ups, and farmer payouts" },
  { id: "support_staff", label: "Support Staff", desc: "Store chat, order tracking, and issue claims" },
];

export default function SettingsRbacPage() {
  const [actorEmail, setActorEmail] = useState("plookpinto@admin.com");
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [selectedRole, setSelectedRole] = useState<AdminRoleId>("super_admin");
  const [permissions, setPermissions] = useState<Record<string, ModulePermission>>({});
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [loadingPerms, setLoadingPerms] = useState(true);
  const [savingPerms, setSavingPerms] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.email) setActorEmail(data.user.email);
    });
  }, []);

  const loadAdmins = useCallback(async () => {
    setLoadingAdmins(true);
    const res = await getAdminUsers();
    if (res.error) {
      setToast({ type: "error", text: res.error });
    } else {
      setAdmins(res.data);
    }
    setLoadingAdmins(false);
  }, []);

  const loadPerms = useCallback(async (role: AdminRoleId) => {
    setLoadingPerms(true);
    const res = await getRolePermissions(role);
    if (res.error) {
      setToast({ type: "error", text: res.error });
    } else {
      setPermissions(res.data);
    }
    setLoadingPerms(false);
  }, []);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  useEffect(() => {
    loadPerms(selectedRole);
  }, [selectedRole, loadPerms]);

  const togglePerm = (moduleKey: string, action: PermissionAction) => {
    setPermissions((prev) => ({
      ...prev,
      [moduleKey]: {
        ...(prev[moduleKey] || {
          can_read: false,
          can_write: false,
          can_approve: false,
          can_delete: false,
        }),
        [action]: !prev[moduleKey]?.[action],
      },
    }));
  };

  const handleSaveMatrix = async () => {
    setSavingPerms(true);
    setToast(null);
    const res = await saveRolePermissions(selectedRole, permissions);
    setSavingPerms(false);
    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to save RBAC matrix." });
      return;
    }
    setToast({
      type: "success",
      text: `Saved permission matrix for role "${selectedRole}" to Supabase.`,
    });
  };

  const handleRoleChange = async (userId: number, newRole: string) => {
    setBusyUserId(userId);
    setToast(null);
    const res = await updateAdminRole(actorEmail, userId, newRole);
    setBusyUserId(null);
    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to update admin role." });
      return;
    }
    setToast({ type: "success", text: "Administrator role updated in Supabase." });
    await loadAdmins();
  };

  const handleStatusToggle = async (user: AdminUser) => {
    const nextStatus = user.status === "suspended" ? "active" : "suspended";
    setBusyUserId(user.id);
    setToast(null);
    const res = await updateAdminStatus(actorEmail, user.id, nextStatus);
    setBusyUserId(null);
    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to update admin status." });
      return;
    }
    setToast({
      type: "success",
      text: `Admin ${user.email} is now ${nextStatus}.`,
    });
    await loadAdmins();
  };

  return (
    <div>
      <SettingsNav />

      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
              Roles & Access Control (RBAC)
            </h1>
            <p className="text-sm text-[#666666] mt-0.5">
              Manage Pinto Agri-Hub administrators and fine-grained 4-dimension permissions across 11 modules.
            </p>
          </div>
          <button
            onClick={() => {
              loadAdmins();
              loadPerms(selectedRole);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#1F1F1F] hover:bg-[#F2FBF3] transition-colors"
          >
            <RefreshCw className="w-4 h-4 text-[#2E7D32]" />
            Refresh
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

        {/* Admin Team Table */}
        <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#DDF3D9] flex items-center justify-center">
                <Users className="w-4 h-4 text-[#2E7D32]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">Administrator Accounts</h2>
                <p className="text-xs text-[#666666]">
                  Signed in as <span className="font-semibold text-[#1B5E20]">{actorEmail}</span>
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#1B5E20] bg-[#E8F5E9] px-3 py-1 rounded-full">
              {admins.length} Admins
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                  <th className="py-3 px-6">Admin</th>
                  <th className="py-3 px-6">Department</th>
                  <th className="py-3 px-6">Assigned Role</th>
                  <th className="py-3 px-6">Status</th>
                  <th className="py-3 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEE] text-sm">
                {loadingAdmins ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#666666]">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                      Loading administrators...
                    </td>
                  </tr>
                ) : admins.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#666666]">
                      No administrator accounts found.
                    </td>
                  </tr>
                ) : (
                  admins.map((admin) => (
                    <tr key={admin.id} className="hover:bg-[#F6FAF6]">
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-[#1F1F1F]">
                          {[admin.first_name, admin.last_name].filter(Boolean).join(" ") ||
                            admin.username}
                        </p>
                        <p className="text-xs text-[#666666]">{admin.email}</p>
                      </td>
                      <td className="py-3.5 px-6 text-[#424242]">{admin.department || "Operations"}</td>
                      <td className="py-3.5 px-6">
                        <select
                          value={admin.admin_role_id}
                          disabled={busyUserId === admin.id}
                          onChange={(e) => handleRoleChange(admin.id, e.target.value)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#E5EAE5] text-xs font-semibold text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-6">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            admin.status === "suspended"
                              ? "bg-[#FEECEB] text-[#D92D20] border-[#FECACA]"
                              : "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]"
                          }`}
                        >
                          {admin.status === "suspended" ? "Suspended" : "Active"}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <button
                          onClick={() => handleStatusToggle(admin)}
                          disabled={busyUserId === admin.id}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                            admin.status === "suspended"
                              ? "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9] hover:bg-[#DDF3D9]"
                              : "bg-white text-[#D92D20] border-[#FECACA] hover:bg-[#FEECEB]"
                          }`}
                        >
                          {admin.status === "suspended" ? "Reactivate" : "Suspend"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Permission Matrix */}
        <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#DBEAFE] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">
                  Role Permission Matrix
                </h2>
                <p className="text-xs text-[#666666]">
                  Configure Read, Write, Approve, and Delete rights per role.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {ROLE_OPTIONS.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setSelectedRole(r.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    selectedRole === r.id
                      ? "bg-[#2E7D32] text-white border-[#2E7D32]"
                      : "bg-white text-[#424242] border-[#E5EAE5] hover:bg-[#F2FBF3]"
                  }`}
                >
                  {r.label}
                </button>
              ))}
              <button
                onClick={handleSaveMatrix}
                disabled={savingPerms || loadingPerms}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#1B5E20] hover:bg-[#144718] text-white text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {savingPerms ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save Matrix
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                  <th className="py-3 px-6">Platform Module</th>
                  <th className="py-3 px-4 text-center">Read</th>
                  <th className="py-3 px-4 text-center">Write</th>
                  <th className="py-3 px-4 text-center">Approve</th>
                  <th className="py-3 px-4 text-center">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEE] text-sm">
                {loadingPerms ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#666666]">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                      Loading permission matrix...
                    </td>
                  </tr>
                ) : (
                  PLATFORM_MODULES.map((mod) => {
                    const p = permissions[mod.key] || {
                      can_read: false,
                      can_write: false,
                      can_approve: false,
                      can_delete: false,
                    };
                    return (
                      <tr key={mod.key} className="hover:bg-[#F6FAF6]">
                        <td className="py-3 px-6 font-medium text-[#1F1F1F]">{mod.label}</td>
                        {(
                          ["can_read", "can_write", "can_approve", "can_delete"] as PermissionAction[]
                        ).map((act) => (
                          <td key={act} className="py-3 px-4 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(p[act])}
                              onChange={() => togglePerm(mod.key, act)}
                              className="w-4 h-4 rounded accent-[#2E7D32] cursor-pointer"
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
