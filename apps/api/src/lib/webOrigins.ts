import { NEXADLY_ORIGINS, platformOriginsFor } from "@nexaflow/shared";

export function getSplitWebOrigins() {
  const apiOrigin = process.env.API_URL;
  if (process.env.NEXTEDLY_SPLIT_ORIGINS !== "true" || !apiOrigin) return null;
  const origins = platformOriginsFor(apiOrigin);
  return origins?.api === apiOrigin ? origins : null;
}

export function splitOriginsEnabled(): boolean {
  return getSplitWebOrigins() !== null;
}

export function splitBrowserNamespace(): "nexadly" | "nextedly" | null {
  const origins = getSplitWebOrigins();
  if (!origins) return null;
  return origins.home === NEXADLY_ORIGINS.home ? "nexadly" : "nextedly";
}

function legacyWebOrigin(): string {
  return (process.env.WEB_URL || process.env.WEB_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export const loginWebOrigin = () => getSplitWebOrigins()?.login ?? legacyWebOrigin();
export const signupWebOrigin = () => getSplitWebOrigins()?.signup ?? legacyWebOrigin();
export const workspaceWebOrigin = () => getSplitWebOrigins()?.whatsapp ?? legacyWebOrigin();
export const partnerWebOrigin = () => getSplitWebOrigins()?.partner ?? workspaceWebOrigin();

export function getAllowedWebOrigins(): string[] {
  const origins = [legacyWebOrigin(), ...(process.env.WEB_ORIGINS ?? "").split(",")];
  const split = getSplitWebOrigins();
  if (split) {
    origins.push(split.home, split.whatsapp, split.login, split.signup, split.inbox);
    if (split.partner) origins.push(split.partner);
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
