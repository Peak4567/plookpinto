"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Database,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Activity,
  Server,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { SettingsNav } from "@/components/layout/settings-nav";
import {
  getDatabaseHealthDiagnostics,
  type DatabaseHealthReport,
} from "@/app/actions/health";

export default function SettingsDatabasePage() {
  const [report, setReport] = useState<DatabaseHealthReport | null>(null);
  const [loading, setLoading] = useState(true);

  const runDiagnostics = useCallback(async () => {
    setLoading(true);
    const res = await getDatabaseHealthDiagnostics();
    setReport(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    runDiagnostics();
  }, [runDiagnostics]);

  const healthyCount = report ? report.tables.filter((t) => t.accessible).length : 0;
  const totalTables = report ? report.tables.length : 0;

  return (
    <div>
      <SettingsNav />

      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
              Database & Live Supabase Diagnostics
            </h1>
            <p className="text-sm text-[#666666] mt-0.5">
              Real-time connectivity, REST latency, and Row-Level Security verification across all 14 monitored tables.
            </p>
          </div>
          <button
            onClick={runDiagnostics}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors shadow-xs disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Run Live Check
          </button>
        </div>

        {loading && !report ? (
          <div className="bg-white rounded-2xl border border-[#E5EAE5] p-14 text-center text-[#666666]">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-[#2E7D32]" />
            Probing live Supabase database tables...
          </div>
        ) : report ? (
          <>
            {/* Top Status KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
                    Overall Health
                  </span>
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      report.overallStatus === "healthy" ? "bg-[#DDF3D9]" : "bg-[#FFDCE7]"
                    }`}
                  >
                    {report.overallStatus === "healthy" ? (
                      <CheckCircle2 className="w-4 h-4 text-[#2E7D32]" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[#D92D20]" />
                    )}
                  </div>
                </div>
                <p
                  className={`text-2xl font-bold mt-3 capitalize ${
                    report.overallStatus === "healthy" ? "text-[#2E7D32]" : "text-[#D92D20]"
                  }`}
                >
                  {report.overallStatus}
                </p>
                <p className="text-xs text-[#666666] mt-1">Checked at {report.checkedAt}</p>
              </div>

              <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
                    REST API Latency
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
                    <Activity className="w-4 h-4 text-[#1D4ED8]" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{report.latencyMs} ms</p>
                <p className="text-xs text-[#666666] mt-1">Project: {report.projectId}</p>
              </div>

              <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
                    Accessible Tables
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
                    <Database className="w-4 h-4 text-[#2E7D32]" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-[#1F1F1F] mt-3">
                  {healthyCount} / {totalTables}
                </p>
                <p className="text-xs text-[#666666] mt-1">Admin RLS session active</p>
              </div>

              <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
                    Auth Mode
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-[#FFF1C2] flex items-center justify-center">
                    <ShieldCheck className="w-4 h-4 text-[#B45309]" />
                  </div>
                </div>
                <p className="text-base font-bold text-[#1F1F1F] mt-3">
                  {report.serviceRoleKeyConfigured ? "Service Role + SSR" : "Authenticated Admin SSR"}
                </p>
                <p className="text-xs text-[#666666] mt-1">
                  Endpoint: {report.apiConnected ? "Reachable" : "Offline"}
                </p>
              </div>
            </div>

            {/* Critical Errors if any */}
            {report.criticalErrors.length > 0 && (
              <div className="bg-[#FEECEB] border border-[#FECACA] rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#D92D20] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4" />
                  Detected Database Issues ({report.criticalErrors.length})
                </h2>
                <div className="space-y-2">
                  {report.criticalErrors.map((err, i) => (
                    <div key={i} className="bg-white rounded-xl p-3.5 border border-[#FECACA]">
                      <p className="text-sm font-semibold text-[#1F1F1F]">{err.title}</p>
                      <p className="text-xs text-[#666666] mt-0.5">{err.description}</p>
                      <p className="text-xs text-[#D92D20] font-medium mt-1">
                        Action: {err.remediationAction}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Table Matrix */}
            <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Server className="w-4 h-4 text-[#2E7D32]" />
                  <h2 className="text-base font-bold text-[#1F1F1F]">
                    Monitored Supabase Tables ({totalTables})
                  </h2>
                </div>
                <span className="font-mono text-xs text-[#666666]">{report.supabaseUrl}</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                      <th className="py-3 px-6">Table Name</th>
                      <th className="py-3 px-6">Module</th>
                      <th className="py-3 px-6">Live Row Count</th>
                      <th className="py-3 px-6">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEEEEE] text-sm">
                    {report.tables.map((t) => (
                      <tr key={t.tableName} className="hover:bg-[#F6FAF6]">
                        <td className="py-3 px-6 font-mono text-xs font-semibold text-[#1F1F1F]">
                          public.{t.tableName}
                        </td>
                        <td className="py-3 px-6 text-[#424242]">{t.label}</td>
                        <td className="py-3 px-6 font-semibold text-[#1F1F1F]">
                          {t.rowCount.toLocaleString("en-US")} rows
                        </td>
                        <td className="py-3 px-6">
                          {t.accessible ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEECEB] text-[#D92D20] border border-[#FECACA]">
                              <AlertCircle className="w-3.5 h-3.5" /> {t.error || "Error"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
