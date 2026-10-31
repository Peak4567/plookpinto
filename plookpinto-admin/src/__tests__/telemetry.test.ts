import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { isSidebarItemActive } from "../lib/nav/active.ts";

describe("Sidebar Navigation & Live Telemetry Badges (TICK-NAV-01 - TICK-NAV-05, ADR 0012)", () => {
  const sidebarPath = fileURLToPath(
    new URL("../components/layout/sidebar.tsx", import.meta.url)
  );
  const headerPath = fileURLToPath(
    new URL("../components/layout/header.tsx", import.meta.url)
  );
  const telemetryActionPath = fileURLToPath(
    new URL("../app/actions/telemetry.ts", import.meta.url)
  );

  const sidebarContent = fs.readFileSync(sidebarPath, "utf-8");
  const headerContent = fs.readFileSync(headerPath, "utf-8");
  const telemetryContent = fs.readFileSync(telemetryActionPath, "utf-8");

  describe("Exclusive Route Active Matching (TICK-NAV-01)", () => {
    it("disambiguates /stores and /stores/audits so only Farm Audits is active on /stores/audits", () => {
      const isStoresActiveOnAudits = isSidebarItemActive("/stores", "/stores/audits");
      const isAuditsActiveOnAudits = isSidebarItemActive("/stores/audits", "/stores/audits");

      assert.equal(
        isStoresActiveOnAudits,
        false,
        "Stores & Farms tab must NOT be active when pathname is /stores/audits"
      );
      assert.equal(
        isAuditsActiveOnAudits,
        true,
        "Farm Audits tab MUST be active when pathname is /stores/audits"
      );
    });

    it("activates /stores when on exact /stores path", () => {
      const isStoresActiveOnStores = isSidebarItemActive("/stores", "/stores");
      const isAuditsActiveOnStores = isSidebarItemActive("/stores/audits", "/stores");

      assert.equal(
        isStoresActiveOnStores,
        true,
        "Stores & Farms tab must be active when on /stores"
      );
      assert.equal(
        isAuditsActiveOnStores,
        false,
        "Farm Audits tab must NOT be active when on /stores"
      );
    });

    it("activates /settings for general settings and /settings/ai for AI Assistant", () => {
      assert.equal(
        isSidebarItemActive("/settings", "/settings"),
        true,
        "/settings must be active on /settings"
      );
      assert.equal(
        isSidebarItemActive("/settings", "/settings/cms"),
        true,
        "/settings must be active on /settings/cms sub-page"
      );
      assert.equal(
        isSidebarItemActive("/settings", "/settings/ai"),
        false,
        "/settings must NOT be active on /settings/ai (AI Assistant has own item)"
      );
    });

    it("activates Overview (/) only on root path", () => {
      assert.equal(isSidebarItemActive("/", "/"), true);
      assert.equal(isSidebarItemActive("/", "/stores"), false);
      assert.equal(isSidebarItemActive("/", "/orders"), false);
    });
  });

  describe("Dynamic Telemetry Badges Server Action (TICK-NAV-02)", () => {
    it("queries real-time counts from public.shops, public.orders, and public.tickets", () => {
      assert.ok(
        telemetryContent.includes('.from("shops")'),
        "Must query public.shops for pending audits"
      );
      assert.ok(
        telemetryContent.includes('.from("orders")'),
        "Must query public.orders for pending slips"
      );
      assert.ok(
        telemetryContent.includes('.from("tickets")'),
        "Must query public.tickets for open issues"
      );
      assert.ok(
        telemetryContent.includes("getSidebarTelemetryBadges"),
        "Must export getSidebarTelemetryBadges"
      );
    });

    it("queries live alerts from shipment_cold_chain_logs for header notifications", () => {
      assert.ok(
        telemetryContent.includes('.from("shipment_cold_chain_logs")'),
        "Must query shipment_cold_chain_logs for temperature breaches"
      );
      assert.ok(
        telemetryContent.includes("อุณหภูมิเกินเกณฑ์"),
        "Must filter for critical status 'อุณหภูมิเกินเกณฑ์'"
      );
      assert.ok(
        telemetryContent.includes("getLiveHeaderNotifications"),
        "Must export getLiveHeaderNotifications"
      );
    });
  });

  describe("Zero-Count Badge Suppression in Sidebar (TICK-NAV-03)", () => {
    it("decouples hardcoded static badges from navigationGroups", () => {
      assert.ok(
        !sidebarContent.includes('badge: "4"') &&
        !sidebarContent.includes('badge: "5"') &&
        !sidebarContent.includes('badge: "3"'),
        "Must eliminate hardcoded static badge counts 4, 5, 3"
      );
    });

    it("suppresses badge rendering when count is zero (Zero-Count Suppression)", () => {
      assert.ok(
        sidebarContent.includes("hasBadge &&") || sidebarContent.includes("itemBadgeCount > 0"),
        "Sidebar must strictly suppress badge element when count is zero"
      );
    });
  });

  describe("Live Header Notifications Integration (TICK-NAV-04)", () => {
    it("connects header notifications to getLiveHeaderNotifications", () => {
      assert.ok(
        headerContent.includes("getLiveHeaderNotifications"),
        "Header must call getLiveHeaderNotifications"
      );
    });

    it("enforces zero drop shadows across sidebar and header", () => {
      const sidebarShadows = sidebarContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);
      const headerShadows = headerContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);

      assert.equal(
        sidebarShadows,
        null,
        `Sidebar must have zero drop shadow classes, found: ${sidebarShadows?.join(", ")}`
      );
      assert.equal(
        headerShadows,
        null,
        `Header must have zero drop shadow classes, found: ${headerShadows?.join(", ")}`
      );
    });
  });
});
