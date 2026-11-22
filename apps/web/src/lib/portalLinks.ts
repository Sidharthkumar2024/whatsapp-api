function withoutTrailingSlash(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function joinPortalPath(base: string | undefined, path: string): string {
  if (!base?.trim()) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${withoutTrailingSlash(base)}${normalizedPath}`;
}

/**
 * Public-site links stay local in development, while production can point the
 * customer and partner controls at separate hosts (for example
 * admin.brand.com and partner.brand.com) without rebuilding page components.
 */
export function customerPortalHref(path: string): string {
  return joinPortalPath(process.env.NEXT_PUBLIC_CUSTOMER_PORTAL_URL, path);
}

export function partnerPortalHref(path: string): string {
  return joinPortalPath(process.env.NEXT_PUBLIC_PARTNER_PORTAL_URL, path);
}

export const ANDROID_PREVIEW_APK_URL = "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.1.apk";
export const ANDROID_INBOX_PREVIEW_APK_URL = "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Inbox-Preview-0.2.1-arm64.apk";

