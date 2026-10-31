import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  FLAT_THEME_TOKENS,
  FLAT_ACCENT_BOUNDARIES,
  isPureBlack,
  isValidCharcoalCanvas,
  isPrimaryText,
  isPureWhite,
  isWithinSaturationBounds,
} from "../lib/theme/tokens.ts";

describe("Theme State and Mode Resolution Logic", () => {
  it("resolves light and dark themes directly", () => {
    function resolveTheme(
      theme: "light" | "dark" | "system",
      systemPrefersDark: boolean
    ): "light" | "dark" {
      if (theme === "system") {
        return systemPrefersDark ? "dark" : "light";
      }
      return theme;
    }

    assert.equal(resolveTheme("light", true), "light");
    assert.equal(resolveTheme("light", false), "light");
    assert.equal(resolveTheme("dark", false), "dark");
    assert.equal(resolveTheme("dark", true), "dark");
  });

  it("resolves system theme based on media query preference", () => {
    function resolveTheme(
      theme: "light" | "dark" | "system",
      systemPrefersDark: boolean
    ): "light" | "dark" {
      if (theme === "system") {
        return systemPrefersDark ? "dark" : "light";
      }
      return theme;
    }

    assert.equal(resolveTheme("system", true), "dark");
    assert.equal(resolveTheme("system", false), "light");
  });

  it("cycles through theme options correctly (light -> dark -> system -> light)", () => {
    const cycle: ("light" | "dark" | "system")[] = ["light", "dark", "system"];
    function getNextTheme(
      current: "light" | "dark" | "system"
    ): "light" | "dark" | "system" {
      const idx = cycle.indexOf(current);
      return cycle[(idx + 1) % cycle.length];
    }

    assert.equal(getNextTheme("light"), "dark");
    assert.equal(getNextTheme("dark"), "system");
    assert.equal(getNextTheme("system"), "light");
  });
});

describe("Pinto Agri-Hub Dark Flat Design System Tokens & Constraints (ADR 0008)", () => {
  it("enforces strict charcoal canvas (#101010) and forbids pure black (#000000) in dark mode", () => {
    const darkCanvas = FLAT_THEME_TOKENS.dark.elevation.layer0;
    assert.equal(darkCanvas, "#101010");
    assert.equal(isValidCharcoalCanvas(darkCanvas), true);
    assert.equal(isPureBlack(darkCanvas), false);
    assert.equal(isPureBlack("#000000"), true);
    assert.equal(isPureBlack("#000"), true);
  });

  it("enforces primary text (#F5F5F5) in dark mode", () => {
    const darkPrimaryText = FLAT_THEME_TOKENS.dark.textPrimary;
    assert.equal(darkPrimaryText, "#F5F5F5");
    assert.equal(isPrimaryText(darkPrimaryText), true);
  });

  it("calibrates a distinct 5-layer surface elevation hierarchy for depth", () => {
    const { elevation } = FLAT_THEME_TOKENS.dark;

    assert.equal(elevation.layer0, "#101010"); // Canvas / Main Background
    assert.equal(elevation.layer1, "#151515"); // Bars (Header/Sidebar)
    assert.equal(elevation.layer2, "#191919"); // Surfaces (Cards/Tables)
    assert.equal(elevation.layer3, "#202020"); // Recessed (Inputs/Widgets/Elevated)
    assert.equal(elevation.layer4, "#303030"); // Active/Hover

    // Depth hierarchy must be strictly distinct
    const layerSet = new Set(Object.values(elevation));
    assert.equal(layerSet.size, 5, "All 5 elevation layers must have distinct hex colors");
  });

  it("enforces exact accent color tokens (Blue #5B8DEF, Green #45B887, Mint #70C8B0, Neutral Gray #A7A7A7)", () => {
    const accents = FLAT_ACCENT_BOUNDARIES;
    assert.equal(accents.blue.hex, "#5B8DEF");
    assert.equal(accents.green.hex, "#45B887");
    assert.equal(accents.mint.hex, "#70C8B0");
    assert.equal(accents.gray.hex, "#A7A7A7");
    assert.equal(accents.rose.hex, "#fb7185");
  });

  it("verifies globals.css enforces zero-shadow override and exact CSS variables", () => {
    const globalsCssPath = fileURLToPath(new URL("../app/globals.css", import.meta.url));
    const content = fs.readFileSync(globalsCssPath, "utf-8");

    // Must eliminate shadows completely in dark mode
    assert.ok(
      content.includes("box-shadow: none !important;"),
      "globals.css must enforce box-shadow: none !important in dark mode"
    );
    assert.ok(
      content.includes("text-shadow: none !important;"),
      "globals.css must enforce text-shadow: none !important in dark mode"
    );

    // Must define all 5 elevation layer tokens
    assert.ok(content.includes("--layer-0: #101010;"), "Dark layer 0 must be #101010");
    assert.ok(content.includes("--layer-1: #151515;"), "Dark layer 1 must be #151515");
    assert.ok(content.includes("--layer-2: #191919;"), "Dark layer 2 must be #191919");
    assert.ok(content.includes("--layer-3: #202020;"), "Dark layer 3 must be #202020");
    assert.ok(content.includes("--layer-4: #303030;"), "Dark layer 4 must be #303030");

    // Must define primary text in dark mode
    assert.ok(content.includes("--text-primary: #F5F5F5;"), "Dark text-primary must be #F5F5F5");

    // Must NOT use pure black for dark layer-0 canvas
    assert.ok(!content.includes("--layer-0: #000000;"), "Canvas must not be pure black #000000");
    assert.ok(!content.includes("--layer-0: #000;"), "Canvas must not be #000");

    // Must define border and button tokens
    assert.ok(content.includes("--border-subtle: #2A2A2A;"), "Border subtle must be #2A2A2A");
    assert.ok(content.includes("--btn-primary-bg: #E5E5E5;"), "Button primary bg must be #E5E5E5");
    assert.ok(content.includes("--btn-primary-text: #101010;"), "Button primary text must be #101010");
  });
});
