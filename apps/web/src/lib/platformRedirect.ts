import { platformOriginsFor, platformWebHost, type NextedlyWebHost } from "@nexaflow/shared";
import { isPartnerPath, platformPathHost } from "./platformOrigins";

const rootPaths = { login: "/login", signup: "/signup", inbox: "/inbox", partner: "/partner/dashboard" } as const;

export function getPlatformRedirect(hostHeader: string | null, path: string, query: URLSearchParams): URL | null {
  const origin = `https://${hostHeader?.toLowerCase() ?? ""}`;
  const family = platformOriginsFor(origin);
  const host = platformWebHost(origin);
  if (!family || !host || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;

  let target: NextedlyWebHost | null = platformPathHost(path);
  let destinationPath = path;
  if (path === "/auth/google/callback") return null;
  // Previously sent verification/reset links are redeemed on their original host.
  if ((path === "/verify-email" || path === "/reset-password") && query.has("token")) return null;
  if (path === "/" && host in rootPaths) {
    target = host;
    destinationPath = rootPaths[host as keyof typeof rootPaths];
  } else if (host === "partner" && path === "/partner") {
    target = "partner";
    destinationPath = rootPaths.partner;
  } else if (host === "home" && path === "/whatsapp") {
    target = "whatsapp";
    destinationPath = "/";
  } else if (family.partner && host !== "whatsapp" && isPartnerPath(path)) {
    target = "partner";
  } else if (!target && (host === "login" || host === "signup" || host === "inbox" ||
      host === "partner" ||
      (host === "home" && /^\/(dashboard|partner|agent|security)(\/|$)/.test(path)))) {
    target = "whatsapp";
  }
  if (!target || (target === host && destinationPath === path)) return null;

  const targetOrigin = family[target];
  if (!targetOrigin) return null;
  const destination = new URL(destinationPath, targetOrigin);
  for (const [key, value] of query) {
    if (!/^(?:token|access_?token|refresh_?token|session_?id|session_?token|password|code|state|ticket|verifier|pending_?token)$/i.test(key)) {
      destination.searchParams.append(key, value);
    }
  }
  return destination;
}
