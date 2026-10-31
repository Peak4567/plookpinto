import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

describe("Supabase & Database Health Diagnostics System (TICK-HLTH-01 - TICK-HLTH-04)", () => {
  const dbHealthPagePath = fileURLToPath(
    new URL("../app/(dashboard)/settings/database/page.tsx", import.meta.url)
  );
  const settingsNavPath = fileURLToPath(
    new URL("../components/layout/settings-nav.tsx", import.meta.url)
  );
  const healthActionPath = fileURLToPath(
    new URL("../app/actions/health.ts", import.meta.url)
  );

  const pageContent = fs.readFileSync(dbHealthPagePath, "utf-8");
  const navContent = fs.readFileSync(settingsNavPath, "utf-8");
  const actionContent = fs.readFileSync(healthActionPath, "utf-8");

  describe("Navigation & Tab Integration (TICK-HLTH-02)", () => {
    it("registers 4th tab 'ระบบและฐานข้อมูล (Database & Infra)' linking to /settings/database", () => {
      assert.ok(
        navContent.includes('href: "/settings/database"'),
        "SettingsNav must register /settings/database route"
      );
      assert.ok(
        navContent.includes("ระบบและฐานข้อมูล (Database & Infra)"),
        "SettingsNav must include Thai and English title for database infra tab"
      );
      assert.ok(
        navContent.includes("Database"),
        "SettingsNav must render vector Database icon"
      );
    });

    it("displays live Supabase status indicator badge in SettingsNav", () => {
      assert.ok(
        navContent.includes("Supabase Live"),
        "SettingsNav must display Supabase Live status indicator"
      );
      assert.ok(
        navContent.includes("animate-pulse"),
        "Indicator badge must have pulsing visual cue"
      );
    });
  });

  describe("Diagnostic Server Action Logic (TICK-HLTH-01, TICK-REM-05)", () => {
    it("monitors all core and remediated application tables", () => {
      const monitored = [
        "users",
        "shops",
        "products",
        "orders",
        "payments",
        "payouts",
        "tickets",
        "kri_threshold_rules",
        "ai_settings",
        "legal_documents",
        "system_settings",
        "shipment_cold_chain_logs",
      ];
      for (const table of monitored) {
        assert.ok(
          actionContent.includes(`name: "${table}"`),
          `Health action must monitor public.${table}`
        );
      }
    });

    it("generates actionable SQL remediation for permission errors (code 42501)", () => {
      assert.ok(
        actionContent.includes("GRANT SELECT ON TABLE public."),
        "Health action must generate SQL remediation command for table permission errors"
      );
      assert.ok(
        actionContent.includes("42501") || actionContent.includes("permission denied"),
        "Health action must handle PostgreSQL error code 42501"
      );
    });

    it("audits SUPABASE_SERVICE_ROLE_KEY configuration", () => {
      assert.ok(
        actionContent.includes("hasServiceRoleKey"),
        "Health action must audit hasServiceRoleKey"
      );
      assert.ok(
        actionContent.includes("serviceRoleKeyConfigured"),
        "Health report must include serviceRoleKeyConfigured flag"
      );
    });
  });

  describe("Diagnostics Screen UI & Remediation Console (TICK-HLTH-03)", () => {
    it("renders the 4 metric cards and actionable remediation console", () => {
      assert.ok(
        pageContent.includes("Supabase API"),
        "Must render API Endpoint metric card"
      );
      assert.ok(
        pageContent.includes("ความเร็วตอบสนอง (Latency)"),
        "Must render Latency metric card"
      );
      assert.ok(
        pageContent.includes("ตารางหลักในระบบ"),
        "Must render Table Accessibility metric card"
      );
      assert.ok(
        pageContent.includes("Service Role Key"),
        "Must render Service Role Key metric card"
      );
      assert.ok(
        pageContent.includes("คำแนะนำการแก้ไขปัญหา (Actionable Remediation Console)"),
        "Must render Remediation Console when alerts occur"
      );
    });

    it("provides 1-click SQL copy button with visual feedback", () => {
      assert.ok(
        pageContent.includes("handleCopy"),
        "Remediation console must implement copy handler"
      );
      assert.ok(
        pageContent.includes("คัดลอกคำสั่ง"),
        "Must display Copy button"
      );
      assert.ok(
        pageContent.includes("คัดลอกแล้ว"),
        "Must display Copied confirmation"
      );
    });

    it("displays Table Health Checklist table with row counts and permission status", () => {
      assert.ok(
        pageContent.includes("การตรวจสอบสิทธิ์และการเข้าถึงตาราง (Table Health Checklist)"),
        "Must render Table Health Checklist header"
      );
      assert.ok(
        pageContent.includes("เข้าถึงได้ปกติ (SELECT OK)"),
        "Must display positive permission read status"
      );
      assert.ok(
        pageContent.includes("ถูกปฏิเสธสิทธิ์ (Access Denied)"),
        "Must display negative permission read status"
      );
    });
  });

  describe("Zero Drop Shadow & Flat Design Compliance (ADR 0008, ADR 0009)", () => {
    it("forbids all drop shadow utility classes in /settings/database", () => {
      const shadowMatches = pageContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);
      assert.equal(
        shadowMatches,
        null,
        `Database health page must have zero drop shadow classes, found: ${shadowMatches?.join(", ")}`
      );
    });

    it("enforces explicit shadow-none declarations across main containers", () => {
      assert.ok(
        pageContent.includes("shadow-none"),
        "Database health page must explicitly specify shadow-none"
      );
    });

    it("enforces Layer 2 (#191919) and Layer 3 (#202020) flat elevation tokens", () => {
      assert.ok(
        pageContent.includes("dark:bg-[#191919]"),
        "Must use Layer 2 (#191919) for cards"
      );
      assert.ok(
        pageContent.includes("dark:bg-[#202020]"),
        "Must use Layer 3 (#202020) for recessed items"
      );
      assert.ok(
        pageContent.includes("dark:border-[#2A2A2A]"),
        "Must use flat dark border #2A2A2A"
      );
    });
  });
});
