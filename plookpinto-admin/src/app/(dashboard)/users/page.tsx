"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Users,
  UserPlus,
  Search,
  RefreshCw,
  ShieldCheck,
  Store,
  Wallet,
  Ban,
  CheckCircle2,
  AlertCircle,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getPlatformUsers,
  createPlatformUserAction,
  updateUserStatusAction,
  updateUserRoleAction,
} from "@/app/actions/users";
import {
  filterPlatformUsers,
  type PlatformUserRecord,
  type UserTabFilter,
  type AccountLevel,
} from "@/lib/users/types";

export default function UsersPage() {
  const [users, setUsers] = useState<PlatformUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<UserTabFilter>("all");
  const [actorEmail, setActorEmail] = useState("plookpinto@admin.com");
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

  const [newUser, setNewUser] = useState({
    email: "",
    password: "",
    first_name: "",
    last_name: "",
    phone: "",
    level: "user" as AccountLevel,
    admin_role_id: "support_staff",
  });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await getPlatformUsers();
    setUsers(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
    const sb = createClient();
    sb.auth
      .getUser()
      .then(({ data }) => {
        if (data?.user?.email) setActorEmail(data.user.email);
      })
      .catch(() => {});
  }, [loadData]);

  const showMsg = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await createPlatformUserAction(newUser);
    setSaving(false);
    if (!res.success) {
      showMsg("err", res.error || "Failed to create user.");
      return;
    }
    showMsg("ok", `Account ${newUser.email} created successfully.`);
    setShowAddModal(false);
    setNewUser({
      email: "",
      password: "",
      first_name: "",
      last_name: "",
      phone: "",
      level: "user",
      admin_role_id: "support_staff",
    });
    await loadData();
  };

  const handleToggleStatus = async (u: PlatformUserRecord) => {
    const next = u.status === "active" ? "suspended" : "active";
    const res = await updateUserStatusAction(actorEmail, u.id, next);
    if (!res.success) {
      showMsg("err", res.error || "Failed to update account status.");
      return;
    }
    showMsg("ok", `User @${u.username} is now ${next}.`);
    await loadData();
  };

  const handleChangeLevel = async (u: PlatformUserRecord, nextLevel: AccountLevel) => {
    const res = await updateUserRoleAction(
      actorEmail,
      u.id,
      nextLevel,
      nextLevel === "admin" ? "support_staff" : null
    );
    if (!res.success) {
      showMsg("err", res.error || "Failed to update role.");
      return;
    }
    showMsg("ok", `Updated @${u.username} role to ${nextLevel}.`);
    await loadData();
  };

  const filtered = filterPlatformUsers(users, { query, tab });
  const adminCount = users.filter((u) => u.level === "admin" || u.level === "staff").length;
  const shopOwners = users.filter((u) => Boolean(u.shop_name)).length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Users & Accounts
          </h1>
          <p className="text-xs text-[#666666] mt-0.5">
            Manage live PlookPinto buyers, student farmers, operations staff, and administrators.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold transition cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add User</span>
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === "ok"
              ? "bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]"
              : "bg-[#FEECEB] border-[#FECACA] text-[#D92D20]"
          }`}
        >
          {toast.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#DDF3D9] text-[#1B5E20] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#666666] font-medium">Total Accounts</div>
            <div className="text-2xl font-bold text-[#1F1F1F]">{users.length}</div>
          </div>
        </div>
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#FFF1C2] text-[#B45309] flex items-center justify-center">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#666666] font-medium">Linked Shop Owners</div>
            <div className="text-2xl font-bold text-[#1F1F1F]">{shopOwners}</div>
          </div>
        </div>
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#DBEAFE] text-[#1D4ED8] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[#666666] font-medium">Admins & Staff</div>
            <div className="text-2xl font-bold text-[#1F1F1F]">{adminCount}</div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-[#E5EAE5] rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-[#EEEEEE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-[#F6F6F6] p-1 rounded-xl border border-[#EEEEEE]">
            {[
              { id: "all" as const, label: `All (${users.length})` },
              { id: "users" as const, label: "Customers & Sellers" },
              { id: "admins_staff" as const, label: "Admins & Staff" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  tab === item.id
                    ? "bg-[#2E7D32] text-white"
                    : "text-[#666666] hover:text-[#1F1F1F]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9E9E9E]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, username..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F6F7F6] border-b border-[#EEEEEE] text-[11px] font-bold uppercase text-[#666666]">
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Role / Level</th>
                <th className="px-5 py-3">Shop</th>
                <th className="px-5 py-3 text-right">Wallet</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#666666]">
                    Loading live users from Supabase...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#666666]">
                    No users matched your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F8FBF8] transition">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#1F1F1F]">
                        {u.first_name} {u.last_name}
                      </div>
                      <div className="text-[11px] text-[#666666]">
                        @{u.username} · {u.email || "No email"}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <select
                        value={u.level}
                        onChange={(e) => handleChangeLevel(u, e.target.value as AccountLevel)}
                        className="px-2.5 py-1 rounded-lg bg-[#F6F6F6] border border-[#E5EAE5] text-xs font-semibold text-[#1F1F1F] focus:border-[#2E7D32] focus:outline-none"
                      >
                        <option value="user">User</option>
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                      </select>
                      <div className="text-[10px] text-[#666666] mt-0.5">{u.role_name}</div>
                    </td>
                    <td className="px-5 py-3.5 text-[#424242]">{u.shop_name || "—"}</td>
                    <td className="px-5 py-3.5 text-right font-bold text-[#2E7D32]">
                      <span className="inline-flex items-center gap-1">
                        <Wallet className="w-3 h-3" />
                        ฿{u.wallet_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          u.status === "active"
                            ? "bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]"
                            : "bg-[#FEECEB] text-[#D92D20] border border-[#FECACA]"
                        }`}
                      >
                        {u.status === "active" ? "Active" : "Suspended"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(u)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition ${
                          u.status === "active"
                            ? "bg-white hover:bg-[#FEECEB] text-[#D92D20] border-[#FECACA]"
                            : "bg-[#E8F5E9] hover:bg-[#DDF3D9] text-[#1B5E20] border-[#C8E6C9]"
                        }`}
                      >
                        {u.status === "active" ? <Ban className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                        <span>{u.status === "active" ? "Suspend" : "Activate"}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add User Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5EAE5] rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-[#1F1F1F]">Create New Account</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-[#666666] hover:text-[#1F1F1F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1">First Name</label>
                  <input
                    required
                    value={newUser.first_name}
                    onChange={(e) => setNewUser((p) => ({ ...p, first_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1">Last Name</label>
                  <input
                    required
                    value={newUser.last_name}
                    onChange={(e) => setNewUser((p) => ({ ...p, last_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={newUser.email}
                  onChange={(e) => setNewUser((p) => ({ ...p, email: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424242] mb-1">
                  Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newUser.password}
                  onChange={(e) => setNewUser((p) => ({ ...p, password: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1">Phone</label>
                  <input
                    value={newUser.phone}
                    onChange={(e) => setNewUser((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="0812345678"
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424242] mb-1">Account Level</label>
                  <select
                    value={newUser.level}
                    onChange={(e) => setNewUser((p) => ({ ...p, level: e.target.value as AccountLevel }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs"
                  >
                    <option value="user">Customer / Seller</option>
                    <option value="staff">Staff QC</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#F6F6F6] text-[#424242] text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? "Creating..." : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
