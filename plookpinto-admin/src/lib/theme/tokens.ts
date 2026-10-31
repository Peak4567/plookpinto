/**
 * Pinto Agri-Hub Flat Design System Tokens & Color Calibration (ADR 0008)
 *
 * User Specifications:
 * 1. Backgrounds:
 *    - Main Background (Layer 0): #101010
 *    - Sidebar / Header (Layer 1): #151515
 *    - Card Background (Layer 2): #191919
 *    - Elevated Surface (Layer 3): #202020
 *    - Hover / Active Surface (Layer 4): #303030
 * 2. Text:
 *    - Primary Text: #F5F5F5
 *    - Secondary Text: #B8B8B8
 *    - Muted Text: #858585
 * 3. Borders & Interactive:
 *    - Border / Divider: #2A2A2A
 *    - Primary Button: #E5E5E5 (text #101010)
 * 4. Accents:
 *    - Blue: #5B8DEF
 *    - Green: #45B887
 *    - Mint: #70C8B0
 *    - Neutral Gray: #A7A7A7
 *    - Soft Rose: #fb7185 (Critical alerts)
 */

export interface ElevationLayers {
  layer0: string; // Canvas: #101010
  layer1: string; // Bars: Sidebar & Header: #151515
  layer2: string; // Surfaces: Cards, Modals, Tables: #191919
  layer3: string; // Recessed: Inputs, Sub-widgets: #202020
  layer4: string; // Hover, Active states: #303030
}

export interface FlatThemeTokens {
  elevation: ElevationLayers;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  cardBorder: string;
  primaryButton: string;
}

export const FLAT_THEME_TOKENS: {
  dark: FlatThemeTokens;
} = {
  dark: {
    elevation: {
      layer0: "#101010",
      layer1: "#151515",
      layer2: "#191919",
      layer3: "#202020",
      layer4: "#303030",
    },
    textPrimary: "#F5F5F5",
    textSecondary: "#B8B8B8",
    textMuted: "#858585",
    borderSubtle: "#2A2A2A",
    cardBorder: "#2A2A2A",
    primaryButton: "#E5E5E5",
  },
};

export interface AccentBoundary {
  name: string;
  label: string;
  hex: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
}

export const FLAT_ACCENT_BOUNDARIES: Record<string, AccentBoundary> = {
  green: {
    name: "green",
    label: "Success / Fresh / Verified",
    hex: "#45B887",
    textClass: "text-[#45B887]",
    bgClass: "bg-[#45B887]/15",
    borderClass: "border-[#45B887]/30",
  },
  blue: {
    name: "blue",
    label: "Info / Cold Chain / Telemetry",
    hex: "#5B8DEF",
    textClass: "text-[#5B8DEF]",
    bgClass: "bg-[#5B8DEF]/15",
    borderClass: "border-[#5B8DEF]/30",
  },
  mint: {
    name: "mint",
    label: "GAP / Premium / Organic",
    hex: "#70C8B0",
    textClass: "text-[#70C8B0]",
    bgClass: "bg-[#70C8B0]/15",
    borderClass: "border-[#70C8B0]/30",
  },
  gray: {
    name: "gray",
    label: "Neutral / Secondary",
    hex: "#A7A7A7",
    textClass: "text-[#A7A7A7]",
    bgClass: "bg-[#A7A7A7]/15",
    borderClass: "border-[#A7A7A7]/30",
  },
  rose: {
    name: "rose",
    label: "Critical / Warning / Error",
    hex: "#fb7185",
    textClass: "text-[#fb7185]",
    bgClass: "bg-[#fb7185]/15",
    borderClass: "border-[#fb7185]/30",
  },
};

export function isPureBlack(hex: string): boolean {
  const normalized = hex.trim().toLowerCase();
  return (
    normalized === "#000" ||
    normalized === "#000000" ||
    normalized === "rgb(0, 0, 0)" ||
    normalized === "rgb(0,0,0)" ||
    normalized === "black"
  );
}

export function isValidCanvas(hex: string): boolean {
  return hex.trim().toLowerCase() === "#101010";
}

export const isValidCharcoalCanvas = isValidCanvas;

export function isPrimaryText(hex: string): boolean {
  const normalized = hex.trim().toUpperCase();
  return normalized === "#F5F5F5" || normalized === "#FFFFFF";
}

export const isPureWhite = isPrimaryText;

export function isWithinSaturationBounds(scale: number): boolean {
  return scale >= 200 && scale <= 500;
}
