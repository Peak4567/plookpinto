"use client";

import { useState, useEffect } from "react";
import { SettingsNav } from "@/components/layout/settings-nav";
import {
  getDatabaseHealthDiagnostics,
  type DatabaseHealthReport,
} from "@/app/actions/health";
import {
  Database,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Server,
  Zap,
  Table,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  ExternalLink,
  Code2,
  Terminal,
} from "lucide-react";

export default function DatabaseHealthSettingsPage() {
  const [report, setReport] = useState<DatabaseHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const fetchDiagnostics = async () => {
    setLoading(true);
    try {
      const res = await getDatabaseHealthDiagnostics();
      if (res.data) {
        setReport(res.data);
      }
    } catch (err) {
      console.error("Failed to load health report:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiagnostics();
  }, []);

  const handleCopy = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2500);
  };

  const getStatusBadge = (status: "healthy" | "degraded" | "error") => {
    switch (status) {
      case "healthy":
        return {
          icon: CheckCircle2,
          text: "ระบบและฐานข้อมูลเชื่อมต่อสมบูรณ์",
          subtext: "All Services Operational",
          badgeClass:
            "bg-[#45B887]/15 text-[#45B887] border-[#45B887]/30",
        };
      case "degraded":
        return {
          icon: AlertTriangle,
          text: "เชื่อมต่อได้ - พร้อมใช้งานแต่มีคำแนะนำ",
          subtext: "Operational with Recommendations",
          badgeClass:
            "bg-amber-500/15 text-amber-500 border-amber-500/30",
        };
      case "error":
        return {
          icon: XCircle,
          text: "พบข้อผิดพลาดในการเชื่อมต่อหรือสิทธิ์ตาราง",
          subtext: "Connection or Permission Issue",
          badgeClass:
            "bg-rose-500/15 text-rose-500 border-rose-500/30",
        };
    }
  };

  const activeBadge = report
    ? getStatusBadge(report.overallStatus)
    : {
        icon: RefreshCw,
        text: "กำลังตรวจสอบสุขภาพระบบ...",
        subtext: "Checking Telemetry...",
        badgeClass: "bg-[#202020] text-[#858585] border-[#2A2A2A]",
      };
  const StatusIcon = activeBadge.icon;

  const accessibleTablesCount =
    report?.tables.filter((t) => t.accessible).length || 0;
  const totalTablesCount = report?.tables.length || 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <SettingsNav />

      {/* 1. Header Card with Live Status & Trigger */}
      <div className="bg-white dark:bg-[#191919] p-6 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shadow-none ${activeBadge.badgeClass}`}
            >
              <StatusIcon className="w-3.5 h-3.5 animate-pulse" />
              <span>{activeBadge.text}</span>
            </span>
            {report?.checkedAt && (
              <span className="text-xs text-slate-400 dark:text-[#858585]">
                • ตรวจสอบล่าสุดเมื่อ {report.checkedAt}
              </span>
            )}
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-[#F5F5F5] tracking-tight flex items-center gap-2">
            <Database className="w-5 h-5 text-emerald-600 dark:text-[#45B887]" />
            สถานะการเชื่อมต่อ Supabase & ฐานข้อมูล (Database & Infra)
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#858585] mt-1">
            รายงานความพร้อมของ Supabase REST API, ตรวจสอบสิทธิ์ระดับตาราง PostgreSQL และแนะนำคำสั่งแก้ไข
          </p>
        </div>

        <button
          type="button"
          onClick={fetchDiagnostics}
          disabled={loading}
          className="px-4 py-2.5 bg-white dark:bg-[#202020] hover:bg-slate-100 dark:hover:bg-[#303030] text-slate-800 dark:text-[#F5F5F5] border border-slate-200 dark:border-[#2A2A2A] rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-none disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-emerald-500" : ""}`} />
          <span>{loading ? "กำลังตรวจสอบ..." : "ทดสอบการเชื่อมต่อใหม่"}</span>
        </button>
      </div>

      {/* 2. 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: API Endpoint */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-[#858585]">
            <span>Supabase API</span>
            <Server className="w-4 h-4 text-[#5B8DEF]" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-[#F5F5F5] truncate">
            {report?.apiConnected ? "Connected (200 OK)" : "Disconnected"}
          </div>
          <div className="text-[11px] font-mono text-slate-400 dark:text-[#858585] truncate">
            ID: {report?.projectId || "ppuuyzsyroexgoluabon"}
          </div>
        </div>

        {/* Card 2: Latency */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-[#858585]">
            <span>ความเร็วตอบสนอง (Latency)</span>
            <Zap className="w-4 h-4 text-[#45B887]" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-[#F5F5F5]">
            {report?.latencyMs ? `${report.latencyMs} ms` : "0 ms"}
          </div>
          <div className="text-[11px] text-slate-400 dark:text-[#858585]">
            {report && report.latencyMs < 150
              ? "ความเร็วดีเยี่ยม (Optimal)"
              : "อยู่ในเกณฑ์ปกติ"}
          </div>
        </div>

        {/* Card 3: Table Accessibility */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-[#858585]">
            <span>ตารางหลักในระบบ</span>
            <Table className="w-4 h-4 text-[#70C8B0]" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-[#F5F5F5]">
            {accessibleTablesCount} / {totalTablesCount} ตาราง
          </div>
          <div className="text-[11px] text-slate-400 dark:text-[#858585]">
            {accessibleTablesCount === totalTablesCount
              ? "เข้าถึงได้ครบทุกตาราง"
              : "มีบางตารางถูกจำกัดสิทธิ์"}
          </div>
        </div>

        {/* Card 4: Service Role Key */}
        <div className="bg-white dark:bg-[#191919] p-5 rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-[#858585]">
            <span>Service Role Key</span>
            <KeyRound className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-[#F5F5F5]">
            {report?.serviceRoleKeyConfigured ? "พร้อมใช้งาน (Configured)" : "ยังไม่ได้ระบุ (Missing)"}
          </div>
          <div className="text-[11px] text-slate-400 dark:text-[#858585]">
            {report?.serviceRoleKeyConfigured
              ? "สิทธิ์ GoTrue Admin พร้อม"
              : "จำเป็นสำหรับสร้างผู้ใช้ใหม่"}
          </div>
        </div>
      </div>

      {/* 3. Actionable Remediation Console (Self-Healing Guidance) */}
      {report?.criticalErrors && report.criticalErrors.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-[#F5F5F5] flex items-center gap-2">
            <Terminal className="w-4 h-4 text-amber-500" />
            <span>คำแนะนำการแก้ไขปัญหา (Actionable Remediation Console)</span>
          </h3>

          <div className="space-y-3">
            {report.criticalErrors.map((err, idx) => (
              <div
                key={idx}
                className="p-5 rounded-2xl bg-white dark:bg-[#191919] border border-amber-500/30 dark:border-amber-500/30 shadow-none space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-amber-600 dark:text-amber-400 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{err.title}</span>
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-[#B8B8B8] mt-1">
                      {err.description}
                    </p>
                  </div>
                  {err.code && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#202020] text-amber-400 border border-amber-500/30">
                      Code: {err.code}
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-700 dark:text-[#F5F5F5] font-semibold flex items-center gap-1.5">
                  <span>แนวทางแก้ไข:</span>
                  <span className="font-normal text-slate-600 dark:text-[#858585]">{err.remediationAction}</span>
                </div>

                {err.remediationSql && (
                  <div className="relative rounded-xl bg-slate-900 dark:bg-[#101010] p-4 border border-slate-700 dark:border-[#2A2A2A] shadow-none">
                    <div className="flex items-center justify-between text-xs text-slate-400 dark:text-[#858585] mb-2 font-mono">
                      <span className="flex items-center gap-1.5">
                        <Code2 className="w-3.5 h-3.5" />
                        คำสั่ง SQL / การตั้งค่าสำหรับแก้ไข:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(err.remediationSql!, idx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#202020] hover:bg-[#303030] text-[#F5F5F5] border border-[#2A2A2A] transition-colors cursor-pointer shadow-none"
                      >
                        {copiedIndex === idx ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-400">คัดลอกแล้ว</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>คัดลอกคำสั่ง</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="text-xs font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap select-all">
                      {err.remediationSql}
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Table Health Checklist Grid */}
      <div className="bg-white dark:bg-[#191919] rounded-2xl border border-slate-200 dark:border-[#2A2A2A] shadow-none overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-[#2A2A2A] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#F5F5F5] flex items-center gap-2">
              <Table className="w-4 h-4 text-emerald-600 dark:text-[#45B887]" />
              <span>การตรวจสอบสิทธิ์และการเข้าถึงตาราง (Table Health Checklist)</span>
            </h3>
            <p className="text-xs text-slate-400 dark:text-[#858585] mt-0.5">
              ตรวจสอบสิทธิ์การอ่าน (SELECT Grant) และจำนวนแถวของข้อมูลจริงใน PostgreSQL
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#202020] text-[#B8B8B8] border border-[#2A2A2A]">
            {accessibleTablesCount} / {totalTablesCount} ตารางปกติ
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#2A2A2A] text-slate-400 dark:text-[#858585] bg-slate-50/50 dark:bg-[#202020] font-semibold">
                <th className="py-3 px-5">ชื่อตาราง (Table Name)</th>
                <th className="py-3 px-5">บทบาทในระบบ (Module)</th>
                <th className="py-3 px-5">สิทธิ์การเข้าถึง (Access Grant)</th>
                <th className="py-3 px-5">จำนวนข้อมูลจริง (Row Count)</th>
                <th className="py-3 px-5 text-right">สถานะ (Status)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-700 dark:text-[#F5F5F5]">
              {report?.tables.map((tbl) => (
                <tr
                  key={tbl.tableName}
                  className="hover:bg-slate-50/80 dark:hover:bg-[#303030]/60 transition-colors"
                >
                  <td className="py-3.5 px-5 font-mono font-bold text-slate-900 dark:text-[#F5F5F5]">
                    public.{tbl.tableName}
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-[#B8B8B8]">
                    {tbl.label}
                  </td>
                  <td className="py-3.5 px-5">
                    {tbl.accessible ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#45B887]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>เข้าถึงได้ปกติ (SELECT OK)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>ถูกปฏิเสธสิทธิ์ (Access Denied)</span>
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-slate-800 dark:text-[#F5F5F5]">
                    {tbl.rowCount.toLocaleString()} แถว
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-none ${
                        tbl.accessible
                          ? "bg-[#45B887]/15 text-[#45B887] border-[#45B887]/30"
                          : "bg-rose-500/15 text-rose-500 border-rose-500/30"
                      }`}
                    >
                      {tbl.accessible ? "พร้อมใช้งาน" : "ต้องแก้ไขสิทธิ์"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
