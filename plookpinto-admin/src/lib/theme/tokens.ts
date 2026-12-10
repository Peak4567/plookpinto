/**
 * Pinto Agri-Hub Light Botanical Design System Tokens
 * Mirrors PlookPinto Mobile App (plookpinto-frontend/src/theme/tokens.ts)
 */

export interface ElevationLayers {
  layer0: string;
  layer1: string;
  layer2: string;
  layer3: string;
  layer4: string;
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
  light: FlatThemeTokens;
  dark: FlatThemeTokens;
} = {
  light: {
    elevation: {
      layer0: "#F6F6F6",
      layer1: "#FFFFFF",
      layer2: "#FFFFFF",
      layer3: "#F6F7F6",
      layer4: "#E8F5E9",
    },
    textPrimary: "#1F1F1F",
    textSecondary: "#424242",
    textMuted: "#666666",
    borderSubtle: "#EAECE8",
    cardBorder: "#E5EAE5",
    primaryButton: "#2E7D32",
  },
  dark: {
    elevation: {
      layer0: "#F6F6F6",
      layer1: "#FFFFFF",
      layer2: "#FFFFFF",
      layer3: "#F6F7F6",
      layer4: "#E8F5E9",
    },
    textPrimary: "#1F1F1F",
    textSecondary: "#424242",
    textMuted: "#666666",
    borderSubtle: "#EAECE8",
    cardBorder: "#E5EAE5",
    primaryButton: "#2E7D32",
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
    hex: "#2E7D32",
    textClass: "text-[#1B5E20]",
    bgClass: "bg-[#E8F5E9]",
    borderClass: "border-[#C8E6C9]",
  },
  blue: {
    name: "blue",
    label: "Info / Cold Chain / Telemetry",
    hex: "#1D4ED8",
    textClass: "text-[#1D4ED8]",
    bgClass: "bg-[#DBEAFE]",
    borderClass: "border-[#BFDBFE]",
  },
  mint: {
    name: "mint",
    label: "GAP / Premium / Organic",
    hex: "#0F766E",
    textClass: "text-[#0F766E]",
    bgClass: "bg-[#CCFBF1]",
    borderClass: "border-[#99F6E4]",
  },
  gray: {
    name: "gray",
    label: "Neutral / Secondary",
    hex: "#666666",
    textClass: "text-[#424242]",
    bgClass: "bg-[#F3F4F6]",
    borderClass: "border-[#E5E7EB]",
  },
  rose: {
    name: "rose",
    label: "Critical / Warning / Error",
    hex: "#D92D20",
    textClass: "text-[#D92D20]",
    bgClass: "bg-[#FEECEB]",
    borderClass: "border-[#FECACA]",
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
  const n = hex.trim().toLowerCase();
  return n === "#f6f6f6" || n === "#101010";
}

export const isValidCharcoalCanvas = isValidCanvas;

export function isPrimaryText(hex: string): boolean {
  const normalized = hex.trim().toUpperCase();
  return normalized === "#1F1F1F" || normalized === "#F5F5F5" || normalized === "#FFFFFF";
}

export const isPureWhite = isPrimaryText;

export function isWithinSaturationBounds(scale: number): boolean {
  return scale >= 200 && scale <= 500;
}
