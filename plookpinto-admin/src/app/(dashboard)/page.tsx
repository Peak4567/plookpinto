"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  TrendingUp,
  Package,
  Store,
  ShieldCheck,
  RefreshCw,
  ArrowUpRight,
  Wallet,
  ShoppingBag,
  Users,
  Thermometer,
  CheckCircle2,
  Clock,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import {
  getDashboardOverviewStats,
  type DashboardOverviewStats,
  type ChartTimeframe,
} from "@/app/actions/dashboard";

export default function OverviewPage() {
  const [stats, setStats] = useState<DashboardOverviewStats | null>(null);
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("monthly");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await getDashboardOverviewStats();
    setStats(res.data);
    setError(res.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeChartData = stats?.chartData?.[timeframe] || [];

  const kpiCards = [
    {
      label: "Total GMV Revenue",
      value: stats?.gmvRevenue ?? "฿0",
      delta: stats?.gmvDelta ?? "0 orders",
      icon: TrendingUp,
      tileBg: "bg-[#DDF3D9]",
      tileFg: "text-[#1B5E20]",
      href: "/orders",
    },
    {
      label: "Active Inventory",
      value: stats?.inboundTonnage ?? "0 Units",
      delta: stats?.tonnageDelta ?? "0 SKUs",
      icon: Package,
      tileBg: "bg-[#FFF1C2]",
      tileFg: "text-[#B45309]",
      href: "/products",
    },
    {
      label: "Active Farms & Stores",
      value: stats?.activeFarms ?? "0 Farms",
      delta: stats?.farmsDelta ?? "0 users",
      icon: Store,
      tileBg: "bg-[#FFDCE7]",
      tileFg: "text-[#BE185D]",
      href: "/stores",
    },
    {
      label: "Cold-Chain QC Pass",
      value: stats?.qcPassRate ?? "100%",
      delta: stats?.qcDelta ?? "Live QC",
      icon: ShieldCheck,
      tileBg: "bg-[#DBEAFE]",
      tileFg: "text-[#1D4ED8]",
      href: "/kri",
    },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9] mb-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2E7D32]" />
            Live Supabase Telemetry
          </div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Overview Dashboard
          </h1>
          <p className="text-xs text-[#666666] mt-0.5">
            Real-time marketplace revenue, farm activity, and cold-chain operations across Pinto Agri-Hub.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            href="/wallet"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold transition"
          >
            <Wallet className="w-4 h-4" />
            <span>Wallet & Gateways</span>
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#1B5E20] border border-[#E5EAE5] text-xs font-semibold transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-[#FEECEB] border border-[#FECACA] text-[#D92D20] text-xs font-medium">
          Error loading live metrics: {error}
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              href={kpi.href}
              className="bg-white border border-[#E5EAE5] hover:border-[#2E7D32]/50 rounded-2xl p-5 shadow-xs transition group"
            >
              <div className="flex items-center justify-between mb-3">
                <div className={`w-10 h-10 rounded-xl ${kpi.tileBg} ${kpi.tileFg} flex items-center justify-center`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#E8F5E9] text-[#1B5E20]">
                  {kpi.delta}
                  <ArrowUpRight className="w-3 h-3 opacity-70 group-hover:translate-x-0.5 transition" />
                </span>
              </div>
              <div className="text-xs font-medium text-[#666666]">{kpi.label}</div>
              <div className="text-2xl font-bold text-[#1F1F1F] mt-1">
                {loading ? "..." : kpi.value}
              </div>
            </Link>
          );
        })}
      </div>

      {/* Main Chart + Quick Navigation */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-sm font-bold text-[#1F1F1F]">
                Order Produce Volume (Organic vs. Seasonal)
              </h2>
              <p className="text-[11px] text-[#666666] mt-0.5">
                Aggregated directly from live Supabase order_items records
              </p>
            </div>
            <div className="inline-flex bg-[#F6F6F6] p-1 rounded-xl border border-[#EEEEEE]">
              {(["weekly", "monthly", "yearly"] as ChartTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition cursor-pointer ${
                    timeframe === tf
                      ? "bg-[#2E7D32] text-white"
                      : "text-[#666666] hover:text-[#1F1F1F]"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activeChartData} margin={{ top: 5, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEEEEE" vertical={false} />
                <XAxis dataKey="period" tick={{ fill: "#666666", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#666666", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E5EAE5",
                    borderRadius: "12px",
                    fontSize: "12px",
                    color: "#1F1F1F",
                  }}
                />
                <Bar dataKey="organic" name="Organic / GAP" fill="#2E7D32" radius={[6, 6, 0, 0]} />
                <Bar dataKey="seasonal" name="Seasonal Produce" fill="#81C784" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Quick Admin Modules Card */}
        <div className="bg-white border border-[#E5EAE5] rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#1F1F1F] mb-1">Quick Operations</h2>
            <p className="text-[11px] text-[#666666] mb-4">
              Jump directly to common administrative workflows
            </p>
            <div className="space-y-2.5">
              {[
                { title: "Shop Review Queue", desc: "Approve or reject new store applications", href: "/stores/audits", icon: ShieldCheck, badge: "Review" },
                { title: "Wallet & QR Gateways", desc: "Top up customer wallets & configure tokens", href: "/wallet", icon: Wallet, badge: "Finance" },
                { title: "Manage Orders", desc: "Track order statuses and fulfillment", href: "/orders", icon: ShoppingBag, badge: "Live" },
                { title: "User Accounts & Roles", desc: "Manage users, sellers, and admin roles", href: "/users", icon: Users, badge: "RBAC" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#F6F7F6] hover:bg-[#E8F5E9] border border-[#EEEEEE] hover:border-[#C8E6C9] transition group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white border border-[#E5EAE5] text-[#2E7D32] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#1F1F1F] group-hover:text-[#1B5E20] truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[#666666] truncate">{item.desc}</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-[#E5EAE5] text-[#2E7D32] shrink-0">
                      {item.badge}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Live Inbound / Catalog Activity Table */}
      <div className="bg-white border border-[#E5EAE5] rounded-2xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEEEEE] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#1F1F1F]">
              Recent Cold-Chain & Produce Activity
            </h2>
            <p className="text-[11px] text-[#666666]">
              Live records streamed from Supabase database
            </p>
          </div>
          <Link
            href="/reports"
            className="text-xs font-semibold text-[#2E7D32] hover:text-[#1B5E20] hover:underline"
          >
            View all reports →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F6F7F6] border-b border-[#EEEEEE] text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                <th className="px-5 py-3">Ref ID</th>
                <th className="px-5 py-3">Item / Shipment</th>
                <th className="px-5 py-3">Source Farm</th>
                <th className="px-5 py-3">Temp</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE] text-xs">
              {(stats?.inboundFeed || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#666666]">
                    No recent activity recorded yet.
                  </td>
                </tr>
              ) : (
                (stats?.inboundFeed || []).map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBF8] transition">
                    <td className="px-5 py-3.5 font-mono font-semibold text-[#1B5E20]">
                      {item.id}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#1F1F1F]">{item.name}</div>
                      <div className="text-[11px] text-[#666666]">{item.weight}</div>
                    </td>
                    <td className="px-5 py-3.5 text-[#424242]">{item.farm}</td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.tempTag === "warning"
                            ? "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]"
                            : "bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE]"
                        }`}
                      >
                        <Thermometer className="w-3 h-3" />
                        {item.temp}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.statusType === "pass"
                            ? "bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]"
                            : "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]"
                        }`}
                      >
                        {item.statusType === "pass" ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {item.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right text-[#666666]">{item.arrival}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
