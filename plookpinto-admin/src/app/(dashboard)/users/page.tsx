"use client";

import { useState, useEffect, useTransition } from "react";
import {
  type PlatformUserRecord,
  type AccountLevel,
  type AccountStatus,
  type UserTabFilter,
  filterPlatformUsers,
} from "@/lib/users/types";
import {
  getPlatformUsers,
  createPlatformUserAction,
  updateUserStatusAction,
  updateUserRoleAction,
} from "@/app/actions/users";
import {
  Users,
  UserPlus,
  Search,
  CheckCircle2,
  AlertTriangle,
  MoreVertical,
  ShieldAlert,
  Loader2,
  X,
  Eye,
  EyeOff,
  UserCheck,
  UserX,
  Shield,
  Wallet,
  Store,
  Calendar,
  Phone,
  Mail,
  RefreshCw,
} from "lucide-react";

export default function UsersPage() {
  const [users, setUsers] = useState<PlatformUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();

  // Filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<UserTabFilter>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AccountStatus>("all");
  const [levelFilter, setLevelFilter] = useState<"all" | AccountLevel>("all");

  // Notifications state
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  // Active popover / modals state
  const [activeMenuUserId, setActiveMenuUserId] = useState<number | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [detailUser, setDetailUser] = useState<PlatformUserRecord | null>(null);

  // Add User Form State
  const [addForm, setAddForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    password: "",
    phone: "",
    level: "user" as AccountLevel,
    admin_role_id: "support_staff",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    const { data, error } = await getPlatformUsers();
    if (error) {
      setFeedbackError(error);
    } else {
      setUsers(data);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  // Filtered users calculation
  const filteredUsers = filterPlatformUsers(users, {
    query: searchQuery,
    tab: activeTab,
    status: statusFilter,
    level: levelFilter,
  });

  // KPI Calculations
  const totalCount = users.length;
  const normalUsersCount = users.filter((u) => u.level === "user").length;
  const adminStaffCount = users.filter((u) => u.level === "admin" || u.level === "staff").length;
  const suspendedCount = users.filter((u) => u.status === "suspended").length;

  const handleToggleStatus = (targetUser: PlatformUserRecord) => {
    setActiveMenuUserId(null);
    const nextStatus: AccountStatus = targetUser.status === "active" ? "suspended" : "active";

    startTransition(async () => {
      const res = await updateUserStatusAction("plookpinto@admin.com", targetUser.id, nextStatus);
      if (!res.success) {
        setFeedbackError(res.error || "ไม่สามารถเปลี่ยนสถานะได้");
        setTimeout(() => setFeedbackError(null), 5000);
      } else {
        setFeedbackSuccess(`เปลี่ยนสถานะบัญชี ${targetUser.first_name} เป็น ${nextStatus} เรียบร้อย`);
        setTimeout(() => setFeedbackSuccess(null), 4000);
        await loadData();
      }
    });
  };

  const handleChangeRole = (targetUser: PlatformUserRecord, newLevel: AccountLevel, roleId?: string) => {
    setActiveMenuUserId(null);
    startTransition(async () => {
      const res = await updateUserRoleAction("plookpinto@admin.com", targetUser.id, newLevel, roleId);
      if (!res.success) {
        setFeedbackError(res.error || "ไม่สามารถเปลี่ยนระดับบทบาทได้");
        setTimeout(() => setFeedbackError(null), 5000);
      } else {
        setFeedbackSuccess(`เปลี่ยนระดับบทบาท ${targetUser.first_name} เป็น ${newLevel} เรียบร้อย`);
        setTimeout(() => setFeedbackSuccess(null), 4000);
        await loadData();
      }
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSubmitting(true);

    const res = await createPlatformUserAction({
      first_name: addForm.first_name,
      last_name: addForm.last_name,
      email: addForm.email,
      password: addForm.password,
      phone: addForm.phone,
      level: addForm.level,
      admin_role_id: addForm.level === "admin" ? addForm.admin_role_id : null,
    });

    setFormSubmitting(false);

    if (!res.success) {
      setFormError(res.error || "เกิดข้อผิดพลาดในการสร้างบัญชี");
    } else {
      setIsAddModalOpen(false);
      setAddForm({
        first_name: "",
        last_name: "",
        email: "",
        password: "",
        phone: "",
        level: "user",
        admin_role_id: "support_staff",
      });
      setFeedbackSuccess("เพิ่มผู้ใช้งานใหม่เข้าสู่ระบบเรียบร้อยแล้ว");
      setTimeout(() => setFeedbackSuccess(null), 4000);
      await loadData();
    }
  };

  const getRoleBadge = (user: PlatformUserRecord) => {
    if (user.level === "admin") {
      if (user.admin_role_id === "super_admin") {
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
            Super Admin
          </span>
        );
      }
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
          {user.role_name || "Admin"}
        </span>
      );
    }
    if (user.level === "staff") {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          Staff เจ้าหน้าที่
        </span>
      );
    }
    if (user.shop_name) {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          เกษตรกร / ร้านค้า
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600">
        ผู้ซื้อทั่วไป
      </span>
    );
  };

  const getAvatarInitials = (user: PlatformUserRecord) => {
    const f = user.first_name ? user.first_name.charAt(0) : "U";
    const l = user.last_name ? user.last_name.charAt(0) : "";
    return `${f}${l}`.toUpperCase();
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Alert Notifications */}
      {feedbackSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-emerald-800 dark:text-emerald-300 text-sm shadow-none animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">{feedbackSuccess}</span>
        </div>
      )}

      {feedbackError && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-center gap-3 text-rose-800 dark:text-rose-300 text-sm shadow-none animate-in fade-in">
          <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span className="font-medium">{feedbackError}</span>
        </div>
      )}

      {/* 1. Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shadow-none">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                จัดการรายชื่อผู้ใช้ (Platform User Directory)
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ศูนย์กลางการจัดการบัญชีผู้ซื้อ เกษตรกร เจ้าหน้าที่ และผู้ดูแลระบบทั้งหมด
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            title="รีเฟรชข้อมูล"
            className="p-2.5 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#303030] cursor-pointer transition shadow-none"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-emerald-600" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-semibold shadow-none transition cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>+ เพิ่มผู้ใช้ใหม่</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">ผู้ใช้ทั้งหมด</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5">{totalCount}</div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-1">ทุกระดับบัญชี</div>
        </div>

        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">เกษตรกร & ผู้ซื้อ</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5">{normalUsersCount}</div>
          <div className="text-[11px] text-sky-600 dark:text-sky-400 font-medium mt-1">ผู้ใช้ทั่วไป (Level: User)</div>
        </div>

        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">เจ้าหน้าที่ & แอดมิน</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5">{adminStaffCount}</div>
          <div className="text-[11px] text-purple-600 dark:text-purple-400 font-medium mt-1">ผู้บริหารและทีมปฏิบัติการ</div>
        </div>

        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">ระงับการใช้งาน</div>
          <div className={`text-2xl font-bold mt-1.5 ${suspendedCount > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"}`}>
            {suspendedCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">สถานะ Suspended</div>
        </div>
      </div>

      {/* 3. Filter Bar & Tabs */}
      <div className="bg-white dark:bg-[#191919] p-4 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-4">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-[#2A2A2A] pb-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer select-none ${
              activeTab === "all"
                ? "bg-[#00875a] text-white shadow-none"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#202020]"
            }`}
          >
            ผู้ใช้ทั้งหมด ({totalCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer select-none ${
              activeTab === "users"
                ? "bg-[#00875a] text-white shadow-none"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#202020]"
            }`}
          >
            เกษตรกร & ผู้ซื้อ ({normalUsersCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("admins_staff")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer select-none ${
              activeTab === "admins_staff"
                ? "bg-[#00875a] text-white shadow-none"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#202020]"
            }`}
          >
            เจ้าหน้าที่ & แอดมิน ({adminStaffCount})
          </button>
        </div>

        {/* Inputs & Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          {/* Search Box */}
          <div className="sm:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาด้วยชื่อ, อีเมล, เบอร์โทร, ชื่อร้าน หรือ username..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
            />
          </div>

          {/* Level Filter */}
          <div className="sm:col-span-3">
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as any)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
            >
              <option value="all">ระดับทั้งหมด (All Levels)</option>
              <option value="user">ผู้ใช้ทั่วไป (User)</option>
              <option value="staff">เจ้าหน้าที่ (Staff)</option>
              <option value="admin">ผู้ดูแลระบบ (Admin)</option>
            </select>
          </div>

          {/* Status Filter */}
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
            >
              <option value="all">สถานะทั้งหมด (All Status)</option>
              <option value="active">Active (ปกติ)</option>
              <option value="suspended">Suspended (ระงับชั่วคราว)</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. Users Data Table */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-[#202020] border-b border-slate-100 dark:border-[#2A2A2A] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3.5 px-6">ผู้ใช้งาน</th>
                <th className="py-3.5 px-6">ระดับ / บทบาท</th>
                <th className="py-3.5 px-6">เบอร์โทรศัพท์</th>
                <th className="py-3.5 px-6">ฟาร์ม / กระเป๋าเงิน</th>
                <th className="py-3.5 px-6">วันที่ลงทะเบียน</th>
                <th className="py-3.5 px-6">สถานะ</th>
                <th className="py-3.5 px-6 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-slate-300 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto text-emerald-600 mb-2" />
                    กำลังโหลดรายชื่อผู้ใช้...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 dark:text-slate-500">
                    {users.length === 0
                      ? "ไม่พบข้อมูลผู้ใช้งานในระบบ Supabase"
                      : "ไม่พบผู้ใช้งานที่ตรงตามเงื่อนไขการค้นหา"}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u, idx) => (
                  <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-[#303030]/60 transition">
                    {/* User Profile */}
                    <td className="py-4 px-6 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-emerald-600 dark:bg-emerald-700 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-none">
                        {getAvatarInitials(u)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {u.first_name} {u.last_name}
                        </div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 font-normal truncate">
                          {u.email || `@${u.username}`}
                        </div>
                      </div>
                    </td>

                    {/* Role Badge */}
                    <td className="py-4 px-6">{getRoleBadge(u)}</td>

                    {/* Phone */}
                    <td className="py-4 px-6 text-slate-600 dark:text-slate-300">
                      {u.phone !== "-" ? (
                        <span className="flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{u.phone}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>

                    {/* Shop / Wallet Balance */}
                    <td className="py-4 px-6">
                      {u.shop_name ? (
                        <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold truncate max-w-[180px]">
                          <Store className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{u.shop_name}</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                          <Wallet className="w-3.5 h-3.5 text-slate-400" />
                          <span>฿{u.wallet_balance.toLocaleString()}</span>
                        </div>
                      )}
                    </td>

                    {/* Created Date */}
                    <td className="py-4 px-6 text-slate-500 dark:text-slate-400 text-[11px]">
                      {u.created_at}
                    </td>

                    {/* Status */}
                    <td className="py-4 px-6">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          u.status === "active"
                            ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${u.status === "active" ? "bg-emerald-500" : "bg-rose-500"}`} />
                        <span>{u.status === "active" ? "Active" : "Suspended"}</span>
                      </span>
                    </td>

                    {/* Actions Menu */}
                    <td className="py-4 px-6 text-right relative">
                      <button
                        type="button"
                        onClick={() => setActiveMenuUserId(activeMenuUserId === u.id ? null : u.id)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {/* Dropdown Popover */}
                      {activeMenuUserId === u.id && (
                        <div className="absolute right-6 mt-1 w-48 bg-white dark:bg-[#191919] rounded-xl shadow-none border border-slate-200 dark:border-[#2A2A2A] py-1.5 z-40 animate-in fade-in zoom-in-95 duration-100 text-left">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMenuUserId(null);
                              setDetailUser(u);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-slate-400" />
                            <span>ดูโปรไฟล์บัญชี</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleStatus(u)}
                            className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer ${
                              u.status === "active" ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {u.status === "active" ? (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                <span>ระงับการใช้งาน</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>ปลดระงับการใช้งาน</span>
                              </>
                            )}
                          </button>

                          <div className="border-t border-slate-100 dark:border-[#2A2A2A] my-1" />

                          <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                            เปลี่ยนระดับ
                          </div>
                          <button
                            type="button"
                            onClick={() => handleChangeRole(u, "user")}
                            className="w-full px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer text-left"
                          >
                            เป็นผู้ใช้ทั่วไป (User)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChangeRole(u, "staff")}
                            className="w-full px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer text-left"
                          >
                            เป็นเจ้าหน้าที่ (Staff)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChangeRole(u, "admin", "audit_manager")}
                            className="w-full px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#303030] cursor-pointer text-left"
                          >
                            เป็นแอดมิน (Audit Manager)
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Add User Modal Dialog */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-white dark:bg-[#191919] rounded-3xl shadow-none border border-slate-200 dark:border-[#2A2A2A] overflow-hidden">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-100 dark:border-[#2A2A2A] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shadow-none">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">เพิ่มผู้ใช้งานใหม่เข้าสู่ระบบ</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">สร้างบัญชีผู้ซื้อ เกษตรกร เจ้าหน้าที่ หรือผู้ดูแลระบบ</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-400 hover:text-slate-600 dark:hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              {formError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 shadow-none">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    ชื่อจริง <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="เช่น สมศักดิ์"
                    value={addForm.first_name}
                    onChange={(e) => setAddForm({ ...addForm, first_name: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    นามสกุล <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="เช่น มั่นคง"
                    value={addForm.last_name}
                    onChange={(e) => setAddForm({ ...addForm, last_name: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  อีเมล (Email) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={addForm.email}
                  onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  รหัสผ่านตั้งต้น (Temporary Password) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    placeholder="อย่างน้อย 6 ตัวอักษร"
                    value={addForm.password}
                    onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
                    className="w-full px-3.5 py-2 pr-10 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  เบอร์โทรศัพท์ (ไม่บังคับ)
                </label>
                <input
                  type="tel"
                  placeholder="เช่น 081-234-5678"
                  value={addForm.phone}
                  onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    ระดับผู้ใช้งาน (Level)
                  </label>
                  <select
                    value={addForm.level}
                    onChange={(e) => setAddForm({ ...addForm, level: e.target.value as AccountLevel })}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                  >
                    <option value="user">ผู้ใช้งานทั่วไป / เกษตรกร (User)</option>
                    <option value="staff">เจ้าหน้าที่ปฏิบัติการ (Staff)</option>
                    <option value="admin">ผู้ดูแลระบบ (Admin)</option>
                  </select>
                </div>

                {addForm.level === "admin" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      บทบาทแอดมิน (Admin Role)
                    </label>
                    <select
                      value={addForm.admin_role_id}
                      onChange={(e) => setAddForm({ ...addForm, admin_role_id: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 transition shadow-none"
                    >
                      <option value="audit_manager">Audit Manager (ตรวจรับรอง)</option>
                      <option value="finance">Finance (การเงิน & บัญชี)</option>
                      <option value="support_staff">Support Staff (ฝ่ายบริการ)</option>
                      <option value="super_admin">Super Admin (ผู้บริหาร)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Modal Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-[#2A2A2A]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#2A2A2A] text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#303030] cursor-pointer transition shadow-none"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00875a] hover:bg-[#00704a] text-white text-xs font-semibold shadow-none transition cursor-pointer disabled:opacity-60"
                >
                  {formSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>สร้างบัญชีผู้ใช้</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. User Profile Detail Modal */}
      {detailUser && (
        <div className="fixed inset-0 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white dark:bg-[#191919] rounded-3xl shadow-none border border-slate-200 dark:border-[#2A2A2A] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2A2A2A] pb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>ข้อมูลโปรไฟล์ผู้ใช้งาน</span>
              </h3>
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-400 hover:text-slate-600 dark:hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Profile Hero */}
            <div className="flex items-center gap-4 bg-slate-50 dark:bg-[#202020] p-4 rounded-2xl border border-slate-100 dark:border-[#2A2A2A] shadow-none">
              <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-lg shadow-none shrink-0">
                {getAvatarInitials(detailUser)}
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {detailUser.first_name} {detailUser.last_name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  @{detailUser.username}
                </div>
                <div className="mt-1.5">{getRoleBadge(detailUser)}</div>
              </div>
            </div>

            {/* Details List */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/60 dark:bg-[#202020]/60 border border-transparent dark:border-white/[0.04]">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5" />
                  <span>อีเมล</span>
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">{detailUser.email || "-"}</span>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/60 dark:bg-[#202020]/60 border border-transparent dark:border-white/[0.04]">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5" />
                  <span>เบอร์โทรศัพท์</span>
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">{detailUser.phone}</span>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/60 dark:bg-[#202020]/60 border border-transparent dark:border-white/[0.04]">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>ยอดเงินกระเป๋าเงิน (Wallet)</span>
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  ฿{detailUser.wallet_balance.toLocaleString()}
                </span>
              </div>

              {detailUser.shop_name && (
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/60 dark:bg-[#202020]/60 border border-transparent dark:border-white/[0.04]">
                  <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <Store className="w-3.5 h-3.5" />
                    <span>ร้านค้าสวนเกษตร</span>
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">{detailUser.shop_name}</span>
                </div>
              )}

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/60 dark:bg-[#202020]/60 border border-transparent dark:border-white/[0.04]">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>วันที่ลงทะเบียน</span>
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">{detailUser.created_at}</span>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-[#202020] hover:bg-slate-200 dark:hover:bg-[#303030] text-slate-800 dark:text-white text-xs font-semibold transition cursor-pointer shadow-none border border-slate-200 dark:border-[#2A2A2A]"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

