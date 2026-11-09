import { NEXTEDLY_ORIGINS } from "@nexaflow/shared";

export function splitOriginsEnabled(): boolean {
  return process.env.NEXTEDLY_SPLIT_ORIGINS === "true" && process.env.API_URL === NEXTEDLY_ORIGINS.api;
}

function legacyWebOrigin(): string {
  return (process.env.WEB_URL || process.env.WEB_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export const loginWebOrigin = () => splitOriginsEnabled() ? NEXTEDLY_ORIGINS.login : legacyWebOrigin();
export const signupWebOrigin = () => splitOriginsEnabled() ? NEXTEDLY_ORIGINS.signup : legacyWebOrigin();
export const workspaceWebOrigin = () => splitOriginsEnabled() ? NEXTEDLY_ORIGINS.whatsapp : legacyWebOrigin();

export function getAllowedWebOrigins(): string[] {
  const origins = [legacyWebOrigin(), ...(process.env.WEB_ORIGINS ?? "").split(",")];
  if (splitOriginsEnabled()) {
    origins.push(NEXTEDLY_ORIGINS.home, NEXTEDLY_ORIGINS.whatsapp, NEXTEDLY_ORIGINS.login, NEXTEDLY_ORIGINS.signup, NEXTEDLY_ORIGINS.inbox);
  }
  return [...new Set(origins.map((origin) => origin.trim()).filter((origin) => {
    try {
      const url = new URL(origin);
      return url.origin === origin && ["http:", "https:"].includes(url.protocol) &&
        (process.env.NODE_ENV !== "production" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    } catch {
      return false;
    }
  }))];
}
