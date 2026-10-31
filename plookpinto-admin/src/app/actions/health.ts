"use server";

import { createClient } from "@/lib/supabase/server";
import { hasServiceRoleKey } from "@/lib/supabase/admin";

export interface TableHealthCheck {
  tableName: string;
  label: string;
  accessible: boolean;
  rowCount: number;
  error: string | null;
  errorCode?: string;
  suggestedFixSql?: string;
}

export interface CriticalErrorItem {
  title: string;
  description: string;
  code?: string;
  remediationAction: string;
  remediationSql?: string;
}

export interface DatabaseHealthReport {
  overallStatus: "healthy" | "degraded" | "error";
  checkedAt: string;
  supabaseUrl: string;
  projectId: string;
  latencyMs: number;
  apiConnected: boolean;
  dbConnected: boolean;
  serviceRoleKeyConfigured: boolean;
  tables: TableHealthCheck[];
  criticalErrors: CriticalErrorItem[];
}

const MONITORED_TABLES = [
  { name: "users", label: "ผู้ใช้งานและแอดมิน (Platform Users & Admins)" },
  { name: "shops", label: "ร้านค้าและฟาร์มเกษตรกร (Farm Shops)" },
  { name: "products", label: "ผลผลิตและแคตตาล็อก (Produce Catalog)" },
  { name: "orders", label: "คำสั่งซื้อผลผลิต (Produce Orders)" },
  { name: "payments", label: "การชำระเงินและสลิปโอน (Payments & Slips)" },
  { name: "payouts", label: "รอบโอนเงินเกษตรกร (Farmer Payouts)" },
  { name: "tickets", label: "เคสข้อพิพาทและเคลมสินค้า (Issue & Claim Tickets)" },
  { name: "kri_threshold_rules", label: "เกณฑ์ความเสี่ยงและการควบคุมความเย็น (KRI Rules)" },
  { name: "ai_settings", label: "การตั้งค่าโมเดล AI (AI Assistant Settings)" },
  { name: "legal_documents", label: "เอกสารเงื่อนไข & นโยบาย (CMS Legal Documents)" },
  { name: "system_settings", label: "การตั้งค่าระบบ (System Settings)" },
  { name: "shipment_cold_chain_logs", label: "บันทึกห่วงโซ่ความเย็น (Cold-Chain Logs)" },
];

export async function getDatabaseHealthDiagnostics(): Promise<{
  data: DatabaseHealthReport;
  error: string | null;
}> {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ppuuyzsyroexgoluabon.supabase.co";
  const projectId = supabaseUrl.replace("https://", "").split(".")[0] || "ppuuyzsyroexgoluabon";

  let apiConnected = false;
  let latencyMs = 0;
  let dbConnected = false;
  const criticalErrors: CriticalErrorItem[] = [];

  // Tier 1: Ping Supabase REST Endpoint
  const t0 = Date.now();
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/`, {
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      },
      cache: "no-store",
    });
    latencyMs = Date.now() - t0;
    apiConnected = res.ok || res.status < 500;
  } catch (err: any) {
    latencyMs = -1;
    apiConnected = false;
    criticalErrors.push({
      title: "ไม่สามารถเชื่อมต่อ Supabase REST API ได้",
      description: err?.message || "เน็ตเวิร์กขัดข้องหรือไม่สามารถเข้าถึง URL ปลายทางได้",
      remediationAction: "ตรวจสอบสัญญาณอินเทอร์เน็ตและ URL ของ Supabase ใน .env.local",
    });
  }

  // Tier 2 & 3: Database Query & Table Checks
  let tableResults: TableHealthCheck[] = [];
  try {
    const supabase = await createClient();

    tableResults = await Promise.all(
      MONITORED_TABLES.map(async (table) => {
        try {
          const { count, error } = await supabase
            .from(table.name)
            .select("*", { count: "exact", head: true });

          if (error) {
            let suggestedFixSql: string | undefined = undefined;
            const isPermissionError =
              error.code === "42501" ||
              error.message.toLowerCase().includes("permission denied");

            if (isPermissionError) {
              suggestedFixSql = `GRANT SELECT ON TABLE public.${table.name} TO anon, authenticated;`;
              criticalErrors.push({
                title: `สิทธิ์การเข้าถึงตาราง ${table.name} ถูกปฏิเสธ (Permission Denied)`,
                description: `PostgreSQL ส่งกลับรหัสข้อผิดพลาด 42501: ${error.message}`,
                code: error.code || "42501",
                remediationAction: `รันคำสั่ง GRANT สิทธิ์ SELECT ใน Supabase SQL Editor สำหรับตาราง ${table.name}`,
                remediationSql: suggestedFixSql,
              });
            } else {
              criticalErrors.push({
                title: `พบปัญหาในการเข้าถึงตาราง ${table.name}`,
                description: error.message,
                code: error.code,
                remediationAction: "ตรวจสอบโครงสร้างตารางหรือสิทธิ์ในฐานข้อมูล Supabase",
              });
            }

            return {
              tableName: table.name,
              label: table.label,
              accessible: false,
              rowCount: 0,
              error: error.message,
              errorCode: error.code,
              suggestedFixSql,
            };
          }

          dbConnected = true;
          return {
            tableName: table.name,
            label: table.label,
            accessible: true,
            rowCount: typeof count === "number" ? count : 0,
            error: null,
          };
        } catch (itemErr: any) {
          return {
            tableName: table.name,
            label: table.label,
            accessible: false,
            rowCount: 0,
            error: itemErr?.message || "Unknown error",
          };
        }
      })
    );
  } catch (dbErr: any) {
    dbConnected = false;
    criticalErrors.push({
      title: "เชื่อมต่อฐานข้อมูล Supabase ไม่สำเร็จ",
      description: dbErr?.message || "เกิดข้อผิดพลาดในการเริ่มต้น Supabase Client",
      remediationAction: "ตรวจสอบ NEXT_PUBLIC_SUPABASE_URL และ NEXT_PUBLIC_SUPABASE_ANON_KEY",
    });
  }

  // Tier 4: Service Role Key Check
  const serviceRoleKeyConfigured = hasServiceRoleKey();
  if (!serviceRoleKeyConfigured) {
    criticalErrors.push({
      title: "SUPABASE_SERVICE_ROLE_KEY ยังไม่ได้กำหนดใน .env.local",
      description:
        "ระบบยังสามารถทำงานทั่วไปได้ แต่ฟังก์ชันระดับสูงที่ต้องใช้สิทธิ์ GoTrue Admin (เช่น การลงทะเบียนและสร้างผู้ใช้ใหม่ผ่านแอดมิน) จะถูกจำกัดสิทธิ์",
      remediationAction:
        "คัดลอก Service Role Key จาก Supabase Dashboard > Project Settings > API และใส่ใน plookpinto-admin/.env.local",
      remediationSql: `# เพิ่มในไฟล์ plookpinto-admin/.env.local\nSUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6...`,
    });
  }

  // Determine Overall Status
  const hasAccessFailure = tableResults.some((t) => !t.accessible) || !apiConnected;
  let overallStatus: "healthy" | "degraded" | "error" = "healthy";

  if (hasAccessFailure) {
    overallStatus = "error";
  } else if (!serviceRoleKeyConfigured) {
    overallStatus = "degraded";
  }

  const report: DatabaseHealthReport = {
    overallStatus,
    checkedAt: new Date().toLocaleTimeString("th-TH", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }) + " น.",
    supabaseUrl,
    projectId,
    latencyMs: latencyMs > 0 ? latencyMs : 0,
    apiConnected,
    dbConnected,
    serviceRoleKeyConfigured,
    tables: tableResults,
    criticalErrors,
  };

  return { data: report, error: null };
}
