import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, "..");

const DASHBOARD_PAGES = [
  "app/(dashboard)/page.tsx",
  "app/(dashboard)/users/page.tsx",
  "app/(dashboard)/stores/page.tsx",
  "app/(dashboard)/stores/audits/page.tsx",
  "app/(dashboard)/orders/page.tsx",
  "app/(dashboard)/products/page.tsx",
  "app/(dashboard)/slips/page.tsx",
  "app/(dashboard)/settings/page.tsx",
  "app/(dashboard)/settings/cms/page.tsx",
  "app/(dashboard)/settings/ai/page.tsx",
  "app/(dashboard)/settings/database/page.tsx",
  "app/(dashboard)/kri/page.tsx",
  "app/(dashboard)/reports/page.tsx",
  "app/(dashboard)/chat/stores/page.tsx",
  "app/(dashboard)/chat/issues/page.tsx",
];

const LAYOUT_COMPONENTS = [
  "components/layout/header.tsx",
  "components/layout/sidebar.tsx",
  "components/layout/settings-nav.tsx",
  "components/theme/theme-toggle.tsx",
  "app/(dashboard)/layout.tsx",
  "app/(auth)/login/page.tsx",
];

const FORBIDDEN_SHADOW_REGEX = /\b(shadow-(2xs|xs|sm|md|lg|xl|2xl|inner)|drop-shadow(-[a-z0-9]+)?)\b/;

describe("TICK-UI-05: Management Screens Consistency & System-wide Verification", () => {
  describe("Zero Drop Shadows & Flat Design Standard", () => {
    DASHBOARD_PAGES.forEach((relPath) => {
      it(`verifies no forbidden drop shadows in ${relPath}`, () => {
        const fullPath = path.join(SRC_DIR, relPath);
        assert.ok(fs.existsSync(fullPath), `File must exist: ${relPath}`);
        const content = fs.readFileSync(fullPath, "utf-8");
        const match = content.match(FORBIDDEN_SHADOW_REGEX);
        assert.equal(
          match,
          null,
          `File ${relPath} contains forbidden shadow class: ${match?.[0]}`
        );
      });
    });

    LAYOUT_COMPONENTS.forEach((relPath) => {
      it(`verifies no forbidden drop shadows in ${relPath}`, () => {
        const fullPath = path.join(SRC_DIR, relPath);
        assert.ok(fs.existsSync(fullPath), `File must exist: ${relPath}`);
        const content = fs.readFileSync(fullPath, "utf-8");
        const match = content.match(FORBIDDEN_SHADOW_REGEX);
        assert.equal(
          match,
          null,
          `File ${relPath} contains forbidden shadow class: ${match?.[0]}`
        );
      });
    });

    it("verifies globals.css enforces global zero box-shadow in dark mode", () => {
      const globalsCss = fs.readFileSync(
        path.join(SRC_DIR, "app/globals.css"),
        "utf-8"
      );
      assert.ok(
        globalsCss.includes("box-shadow: none !important"),
        "globals.css must force box-shadow: none !important in dark mode"
      );
      assert.ok(
        globalsCss.includes("text-shadow: none !important"),
        "globals.css must force text-shadow: none !important in dark mode"
      );
    });
  });

  describe("5-Layer Flat Surface Elevation Tokens Compliance (ADR 0008)", () => {
    it("verifies Layer 0 canvas token (#101010) in dashboard shell layout", () => {
      const shellContent = fs.readFileSync(
        path.join(SRC_DIR, "components/layout/dashboard-shell.tsx"),
        "utf-8"
      );
      assert.ok(
        shellContent.includes("#101010"),
        "Dashboard shell layout must apply Canvas Layer 0 (#101010) in dark mode"
      );
    });

    it("verifies Layer 1 bars token (#151515) in header and sidebar", () => {
      const headerContent = fs.readFileSync(
        path.join(SRC_DIR, "components/layout/header.tsx"),
        "utf-8"
      );
      const sidebarContent = fs.readFileSync(
        path.join(SRC_DIR, "components/layout/sidebar.tsx"),
        "utf-8"
      );
      assert.ok(
        headerContent.includes("#151515"),
        "Header must use Bar Layer 1 (#151515)"
      );
      assert.ok(
        sidebarContent.includes("#151515"),
        "Sidebar must use Bar Layer 1 (#151515)"
      );
    });

    DASHBOARD_PAGES.forEach((relPath) => {
      it(`verifies Layer 2 (#191919) card and Layer 3 (#202020) recessed tokens in ${relPath}`, () => {
        const fullPath = path.join(SRC_DIR, relPath);
        const content = fs.readFileSync(fullPath, "utf-8");

        assert.ok(
          content.includes("#191919"),
          `${relPath} must utilize Layer 2 card token (#191919)`
        );
        assert.ok(
          content.includes("#202020"),
          `${relPath} must utilize Layer 3 recessed token (#202020)`
        );
      });
    });

    DASHBOARD_PAGES.forEach((relPath) => {
      it(`verifies Layer 4 (#303030) hover or active token in ${relPath}`, () => {
        const fullPath = path.join(SRC_DIR, relPath);
        const content = fs.readFileSync(fullPath, "utf-8");

        assert.ok(
          content.includes("#303030"),
          `${relPath} must utilize Layer 4 hover/active token (#303030)`
        );
      });
    });
  });

  describe("Typography & Primary Text Contrast in Dark Mode", () => {
    DASHBOARD_PAGES.forEach((relPath) => {
      it(`enforces primary text contrast for headings and table keys in ${relPath}`, () => {
        const fullPath = path.join(SRC_DIR, relPath);
        const content = fs.readFileSync(fullPath, "utf-8");

        assert.ok(
          content.includes("text-[#F5F5F5]") ||
            content.includes("dark:text-white") ||
            content.includes("text-white"),
          `${relPath} must declare text-[#F5F5F5], dark:text-white or text-white for primary contrast`
        );
      });
    });
  });

  describe("1px Flat Border Structure", () => {
    DASHBOARD_PAGES.forEach((relPath) => {
      it(`verifies subtle 1px flat border tokens in ${relPath}`, () => {
        const fullPath = path.join(SRC_DIR, relPath);
        const content = fs.readFileSync(fullPath, "utf-8");

        const hasBorderToken =
          content.includes("border-[#2A2A2A]") ||
          content.includes("dark:border-white/[0.08]") ||
          content.includes("dark:border-white/[0.06]") ||
          content.includes("dark:border-slate-800") ||
          content.includes("border-slate-800");

        assert.ok(
          hasBorderToken,
          `${relPath} must apply 1px flat border tokens for visual separation`
        );
      });
    });
  });

  describe("Single-Theme Darklock & FOUC Prevention (ADR 0008)", () => {
    it("verifies root layout contains early head script for FOUC prevention and forces dark mode", () => {
      const rootLayout = fs.readFileSync(
        path.join(SRC_DIR, "app/layout.tsx"),
        "utf-8"
      );
      assert.ok(
        rootLayout.includes("pinto_theme"),
        "Root layout must reference pinto_theme key"
      );
      assert.ok(
        rootLayout.includes("classList.add('dark')"),
        "Root layout must add dark class before hydration"
      );
    });

    it("verifies ThemeToggle is disabled (returns null) for Single-Theme Darklock", () => {
      const toggleContent = fs.readFileSync(
        path.join(SRC_DIR, "components/theme/theme-toggle.tsx"),
        "utf-8"
      );
      assert.ok(
        toggleContent.includes("return null") || !toggleContent.includes("<button"),
        "ThemeToggle must be hidden/stubbed in Single-Theme Darklock"
      );
    });

    it("verifies ThemeProvider locks to dark mode and adds root dark class", () => {
      const providerContent = fs.readFileSync(
        path.join(SRC_DIR, "components/theme/theme-provider.tsx"),
        "utf-8"
      );
      assert.ok(
        providerContent.includes('setResolvedTheme("dark")'),
        "ThemeProvider must lock resolvedTheme to dark"
      );
      assert.ok(
        providerContent.includes('classList.add("dark")'),
        "ThemeProvider must enforce root dark class"
      );
    });
  });
});
