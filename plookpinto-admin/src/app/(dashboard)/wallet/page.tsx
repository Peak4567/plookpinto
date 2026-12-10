"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Wallet,
  KeyRound,
  PlusCircle,
  MinusCircle,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  Search,
  Save,
  Zap,
} from "lucide-react";
import {
  getWalletAdminData,
  adjustUserWalletAction,
  savePaymentGatewayAction,
  verifyPaymentGatewayAction,
  type WalletUserRow,
  type WalletTransactionRow,
  type WalletTopupRow,
  type PaymentGatewayItem,
  type WalletGatewayProvider,
} from "@/app/actions/wallet";

export default function WalletAdminPage() {
  const [tab, setTab] = useState<"wallets" | "gateways">("wallets");
  const [users, setUsers] = useState<WalletUserRow[]>([]);
  const [transactions, setTransactions] = useState<WalletTransactionRow[]>([]);
  const [topups, setTopups] = useState<WalletTopupRow[]>([]);
  const [gateways, setGateways] = useState<PaymentGatewayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Wallet Adjustment Form
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<number | "">("");
  const [adjustType, setAdjustType] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Gateway Credential Forms
  const [kbankEnabled, setKbankEnabled] = useState(false);
  const [kbankSandbox, setKbankSandbox] = useState(true);
  const [kbankCreds, setKbankCreds] = useState({
    consumer_id: "",
    consumer_secret: "",
    partner_id: "",
    partner_secret: "",
    merchant_id: "",
    terminal_id: "",
    base_url: "https://openapi-sandbox.kasikornbank.com",
  });

  const [tmnEnabled, setTmnEnabled] = useState(false);
  const [tmnSandbox, setTmnSandbox] = useState(true);
  const [tmnCreds, setTmnCreds] = useState({
    api_token: "",
    app_id: "",
    app_secret: "",
    merchant_id: "",
    base_url: "https://api-sandbox.truemoney.com",
  });
  const [savingGw, setSavingGw] = useState<WalletGatewayProvider | null>(null);
  const [verifyingGw, setVerifyingGw] = useState<WalletGatewayProvider | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await getWalletAdminData();
    setUsers(res.users);
    setTransactions(res.transactions);
    setTopups(res.topups);
    setGateways(res.gateways);
    setError(res.error);

    const kbank = res.gateways.find((g) => g.provider === "kbank_qr");
    if (kbank) {
      setKbankEnabled(kbank.enabled);
      setKbankSandbox(kbank.is_sandbox);
      setKbankCreds((prev) => ({
        ...prev,
        consumer_id: kbank.config_summary?.consumer_id || prev.consumer_id,
        partner_id: kbank.config_summary?.partner_id || prev.partner_id,
        merchant_id: kbank.config_summary?.merchant_id || prev.merchant_id,
        terminal_id: kbank.config_summary?.terminal_id || prev.terminal_id,
        base_url: kbank.config_summary?.base_url || prev.base_url,
      }));
    }
    const tmn = res.gateways.find((g) => g.provider === "truemoney_qr");
    if (tmn) {
      setTmnEnabled(tmn.enabled);
      setTmnSandbox(tmn.is_sandbox);
      setTmnCreds((prev) => ({
        ...prev,
        app_id: tmn.config_summary?.app_id || prev.app_id,
        merchant_id: tmn.config_summary?.merchant_id || prev.merchant_id,
        base_url: tmn.config_summary?.base_url || prev.base_url,
      }));
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "gateways") setTab("gateways");
    }
    loadData();
  }, [loadData]);

  const showToast = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  };

  const handleAdjustWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = Number(selectedUserId);
    const amt = Number(amount);
    if (!uid) return showToast("err", "Please select a customer account.");
    if (!Number.isFinite(amt) || amt <= 0) return showToast("err", "Enter a valid amount greater than 0.");

    setSubmitting(true);
    const res = await adjustUserWalletAction({
      userId: uid,
      amount: amt,
      type: adjustType,
      reason: reason.trim() || (adjustType === "credit" ? "Admin Wallet Top-Up" : "Admin Wallet Adjustment"),
    });
    setSubmitting(false);

    if (!res.success) {
      showToast("err", res.error || "Failed to adjust wallet balance.");
      return;
    }
    showToast(
      "ok",
      `Wallet updated successfully! New balance: ฿${Number(res.newBalance ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}`
    );
    setAmount("");
    setReason("");
    await loadData();
  };

  const handleSaveGateway = async (provider: WalletGatewayProvider) => {
    setSavingGw(provider);
    const isKbank = provider === "kbank_qr";
    const rawCreds = isKbank ? kbankCreds : tmnCreds;
    const filtered: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawCreds)) {
      if (v.trim()) filtered[k] = v.trim();
    }

    const res = await savePaymentGatewayAction({
      provider,
      enabled: isKbank ? kbankEnabled : tmnEnabled,
      isSandbox: isKbank ? kbankSandbox : tmnSandbox,
      credentials: filtered,
    });
    setSavingGw(null);

    if (!res.success) {
      showToast("err", res.error || "Failed to save gateway configuration.");
      return;
    }
    showToast("ok", `${isKbank ? "KBank QR" : "TrueMoney QR"} settings saved. Click "Verify Connection" to activate.`);
    await loadData();
  };

  const handleVerifyGateway = async (provider: WalletGatewayProvider) => {
    setVerifyingGw(provider);
    const res = await verifyPaymentGatewayAction(provider);
    setVerifyingGw(null);
    showToast(res.ready ? "ok" : "err", res.message);
    await loadData();
  };

  const totalBalance = users.reduce((sum, u) => sum + u.wallet_balance, 0);
  const filteredUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.username.toLowerCase().includes(q) ||
      (u.email || "").toLowerCase().includes(q) ||
      `${u.first_name || ""} ${u.last_name || ""}`.toLowerCase().includes(q)
    );
  });

  const renderGatewayBadge = (gw?: PaymentGatewayItem) => {
    if (!gw || gw.last_check_status === "unconfigured") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]">
          <Clock className="w-3 h-3" />
          Waiting for Token
        </span>
      );
    }
    if (gw.ready) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]">
          <CheckCircle2 className="w-3 h-3" />
          Active & Ready
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#FEECEB] text-[#D92D20] border border-[#FECACA]">
        <AlertCircle className="w-3 h-3" />
        Verification Required
      </span>
    );
  };

  const kbankGw = gateways.find((g) => g.provider === "kbank_qr");
  const tmnGw = gateways.find((g) => g.provider === "truemoney_qr");

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Wallet & Payment Gateways
          </h1>
          <p className="text-xs text-[#666666] mt-0.5">
            Credit or deduct customer wallet balances and manage Kasikornbank (KBank QR) & TrueMoney QR tokens.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-white p-1 rounded-xl border border-[#E5EAE5]">
            <button
              type="button"
              onClick={() => setTab("wallets")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                tab === "wallets"
                  ? "bg-[#2E7D32] text-white"
                  : "text-[#666666] hover:text-[#1F1F1F]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Customer Wallets</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("gateways")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                tab === "gateways"
                  ? "bg-[#2E7D32] text-white"
                  : "text-[#666666] hover:text-[#1F1F1F]"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>QR Gateway Tokens</span>
            </button>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] transition cursor-pointer"
            title="Refresh"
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

      {error && (
        <div className="p-3.5 rounded-xl bg-[#FEECEB] border border-[#FECACA] text-[#D92D20] text-xs font-medium">
          {error}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#666666]">Total Customer Wallet Balance</div>
          <div className="text-2xl font-bold text-[#2E7D32] mt-1">
            ฿{totalBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-[#666666] mt-1">Across {users.length} accounts</div>
        </div>
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#666666]">KBank QR Payment</div>
          <div className="mt-2">{renderGatewayBadge(kbankGw)}</div>
          <div className="text-[11px] text-[#666666] mt-1.5">
            {kbankGw?.last_check_message || "Enter KBank credentials in QR Gateway Tokens"}
          </div>
        </div>
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#666666]">TrueMoney Wallet QR</div>
          <div className="mt-2">{renderGatewayBadge(tmnGw)}</div>
          <div className="text-[11px] text-[#666666] mt-1.5">
            {tmnGw?.last_check_message || "Enter TrueMoney token in QR Gateway Tokens"}
          </div>
        </div>
      </div>

      {tab === "wallets" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Adjust Balance Form */}
          <form
            onSubmit={handleAdjustWallet}
            className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs space-y-4 h-fit"
          >
            <div>
              <h2 className="text-sm font-bold text-[#1F1F1F]">Adjust Customer Wallet</h2>
              <p className="text-[11px] text-[#666666]">
                Instantly credit or deduct funds directly in Supabase
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                Select Account
              </label>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value ? Number(e.target.value) : "")}
                required
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
              >
                <option value="">-- Choose user --</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    @{u.username} ({u.email || "No email"}) — ฿{u.wallet_balance.toFixed(2)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">Action</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustType("credit")}
                  className={`py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    adjustType === "credit"
                      ? "bg-[#E8F5E9] border-[#2E7D32] text-[#1B5E20]"
                      : "bg-[#F6F6F6] border-[#E5EAE5] text-[#666666]"
                  }`}
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Credit (+)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustType("debit")}
                  className={`py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    adjustType === "debit"
                      ? "bg-[#FEECEB] border-[#D92D20] text-[#D92D20]"
                      : "bg-[#F6F6F6] border-[#E5EAE5] text-[#666666]"
                  }`}
                >
                  <MinusCircle className="w-4 h-4" />
                  <span>Debit (-)</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                Amount (THB)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 500"
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-sm font-semibold text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
              />
              <div className="flex gap-1.5 mt-2">
                {[100, 300, 500, 1000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAmount(String(v))}
                    className="px-2.5 py-1 rounded-lg bg-[#F6F6F6] hover:bg-[#E8F5E9] text-[11px] font-semibold text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] cursor-pointer"
                  >
                    +฿{v}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#424242] mb-1.5">
                Reason / Note
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Counter cash deposit"
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-bold transition cursor-pointer disabled:opacity-60"
            >
              {submitting ? "Updating Wallet..." : "Confirm Balance Update"}
            </button>
          </form>

          {/* Right: User Balances + Ledger */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white border border-[#E5EAE5] rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EEEEEE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#1F1F1F]">Customer Balances</h2>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#9E9E9E]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter by username or email..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
                  />
                </div>
              </div>
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F6F7F6] border-b border-[#EEEEEE] text-[11px] font-bold uppercase text-[#666666]">
                      <th className="px-5 py-3">User</th>
                      <th className="px-5 py-3">Role</th>
                      <th className="px-5 py-3 text-right">Wallet Balance</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEEEEE]">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-[#F8FBF8]">
                        <td className="px-5 py-3">
                          <div className="font-semibold text-[#1F1F1F]">@{u.username}</div>
                          <div className="text-[11px] text-[#666666]">{u.email || "-"}</div>
                        </td>
                        <td className="px-5 py-3 capitalize text-[#424242]">{u.level}</td>
                        <td className="px-5 py-3 text-right font-bold text-[#2E7D32]">
                          ฿{u.wallet_balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedUserId(u.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#E8F5E9] hover:bg-[#DDF3D9] text-[#1B5E20] font-semibold text-[11px] cursor-pointer"
                          >
                            Select
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Transaction History */}
            <div className="bg-white border border-[#E5EAE5] rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EEEEEE] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1F1F1F]">Recent Wallet Ledger</h2>
                <span className="text-[11px] text-[#666666]">{transactions.length} entries</span>
              </div>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F6F7F6] border-b border-[#EEEEEE] text-[11px] font-bold uppercase text-[#666666]">
                      <th className="px-5 py-2.5">User</th>
                      <th className="px-5 py-2.5">Reason</th>
                      <th className="px-5 py-2.5 text-right">Amount</th>
                      <th className="px-5 py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEEEEE]">
                    {transactions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-5 py-8 text-center text-[#666666]">
                          No wallet transactions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      transactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-[#F8FBF8]">
                          <td className="px-5 py-3 font-semibold text-[#1F1F1F]">@{tx.username}</td>
                          <td className="px-5 py-3 text-[#424242]">{tx.reason || tx.type}</td>
                          <td
                            className={`px-5 py-3 text-right font-bold ${
                              tx.type === "credit" ? "text-[#2E7D32]" : "text-[#D92D20]"
                            }`}
                          >
                            {tx.type === "credit" ? "+" : "-"}฿
                            {Math.abs(tx.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 text-right text-[#666666]">
                            {tx.created_at ? new Date(tx.created_at).toLocaleString("en-US") : "-"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* QR Gateway Token Configuration Tab */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* KBank QR Card */}
          <div className="bg-white border border-[#E5EAE5] rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">
                  Kasikornbank (KBank QR Payment)
                </h2>
                <p className="text-xs text-[#666666] mt-0.5">
                  Configure OAuth2 Consumer credentials to enable instant KBank QR top-ups in the mobile app.
                </p>
              </div>
              {renderGatewayBadge(kbankGw)}
            </div>

            <div className="flex items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1F1F1F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={kbankEnabled}
                  onChange={(e) => setKbankEnabled(e.target.checked)}
                  className="accent-[#2E7D32]"
                />
                Enable KBank QR
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#666666] cursor-pointer">
                <input
                  type="checkbox"
                  checked={kbankSandbox}
                  onChange={(e) => setKbankSandbox(e.target.checked)}
                  className="accent-[#2E7D32]"
                />
                Sandbox Mode
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ["consumer_id", "Consumer ID / API Key"],
                ["consumer_secret", "Consumer Secret"],
                ["partner_id", "Partner ID"],
                ["partner_secret", "Partner Secret"],
                ["merchant_id", "Merchant ID"],
                ["terminal_id", "Terminal ID"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="block text-[11px] font-semibold text-[#424242] mb-1">
                    {label}
                  </label>
                  <input
                    type={key.includes("secret") ? "password" : "text"}
                    value={(kbankCreds as any)[key]}
                    onChange={(e) => setKbankCreds((p) => ({ ...p, [key]: e.target.value }))}
                    placeholder={`Enter ${label}`}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#424242] mb-1">API Base URL</label>
              <input
                type="text"
                value={kbankCreds.base_url}
                onChange={(e) => setKbankCreds((p) => ({ ...p, base_url: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs font-mono text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => handleSaveGateway("kbank_qr")}
                disabled={savingGw === "kbank_qr"}
                className="flex-1 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingGw === "kbank_qr" ? "Saving..." : "Save KBank Credentials"}</span>
              </button>
              <button
                type="button"
                onClick={() => handleVerifyGateway("kbank_qr")}
                disabled={verifyingGw === "kbank_qr"}
                className="px-4 py-2.5 rounded-xl bg-[#E8F5E9] hover:bg-[#DDF3D9] text-[#1B5E20] border border-[#C8E6C9] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{verifyingGw === "kbank_qr" ? "Testing..." : "Verify Connection"}</span>
              </button>
            </div>
          </div>

          {/* TrueMoney QR Card */}
          <div className="bg-white border border-[#E5EAE5] rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#1F1F1F]">TrueMoney Wallet QR</h2>
                <p className="text-xs text-[#666666] mt-0.5">
                  Enter TrueMoney API Token or App credentials to activate instant TrueMoney QR top-ups.
                </p>
              </div>
              {renderGatewayBadge(tmnGw)}
            </div>

            <div className="flex items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1F1F1F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={tmnEnabled}
                  onChange={(e) => setTmnEnabled(e.target.checked)}
                  className="accent-[#2E7D32]"
                />
                Enable TrueMoney QR
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#666666] cursor-pointer">
                <input
                  type="checkbox"
                  checked={tmnSandbox}
                  onChange={(e) => setTmnSandbox(e.target.checked)}
                  className="accent-[#2E7D32]"
                />
                Sandbox Mode
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ["api_token", "TrueMoney API Token"],
                ["merchant_id", "Merchant ID"],
                ["app_id", "App ID"],
                ["app_secret", "App Secret"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="block text-[11px] font-semibold text-[#424242] mb-1">
                    {label}
                  </label>
                  <input
                    type={key.includes("secret") || key.includes("token") ? "password" : "text"}
                    value={(tmnCreds as any)[key]}
                    onChange={(e) => setTmnCreds((p) => ({ ...p, [key]: e.target.value }))}
                    placeholder={`Enter ${label}`}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#424242] mb-1">API Base URL</label>
              <input
                type="text"
                value={tmnCreds.base_url}
                onChange={(e) => setTmnCreds((p) => ({ ...p, base_url: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-xs font-mono text-[#1F1F1F] focus:bg-white focus:border-[#2E7D32] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => handleSaveGateway("truemoney_qr")}
                disabled={savingGw === "truemoney_qr"}
                className="flex-1 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingGw === "truemoney_qr" ? "Saving..." : "Save TrueMoney Token"}</span>
              </button>
              <button
                type="button"
                onClick={() => handleVerifyGateway("truemoney_qr")}
                disabled={verifyingGw === "truemoney_qr"}
                className="px-4 py-2.5 rounded-xl bg-[#E8F5E9] hover:bg-[#DDF3D9] text-[#1B5E20] border border-[#C8E6C9] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{verifyingGw === "truemoney_qr" ? "Testing..." : "Verify Connection"}</span>
              </button>
            </div>
          </div>

          {/* QR Top-Up Requests Table */}
          <div className="lg:col-span-2 bg-white border border-[#E5EAE5] rounded-2xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEEEEE] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2E7D32]" />
                <h2 className="text-sm font-bold text-[#1F1F1F]">QR Top-Up Requests</h2>
              </div>
              <span className="text-[11px] text-[#666666]">{topups.length} records</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F6F7F6] border-b border-[#EEEEEE] text-[11px] font-bold uppercase text-[#666666]">
                    <th className="px-5 py-2.5">ID</th>
                    <th className="px-5 py-2.5">User</th>
                    <th className="px-5 py-2.5">Provider</th>
                    <th className="px-5 py-2.5">Amount</th>
                    <th className="px-5 py-2.5">Status</th>
                    <th className="px-5 py-2.5 text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEEEE]">
                  {topups.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[#666666]">
                        No QR top-up requests yet. Once a gateway token is active, customer QR requests appear here.
                      </td>
                    </tr>
                  ) : (
                    topups.map((tp) => (
                      <tr key={tp.id} className="hover:bg-[#F8FBF8]">
                        <td className="px-5 py-3 font-mono font-semibold text-[#1B5E20]">#{tp.id}</td>
                        <td className="px-5 py-3 font-medium text-[#1F1F1F]">@{tp.username}</td>
                        <td className="px-5 py-3 uppercase text-[#424242]">{tp.provider}</td>
                        <td className="px-5 py-3 font-bold text-[#1F1F1F]">
                          ฿{tp.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 capitalize">{tp.status}</td>
                        <td className="px-5 py-3 text-right text-[#666666]">
                          {tp.created_at ? new Date(tp.created_at).toLocaleString("en-US") : "-"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
