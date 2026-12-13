import Constants from "expo-constants";

type PartnerBrand = {
  appName: string;
  brandColor: string;
  welcomeText?: string;
  portalOrigin: string;
  apiOrigin: string;
};

function readBrandedConfig(): PartnerBrand | null {
  const config = Constants.expoConfig?.extra?.partnerAndroid;
  if (!config || typeof config.appName !== "string" || !/^#[0-9a-f]{6}$/i.test(config.brandColor)) return null;
  if (typeof config.portalOrigin !== "string" || typeof config.apiOrigin !== "string") return null;
  try {
    const portal = new URL(config.portalOrigin);
    const api = new URL(config.apiOrigin);
    if (portal.origin !== config.portalOrigin || api.origin !== config.apiOrigin ||
      portal.protocol !== "https:" || api.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return {
    appName: config.appName,
    brandColor: config.brandColor,
    welcomeText: typeof config.welcomeText === "string" ? config.welcomeText : undefined,
    portalOrigin: config.portalOrigin,
    apiOrigin: config.apiOrigin,
  };
}

export const PARTNER_APP_BRAND = readBrandedConfig();
export const MOBILE_DISPLAY_NAME = PARTNER_APP_BRAND?.appName ?? Constants.expoConfig?.name ?? "Nexa Flow";
