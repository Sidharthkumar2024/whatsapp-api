import { useColorScheme } from "react-native";
import { PARTNER_APP_BRAND } from "./lib/appBrand";

export const lightPalette = {
  background: "#F6F8F5",
  surface: "#FFFFFF",
  surfaceMuted: "#EDF2EE",
  elevated: "#FFFFFF",
  text: "#14271F",
  textMuted: "#586A60",
  border: "#D7E1DA",
  controlBorder: "#7F9186",
  primary: "#147B58",
  primaryStrong: "#116347",
  primarySoft: "#E6F5EC",
  onPrimary: "#FFFFFF",
  accent: "#159669",
  danger: "#B42318",
  dangerSoft: "#FEE4E2",
  warning: "#B54708",
  warningSoft: "#FEF0C7",
  info: "#175CD3",
  infoSoft: "#E8F1FF",
  overlay: "rgba(12, 30, 22, 0.5)",
  chatBackground: "#F0F4EF",
  bubbleInbound: "#FFFFFF",
  bubbleOutbound: "#E9F8F1",
  composer: "#F9FBF8",
} as const;

export const darkPalette = {
  background: "#101813",
  surface: "#17221B",
  surfaceMuted: "#233229",
  elevated: "#293B30",
  text: "#F1F7F2",
  textMuted: "#AEC1B4",
  border: "#374B3E",
  controlBorder: "#718779",
  primary: "#87DAB0",
  primaryStrong: "#A2E6BF",
  primarySoft: "#1D3B2B",
  onPrimary: "#102C1D",
  accent: "#87DAB0",
  danger: "#FF8A80",
  dangerSoft: "#4A211F",
  warning: "#FDBA74",
  warningSoft: "#49331D",
  info: "#84ADFF",
  infoSoft: "#19365F",
  overlay: "rgba(0, 0, 0, 0.66)",
  chatBackground: "#0E1711",
  bubbleInbound: "#233229",
  bubbleOutbound: "#114A3A",
  composer: "#233229",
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
  shadowColor: "#10271B",
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;
