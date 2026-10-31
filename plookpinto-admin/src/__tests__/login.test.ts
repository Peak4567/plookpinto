import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

describe("Login Screen (/login) Flat Specifications (TICK-UI-02, ADR 0008)", () => {
  const loginPagePath = fileURLToPath(new URL("../app/(auth)/login/page.tsx", import.meta.url));
  const fileContent = fs.readFileSync(loginPagePath, "utf-8");

  it("enforces deep neutral charcoal canvas (#101010) and forbids pure black (#000000)", () => {
    assert.ok(
      fileContent.includes("bg-[#101010]"),
      "Login page must use deep neutral charcoal canvas bg-[#101010]"
    );
    assert.ok(
      !fileContent.includes("bg-[#000000]") && !fileContent.includes("bg-[#000]"),
      "Login page must never use pure black for canvas"
    );
  });

  it("enforces 5-tier surface elevation tokens for card (#191919) and recessed inputs (#202020)", () => {
    // Layer 2 Surface for Card
    assert.ok(
      fileContent.includes("bg-[#191919]"),
      "Card surface must use Layer 2 (#191919)"
    );

    // Layer 3 Recessed for Inputs & Top Badge
    assert.ok(
      fileContent.includes("bg-[#202020]"),
      "Inputs and top badge must use Layer 3 recessed (#202020)"
    );

    // Crisp 1px subtle borders without shadows
    assert.ok(
      fileContent.includes("border-[#2A2A2A]"),
      "Card and inputs must use subtle crisp border border-[#2A2A2A]"
    );
  });

  it("enforces primary text (#F5F5F5) for primary heading and key labels in dark mode", () => {
    assert.ok(
      fileContent.includes("Welcome Back"),
      "Must render 'Welcome Back' heading"
    );
    assert.ok(
      fileContent.includes("text-[#F5F5F5]"),
      "Must enforce primary text (#F5F5F5) in dark mode"
    );
  });

  it("eliminates all box shadows for flat design compliance", () => {
    // Check that no drop shadow classes are present
    const shadowMatches = fileContent.match(/shadow-(?:sm|md|lg|xl|2xl)/g);
    assert.equal(
      shadowMatches,
      null,
      `Login page must have zero drop shadow classes, found: ${shadowMatches?.join(", ")}`
    );
    assert.ok(
      fileContent.includes("shadow-none"),
      "Login page should explicitly declare shadow-none on key flat components"
    );
  });

  it("features primary button (#E5E5E5 with text #101010)", () => {
    assert.ok(
      fileContent.includes("bg-[#E5E5E5] text-[#101010] font-bold"),
      "Sign In button must be solid #E5E5E5 with bold #101010 text"
    );
    assert.ok(
      fileContent.includes("rounded-2xl"),
      "Sign In button must use rounded-2xl capsule shape"
    );
  });

  it("features dual floating toast alerts with exact accent status lines", () => {
    // Info Toast with blue #5B8DEF
    assert.ok(
      fileContent.includes("Your personal demo admin is ready."),
      "Must include info toast text"
    );
    assert.ok(
      fileContent.includes("border-b-[#5B8DEF]"),
      "Info toast must use blue #5B8DEF indicator line"
    );

    // Success Toast with green #45B887
    assert.ok(
      fileContent.includes("Successfully signed in!"),
      "Must include success toast text"
    );
    assert.ok(
      fileContent.includes("border-b-[#45B887]"),
      "Success toast must use green #45B887 indicator line"
    );
  });

  it("enforces clean header without ThemeToggle or language selector (refweb20)", () => {
    assert.ok(
      !fileContent.includes("<ThemeToggle"),
      "Must exclude ThemeToggle in Single-Theme Darklock"
    );
    assert.ok(
      !fileContent.includes("🇺🇸 EN") && !fileContent.includes("🇹🇭 TH"),
      "Must exclude language selector per refweb20 specifications"
    );
  });

  it("includes recessed form inputs, credentials helper and excludes social SSO, forgot password and footer (refweb20)", () => {
    assert.ok(
      fileContent.includes("plookpinto@admin.com"),
      "Must prefill or placeholder admin email"
    );
    assert.ok(
      fileContent.includes("Remember me"),
      "Must include Remember me checkbox"
    );
    assert.ok(
      !fileContent.includes("Forgot your password?"),
      "Must exclude Forgot your password link per refweb20"
    );
    assert.ok(
      !fileContent.includes("Or continue with"),
      "Must exclude 'Or continue with' divider per refweb20"
    );
    assert.ok(
      !fileContent.includes("Google") && !fileContent.includes("Apple"),
      "Must exclude Google and Apple SSO buttons per refweb20"
    );
    assert.ok(
      !fileContent.includes("© 2026 Pinto Agri-Hub. All rights reserved.") &&
      !fileContent.includes("Aniql-ui"),
      "Must exclude copyright footer and Aniql-ui logo per refweb20"
    );
  });

  it("integrates Supabase authentication with error handling", () => {
    assert.ok(
      fileContent.includes("createClient"),
      "Must use Supabase createClient"
    );
    assert.ok(
      fileContent.includes("signInWithPassword"),
      "Must call signInWithPassword"
    );
    assert.ok(
      fileContent.includes("router.push(\"/\")"),
      "Must redirect to / upon successful login"
    );
  });
});
