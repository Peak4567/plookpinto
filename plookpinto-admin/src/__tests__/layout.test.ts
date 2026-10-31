import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

describe("Global Header & Flat Sidebar Matching Image 2 (TICK-UI-03, ADR 0008)", () => {
  const headerPath = fileURLToPath(
    new URL("../components/layout/header.tsx", import.meta.url)
  );
  const sidebarPath = fileURLToPath(
    new URL("../components/layout/sidebar.tsx", import.meta.url)
  );
  const layoutPath = fileURLToPath(
    new URL("../app/(dashboard)/layout.tsx", import.meta.url)
  );
  const shellPath = fileURLToPath(
    new URL("../components/layout/dashboard-shell.tsx", import.meta.url)
  );

  const headerContent = fs.readFileSync(headerPath, "utf-8");
  const sidebarContent = fs.readFileSync(sidebarPath, "utf-8");
  const layoutContent = fs.readFileSync(layoutPath, "utf-8");
  const shellContent = fs.readFileSync(shellPath, "utf-8");

  describe("Global Header Specifications (header.tsx)", () => {
    it("enforces Layer 1 surface (#151515) and border-[#2A2A2A] with zero drop shadow", () => {
      assert.ok(
        headerContent.includes("bg-[#151515]"),
        "Header must use Layer 1 bg-[#151515]"
      );
      assert.ok(
        headerContent.includes("border-[#2A2A2A]"),
        "Header must use border-[#2A2A2A] divider"
      );
      assert.ok(
        headerContent.includes("shadow-none"),
        "Header must explicitly declare shadow-none"
      );
    });

    it("renders brand emblem and title 'Pinto Agri-Hub' on the left", () => {
      assert.ok(
        headerContent.includes("Pinto Agri-Hub"),
        "Header must include 'Pinto Agri-Hub' brand title"
      );
      assert.ok(
        headerContent.includes("text-[#F5F5F5]"),
        "Brand title must use primary text in dark mode"
      );
    });

    it("includes Sidebar collapse toggle button next to brand emblem", () => {
      assert.ok(
        headerContent.includes("toggleSidebar"),
        "Header must trigger toggleSidebar from context"
      );
      assert.ok(
        headerContent.includes("PanelLeft"),
        "Header must render PanelLeft icon for sidebar toggle"
      );
    });

    it("features flat search input with 'Search... ⌘K' placeholder and Layer 3 surface (#202020)", () => {
      assert.ok(
        headerContent.includes("Search... ⌘K"),
        "Search input must have 'Search... ⌘K' placeholder"
      );
      assert.ok(
        headerContent.includes("#202020"),
        "Search box must use Layer 3 recessed surface #202020"
      );
      assert.ok(
        headerContent.includes("⌘K"),
        "Header must include ⌘K shortcut badge"
      );
    });

    it("includes ⌘K / Ctrl+K keyboard shortcut listener for fast search focus", () => {
      assert.ok(
        headerContent.includes("e.metaKey || e.ctrlKey") &&
          headerContent.includes("k"),
        "Must attach global ⌘K / Ctrl+K keyboard listener"
      );
    });

    it("retains flat autocomplete search popup on Layer 2 surface (#191919) with zero shadows", () => {
      assert.ok(
        headerContent.includes("bg-[#191919]"),
        "Search dropdown popup must use Layer 2 bg-[#191919]"
      );
      assert.ok(
        headerContent.includes("bg-[#303030]"),
        "Search selected items must use Layer 4 bg-[#303030]"
      );
      assert.ok(
        headerContent.includes("getSuggestionParts"),
        "Must retain getSuggestionParts for highlighted search queries"
      );
    });

    it("excludes Language Switcher to maintain clean header (refweb20)", () => {
      assert.ok(
        !headerContent.includes("🇺🇸 EN") && !headerContent.includes("🇹🇭 TH"),
        "Must exclude language selector per refweb20 specifications"
      );
    });

    it("excludes ThemeToggle in Single-Theme Darklock", () => {
      assert.ok(
        !headerContent.includes("<ThemeToggle"),
        "Header must not render ThemeToggle in Single-Theme Darklock"
      );
    });

    it("features notification bell with unread badge and flat notification panel", () => {
      assert.ok(
        headerContent.includes("<Bell"),
        "Header must render notification Bell icon"
      );
      assert.ok(
        headerContent.includes("bg-[#fb7185]") || headerContent.includes("bg-rose-500"),
        "Notification badge must use bounded red badge"
      );
      assert.ok(
        headerContent.includes("การแจ้งเตือนระบบ"),
        "Notification panel must render system notification heading"
      );
      assert.ok(
        headerContent.includes("handleMarkAllAsRead"),
        "Notification panel must include mark all as read handler"
      );
    });

    it("features Admin profile pill with 'PA' avatar and dropdown menu", () => {
      assert.ok(
        headerContent.includes("PA"),
        "Profile pill must display PA avatar initials"
      );
      assert.ok(
        headerContent.includes("Pinto Admin"),
        "Profile pill must display Pinto Admin name"
      );
      assert.ok(
        headerContent.includes("plookpinto@admin.com"),
        "Profile dropdown must display admin email"
      );
      assert.ok(
        headerContent.includes("handleLogout"),
        "Profile dropdown must include logout action"
      );
    });

    it("ensures zero drop shadow utility classes in header.tsx", () => {
      const dropShadows = headerContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);
      assert.equal(
        dropShadows,
        null,
        `header.tsx must have no drop shadow classes, found: ${dropShadows?.join(", ")}`
      );
    });
  });

  describe("Sidebar Specifications (sidebar.tsx)", () => {
    it("enforces Layer 1 surface (#151515) and border-[#2A2A2A] with zero drop shadow", () => {
      assert.ok(
        sidebarContent.includes("bg-[#151515]"),
        "Sidebar must use Layer 1 bg-[#151515]"
      );
      assert.ok(
        sidebarContent.includes("border-[#2A2A2A]"),
        "Sidebar must use border-[#2A2A2A]"
      );
      assert.ok(
        sidebarContent.includes("shadow-none"),
        "Sidebar must declare shadow-none"
      );
    });

    it("supports collapsible state with animated width transition (w-64 <-> w-[68px])", () => {
      assert.ok(
        sidebarContent.includes("isCollapsed"),
        "Sidebar must consume isCollapsed state"
      );
      assert.ok(
        sidebarContent.includes("w-[68px]"),
        "Sidebar must collapse to w-[68px]"
      );
      assert.ok(
        sidebarContent.includes("w-64"),
        "Sidebar must expand to w-64"
      );
      assert.ok(
        sidebarContent.includes("transition-all duration-300"),
        "Sidebar must have smooth width transition animation"
      );
    });

    it("defines the exact three navigation groups: MAIN, ADMIN, OPS & DATA", () => {
      assert.ok(
        sidebarContent.includes('groupName: "MAIN"'),
        "Sidebar must include MAIN category"
      );
      assert.ok(
        sidebarContent.includes('groupName: "ADMIN"'),
        "Sidebar must include ADMIN category"
      );
      assert.ok(
        sidebarContent.includes('groupName: "OPS & DATA"'),
        "Sidebar must include OPS & DATA category"
      );
    });

    it("registers all required navigation routes under their appropriate categories", () => {
      // MAIN
      assert.ok(sidebarContent.includes('href: "/"'), "MAIN must have Overview (/)");
      assert.ok(
        sidebarContent.includes('href: "/settings/ai"'),
        "MAIN must have AI Assistant (/settings/ai)"
      );
      assert.ok(
        sidebarContent.includes('href: "/users"'),
        "MAIN must have Users (/users)"
      );
      assert.ok(
        sidebarContent.includes('href: "/products"'),
        "MAIN must have Produce Catalog (/products)"
      );

      // ADMIN
      assert.ok(
        sidebarContent.includes('href: "/stores"'),
        "ADMIN must have Stores & Farms (/stores)"
      );
      assert.ok(
        sidebarContent.includes('href: "/stores/audits"'),
        "ADMIN must have Farm Audits (/stores/audits)"
      );
      assert.ok(
        sidebarContent.includes('href: "/orders"'),
        "ADMIN must have Orders (/orders)"
      );
      assert.ok(
        sidebarContent.includes('href: "/slips"'),
        "ADMIN must have Payment Slips (/slips)"
      );
      assert.ok(
        sidebarContent.includes('href: "/settings"'),
        "ADMIN must have Admin Settings (/settings)"
      );

      // OPS & DATA
      assert.ok(
        sidebarContent.includes('href: "/kri"'),
        "OPS & DATA must have KRI & Logistics (/kri)"
      );
      assert.ok(
        sidebarContent.includes('href: "/reports"'),
        "OPS & DATA must have Finance & Reports (/reports)"
      );
      assert.ok(
        sidebarContent.includes('href: "/chat/stores"'),
        "OPS & DATA must have Store Chat (/chat/stores)"
      );
      assert.ok(
        sidebarContent.includes('href: "/chat/issues"'),
        "OPS & DATA must have Issue Claims (/chat/issues)"
      );
    });

    it("styles active navigation item with flat pill (bg-[#303030] text-[#F5F5F5] font-bold)", () => {
      assert.ok(
        sidebarContent.includes("bg-[#303030] text-[#F5F5F5] font-bold"),
        "Active navigation item must use flat pill bg-[#303030] text-[#F5F5F5] font-bold"
      );
      assert.ok(
        sidebarContent.includes("rounded-xl"),
        "Navigation items must use rounded-xl"
      );
    });

    it("styles inactive items with smooth hover transitions", () => {
      assert.ok(
        sidebarContent.includes("hover:bg-[#303030]/60 hover:text-[#F5F5F5]"),
        "Inactive navigation items must hover with #303030"
      );
    });

    it("renders badges and dot indicators for collapsed state", () => {
      assert.ok(
        sidebarContent.includes("w-2 h-2 rounded-full"),
        "Sidebar must render compact dot indicator when collapsed"
      );
      assert.ok(
        sidebarContent.includes("bg-[#fb7185]"),
        "Critical badges must use soft rose #fb7185"
      );
    });

    it("features bottom Logout section with icon matching Image 2", () => {
      assert.ok(
        sidebarContent.includes("<LogOut"),
        "Bottom section must render LogOut icon"
      );
      assert.ok(
        sidebarContent.includes("Logout"),
        "Bottom button must have 'Logout' label"
      );
      assert.ok(
        sidebarContent.includes("handleLogout"),
        "Logout button must trigger handleLogout"
      );
    });

    it("ensures zero drop shadow utility classes in sidebar.tsx", () => {
      const dropShadows = sidebarContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);
      assert.equal(
        dropShadows,
        null,
        `sidebar.tsx must have no drop shadow classes, found: ${dropShadows?.join(", ")}`
      );
    });
  });

  describe("Dashboard Layout & Shell Specifications (layout.tsx & dashboard-shell.tsx)", () => {
    it("layout.tsx delegates cleanly to DashboardShell", () => {
      assert.ok(
        layoutContent.includes("<DashboardShell>{children}</DashboardShell>"),
        "DashboardLayout must delegate to DashboardShell"
      );
    });

    it("DashboardShell enforces deep charcoal canvas (#101010) and flex container", () => {
      assert.ok(
        shellContent.includes("bg-[#101010]"),
        "Dashboard shell canvas must use deep neutral charcoal bg-[#101010]"
      );
      assert.ok(
        shellContent.includes("min-h-screen"),
        "Dashboard shell must include min-h-screen"
      );
      assert.ok(
        shellContent.includes("overflow-hidden"),
        "Dashboard shell must include overflow-hidden"
      );
    });

    it("properly mounts Header, Sidebar, and main content area", () => {
      assert.ok(
        shellContent.includes("<Header />"),
        "Shell must render <Header />"
      );
      assert.ok(
        shellContent.includes("<Sidebar />"),
        "Shell must render <Sidebar />"
      );
      assert.ok(
        shellContent.includes("<main"),
        "Shell must render main content container"
      );
    });
  });
});
