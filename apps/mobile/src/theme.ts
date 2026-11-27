import { useColorScheme } from "react-native";
import { PARTNER_APP_BRAND } from "./lib/appBrand";

export const lightPalette = {
  background: "#F7F7FA",
  surface: "#FFFFFF",
  surfaceMuted: "#F1F1F5",
  elevated: "#FFFFFF",
  text: "#17171F",
  textMuted: "#6C6C78",
  border: "#E4E4EB",
  primary: "#5C52D6",
  primaryStrong: "#4B41BE",
  primarySoft: "#EEEDFF",
  onPrimary: "#FFFFFF",
  accent: "#159669",
  danger: "#B42318",
  dangerSoft: "#FEE4E2",
  warning: "#B54708",
  warningSoft: "#FEF0C7",
  info: "#175CD3",
  infoSoft: "#E8F1FF",
  overlay: "rgba(18, 18, 26, 0.5)",
  chatBackground: "#F3F3F7",
  bubbleInbound: "#FFFFFF",
  bubbleOutbound: "#E9F8F1",
  composer: "#FBFBFD",
} as const;

export const darkPalette = {
  background: "#12121A",
  surface: "#181821",
  surfaceMuted: "#23232E",
  elevated: "#292934",
  text: "#F4F4F8",
  textMuted: "#AAAAB6",
  border: "#30303B",
  primary: "#8B82F6",
  primaryStrong: "#A7A1FF",
  primarySoft: "#2C2852",
  onPrimary: "#FFFFFF",
  accent: "#55D6A3",
  danger: "#FF8A80",
  dangerSoft: "#4A211F",
  warning: "#FDBA74",
  warningSoft: "#49331D",
  info: "#84ADFF",
  infoSoft: "#19365F",
  overlay: "rgba(0, 0, 0, 0.66)",
  chatBackground: "#101017",
  bubbleInbound: "#23232E",
  bubbleOutbound: "#114A3A",
  composer: "#23232E",
} as const;

export type Palette = {
  [Key in keyof typeof lightPalette]: string;
};

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function mix(first: string, second: string, amount: number): string {
  const a = rgb(first);
  const b = rgb(second);
  return "#" + a.map((channel, i) => Math.round(channel * (1 - amount) + b[i] * amount).toString(16).padStart(2, "0")).join("");
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((channel) => {
    const fraction = channel / 255;
    return fraction <= 0.04045 ? fraction / 12.92 : ((fraction + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function partnerPalette(base: Palette, brand: string, isDark: boolean): Palette {
  const soft = mix(base.surface, brand, 0.13);
  const extreme = isDark ? "#FFFFFF" : "#000000";
  let primary = brand;
  // An owner-selected color can be too light or too dark for text in either theme.
  for (let step = 0; step <= 20; step += 1) {
    primary = mix(brand, extreme, step / 20);
    if ([base.surface, base.surfaceMuted, base.elevated, base.background, soft].every((bg) => contrast(primary, bg) >= 4.5)) break;
  }
  const onPrimary = contrast(primary, "#FFFFFF") >= 4.5 ? "#FFFFFF" : "#000000";
  return { ...base, primary, primaryStrong: primary, primarySoft: soft, onPrimary };
}

const brandedLightPalette = PARTNER_APP_BRAND && partnerPalette(lightPalette, PARTNER_APP_BRAND.brandColor, false);
const brandedDarkPalette = PARTNER_APP_BRAND && partnerPalette(darkPalette, PARTNER_APP_BRAND.brandColor, true);

export function usePalette(): Palette {
  return useColorScheme() === "dark" ? brandedDarkPalette ?? darkPalette : brandedLightPalette ?? lightPalette;
}

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const shadow = {
  shadowColor: "#12121A",
  shadowOpacity: 0.08,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 3,
} as const;
