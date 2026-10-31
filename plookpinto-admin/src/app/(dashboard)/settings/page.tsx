"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { 
  getAdminUsers, 
  getRolePermissions, 
  saveRolePermissions, 
  updateAdminStatus, 
  updateAdminRole 
} from "@/app/actions/rbac";
import { 
  PLATFORM_MODULES, 
  type ModulePermission, 
  type AdminUser, 
  type AdminRoleId 
} from "@/lib/rbac/permissions";
import { SettingsNav } from "@/components/layout/settings-nav";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { 
  UserPlus, 
  Check, 
  ShieldAlert, 
  Loader2, 
  MoreVertical, 
  Save, 
  Sparkles,
  ChevronDown,
  Palette,
  Users
} from "lucide-react";

const ROLES: { id: AdminRoleId; label: string; department: string }[] = [
  { id: "super_admin", label: "Super Admin", department: "ฝ่ายบริหาร" },
  { id: "audit_manager", label: "Audit Manager", department: "ตรวจรับรองมาตรฐาน" },
  { id: "finance", label: "Finance", department: "การเงิน & บัญชี" },
  { id: "support_staff", label: "Support Staff", department: "ศูนย์บริการลูกค้า" },
];

export default function AdminSettingsPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRole, setSelectedRole] = useState<AdminRoleId>("audit_manager");
  const [permissions, setPermissions] = useState<Record<string, ModulePermission>>({});
  const [savingPerms, setSavingPerms] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Active user action popover state
  const [activeMenuUserId, setActiveMenuUserId] = useState<number | null>(null);

  const loadData = async () => {
    setLoading(true);
    const { data: usersData, error: usersErr } = await getAdminUsers();
    if (usersErr) setActionError(usersErr);
    else setUsers(usersData);

    const { data: permsData, error: permsErr } = await getRolePermissions(selectedRole);
    if (permsErr) setActionError(permsErr);
    else setPermissions(permsData);

    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectRole = async (roleId: AdminRoleId) => {
    setSelectedRole(roleId);
    setLoading(true);
    const { data, error } = await getRolePermissions(roleId);
    if (error) setActionError(error);
    else setPermissions(data);
    setLoading(false);
  };

  const handleTogglePermission = (moduleKey: string, field: keyof ModulePermission) => {
    setPermissions((prev) => {
      const current = prev[moduleKey] || { can_read: false, can_write: false, can_approve: false, can_delete: false };
      return {
        ...prev,
        [moduleKey]: {
          ...current,
          [field]: !current[field],
        },
      };
    });
  };

  const handleSavePermissions = async () => {
    setSavingPerms(true);
    setActionSuccess(null);
    setActionError(null);

    const res = await saveRolePermissions(selectedRole, permissions);
    if (!res.success) {
      setActionError(res.error || "เกิดข้อผิดพลาดในการบันทึกสิทธิ์");
    } else {
      setActionSuccess(`บันทึกสิทธิ์สำหรับบทบาท ${selectedRole} สำเร็จเรียบร้อย`);
      setTimeout(() => setActionSuccess(null), 4000);
    }
    setSavingPerms(false);
  };

  const handleToggleStatus = async (user: AdminUser) => {
    setActiveMenuUserId(null);
    const nextStatus = user.status === "active" ? "suspended" : "active";
    const res = await updateAdminStatus("plookpinto@admin.com", user.id, nextStatus as any);
    if (!res.success) {
      setActionError(res.error || "ไม่สามารถเปลี่ยนสถานะได้");
    } else {
      setActionSuccess(`เปลี่ยนสถานะบัญชี ${user.first_name} เป็น ${nextStatus} สำเร็จ`);
      loadData();
    }
  };

  const handleChangeRole = async (user: AdminUser, newRoleId: string) => {
    setActiveMenuUserId(null);
    const res = await updateAdminRole("plookpinto@admin.com", user.id, newRoleId);
    if (!res.success) {
      setActionError(res.error || "ไม่สามารถเปลี่ยนบทบาทได้");
    } else {
      setActionSuccess(`เปลี่ยนบทบาท ${user.first_name} สำเร็จ`);
      loadData();
    }
  };

  const getRoleBadgeClass = (roleId: string) => {
    switch (roleId) {
      case "super_admin":
        return "bg-purple-100 text-purple-700 border-purple-200";
      case "audit_manager":
        return "bg-sky-100 text-sky-700 border-sky-200";
      case "finance":
        return "bg-emerald-100 text-emerald-700 border-emerald-200";
      case "support_staff":
      default:
        return "bg-slate-100 text-slate-700 border-slate-200";
    }
  };

  const getAvatarInitials = (user: AdminUser) => {
    const f = user.first_name ? user.first_name.charAt(0) : "A";
    const l = user.last_name ? user.last_name.charAt(0) : "D";
    return `${f}${l}`;
  };

  const getAvatarColor = (index: number) => {
    const colors = [
      "bg-emerald-600 text-white",
      "bg-sky-600 text-white",
      "bg-amber-600 text-white",
      "bg-slate-600 text-white",
    ];
    return colors[index % colors.length];
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Subtab Navigation */}
      <SettingsNav />

      {/* Alert Banners */}
      {actionSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-emerald-800 dark:text-emerald-300 text-sm shadow-none animate-in fade-in">
          <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-center gap-3 text-rose-800 dark:text-rose-300 text-sm shadow-none animate-in fade-in">
          <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span className="font-medium">{actionError}</span>
        </div>
      )}

      {/* 0. Theme & Appearance Settings Card */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Palette className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>ธีมและโหมดการแสดงผล (Theme & Appearance)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ระบบบังคับใช้โหมดมืด (Dark Mode Only) ตามข้อกำหนดมาตรฐาน Pinto Agri-Hub (ADR 0008)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#202020] text-[#45B887] border border-[#45B887]/30">
            <span className="w-2 h-2 rounded-full bg-[#45B887]" />
            Dark Mode Enforced
          </span>
          <ThemeToggle variant="inline" />
        </div>
      </div>

      {/* 1. Header Card (#9 refweb) */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            จัดการทีม Admin & สิทธิ์การเข้าถึง (#9)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            บัญชีเจ้าหน้าที่ บทบาท และสิทธิ์รายโมดูล พร้อม Audit Log
          </p>
        </div>
        <Link
          href="/users"
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-semibold shadow-none transition cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>+ เพิ่มผู้ใช้ / แอดมินใหม่</span>
        </Link>
      </div>

      {/* 2. Admin Users Table (#9 refweb) */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-[#202020] border-b border-slate-100 dark:border-[#2A2A2A] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3.5 px-6">เจ้าหน้าที่</th>
                <th className="py-3.5 px-6">บทบาท</th>
                <th className="py-3.5 px-6">ฝ่าย</th>
                <th className="py-3.5 px-6">เข้าสู่ระบบล่าสุด</th>
                <th className="py-3.5 px-6">สถานะ</th>
                <th className="py-3.5 px-6 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300 font-medium">
              {users.map((u, idx) => (
                <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-[#303030]/60 transition">
                  {/* User Column */}
                  <td className="py-4 px-6 flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 shadow-none ${getAvatarColor(idx)}`}>
                      {getAvatarInitials(u)}
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {u.first_name} {u.last_name}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">{u.email}</div>
                    </div>
                  </td>

                  {/* Role Badge */}
                  <td className="py-4 px-6">
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${getRoleBadgeClass(u.admin_role_id)}`}>
                      {u.role_name || u.admin_role_id}
                    </span>
                  </td>

                  {/* Department */}
                  <td className="py-4 px-6 text-slate-600 dark:text-slate-400">{u.department}</td>

                  {/* Last Login */}
                  <td className="py-4 px-6 text-slate-500 dark:text-slate-400 text-[11px]">{u.last_login}</td>

                  {/* Status */}
                  <td className="py-4 px-6">
                    <span
                      className={`font-bold text-xs ${
                        u.status === "active" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {u.status === "active" ? "Active" : "Suspended"}
                    </span>
                  </td>

                  {/* Actions Dropdown */}
                  <td className="py-4 px-6 text-right relative">
                    <button
                      onClick={() => setActiveMenuUserId(activeMenuUserId === u.id ? null : u.id)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2A2A2A] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#303030] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-none"
                    >
                      <span>จัดการ</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>

                    {activeMenuUserId === u.id && (
                      <div className="absolute right-6 top-12 z-20 w-48 bg-white dark:bg-[#191919] rounded-xl shadow-none border border-slate-200 dark:border-[#2A2A2A] py-1.5 text-left animate-in fade-in zoom-in-95">
                        <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase">
                          เปลี่ยนบทบาท (Role)
                        </div>
                        {ROLES.map((r) => (
                          <button
                            key={r.id}
                            onClick={() => handleChangeRole(u, r.id)}
                            className={`w-full px-3 py-1.5 text-xs text-left hover:bg-slate-50 dark:hover:bg-[#303030] flex items-center justify-between cursor-pointer ${
                              u.admin_role_id === r.id ? "text-emerald-600 dark:text-emerald-400 font-bold" : "text-slate-700 dark:text-slate-300"
                            }`}
                          >
                            <span>{r.label}</span>
                            {u.admin_role_id === r.id && <Check className="w-3.5 h-3.5" />}
                          </button>
                        ))}

                        <div className="my-1 border-t border-slate-100 dark:border-[#2A2A2A]" />

                        <button
                          onClick={() => handleToggleStatus(u)}
                          className={`w-full px-3 py-1.5 text-xs text-left hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer font-semibold ${
                            u.status === "active" ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {u.status === "active" ? "ระงับการใช้งาน (Suspend)" : "เปิดใช้งาน (Activate)"}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Granular Matrix Card (#9 refweb) */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none p-6 space-y-6">
        {/* Role Selector Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-[#2A2A2A] pb-5">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                สิทธิ์รายโมดูล: {ROLES.find((r) => r.id === selectedRole)?.label}
              </h3>
              <span className="text-[11px] font-semibold text-slate-400 bg-slate-100 dark:bg-[#202020] px-2.5 py-0.5 rounded-full border border-transparent dark:border-white/[0.06]">
                {ROLES.find((r) => r.id === selectedRole)?.department}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">เลือกบทบาทเพื่อแก้ไขสิทธิ์ · มีผลทันทีหลังบันทึก</p>
          </div>

          <div className="flex items-center gap-3">
            {/* Role Pills */}
            <div className="flex bg-slate-100 dark:bg-[#202020] p-1 rounded-xl text-xs font-semibold border border-transparent dark:border-white/[0.06] shadow-none">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  onClick={() => handleSelectRole(r.id)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer shadow-none ${
                    selectedRole === r.id
                      ? "bg-white dark:bg-[#303030] text-slate-900 dark:text-white font-bold"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {/* Save Button */}
            <button
              onClick={handleSavePermissions}
              disabled={savingPerms}
              className="flex items-center gap-2 px-5 py-2 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-bold shadow-none transition cursor-pointer disabled:opacity-60"
            >
              {savingPerms ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  กำลังบันทึก...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>บันทึกสิทธิ์</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 11-Module Matrix Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-100 dark:border-[#2A2A2A] text-[11px] bg-slate-50/50 dark:bg-[#202020]">
              <tr>
                <th className="py-3 px-4 w-1/3">โมดูล</th>
                <th className="py-3 px-4 text-center">ดูข้อมูล</th>
                <th className="py-3 px-4 text-center">สร้าง/แก้ไข</th>
                <th className="py-3 px-4 text-center">อนุมัติ</th>
                <th className="py-3 px-4 text-center">ลบ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-800 dark:text-slate-200">
              {PLATFORM_MODULES.map((m) => {
                const current = permissions[m.key] || {
                  can_read: false,
                  can_write: false,
                  can_approve: false,
                  can_delete: false,
                };

                return (
                  <tr key={m.key} className="hover:bg-slate-50/60 dark:hover:bg-[#303030]/60 transition">
                    <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white">{m.label}</td>

                    {/* Read */}
                    <td className="py-3.5 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={current.can_read}
                        onChange={() => handleTogglePermission(m.key, "can_read")}
                        className="w-4 h-4 rounded text-[#00875a] focus:ring-[#00875a] border-slate-300 dark:border-slate-600 accent-[#00875a] cursor-pointer"
                      />
                    </td>

                    {/* Write */}
                    <td className="py-3.5 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={current.can_write}
                        onChange={() => handleTogglePermission(m.key, "can_write")}
                        className="w-4 h-4 rounded text-[#00875a] focus:ring-[#00875a] border-slate-300 dark:border-slate-600 accent-[#00875a] cursor-pointer"
                      />
                    </td>

                    {/* Approve */}
                    <td className="py-3.5 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={current.can_approve}
                        onChange={() => handleTogglePermission(m.key, "can_approve")}
                        className="w-4 h-4 rounded text-[#00875a] focus:ring-[#00875a] border-slate-300 dark:border-slate-600 accent-[#00875a] cursor-pointer"
                      />
                    </td>

                    {/* Delete */}
                    <td className="py-3.5 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={current.can_delete}
                        onChange={() => handleTogglePermission(m.key, "can_delete")}
                        className="w-4 h-4 rounded text-[#00875a] focus:ring-[#00875a] border-slate-300 dark:border-slate-600 accent-[#00875a] cursor-pointer"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

