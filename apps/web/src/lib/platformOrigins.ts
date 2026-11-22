import { platformOriginsFor, platformWebHost, type NextedlyWebHost, type UserRole } from "@nexaflow/shared";

const routeUnder = (path: string, root: string) => path === root || path.startsWith(`${root}/`);
export const isPartnerPath = (path: string) => routeUnder(path, "/partner");

export function platformPathHost(path: string): NextedlyWebHost | null {
  if (routeUnder(path, "/login") || routeUnder(path, "/reset-password")) return "login";
  if (routeUnder(path, "/signup") || routeUnder(path, "/verify-email")) return "signup";
  if (routeUnder(path, "/inbox") || routeUnder(path, "/dashboard/inbox") || routeUnder(path, "/agent/inbox")) return "inbox";
  return null;
}

export function currentWebOrigin(): string {
  return typeof window === "undefined" ? "" : window.location.origin;
}

export function platformHref(path: string, target: NextedlyWebHost, origin = currentWebOrigin()): string {
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\s]/.test(path)) return "/";
  const destination = platformOriginsFor(origin)?.[target];
  const host = platformWebHost(origin);
  return destination && host && host !== target ? new URL(path, destination).href : path;
}

export const signupHref = (path = "/signup", origin = currentWebOrigin()) => platformHref(path, "signup", origin);
export const loginHref = (path = "/login", origin = currentWebOrigin()) => platformHref(path, "login", origin);
export const whatsappHref = (path = "/", origin = currentWebOrigin()) => platformHref(path, "whatsapp", origin);

export function platformAppHref(path: string, origin = currentWebOrigin()): string {
  const pathname = path.split(/[?#]/, 1)[0];
  const host = platformWebHost(origin);
  // Existing partner and support sessions on the workspace host use
  // origin-bound tokens. Fresh canonical sign-ins can use the partner host.
  if (isPartnerPath(pathname) && host !== "whatsapp" && platformOriginsFor(origin)?.partner) {
    return platformHref(path, "partner", origin);
  }
  return platformHref(path, platformPathHost(pathname) ?? "whatsapp", origin);
}

export function inboxDestination(role: UserRole, requested: boolean): string | null {
  if (!requested) return null;
  if (role === "AGENT") return "/agent/inbox";
  return role === "BUSINESS_ADMIN" || role === "TEAM_LEAD" ? "/inbox" : null;
}

export function isPlatformSessionOrigin(origin = currentWebOrigin()): boolean {
  const host = platformWebHost(origin);
  return host === "login" || host === "whatsapp" || host === "inbox" || host === "partner";
}

export function navigatePlatform(href: string, navigate: (path: string) => void): void {
  if (href.startsWith("https://")) {
    const url = new URL(href);
    if (!url.username && !url.password && platformWebHost(url.origin) &&
        platformOriginsFor(url.origin) === platformOriginsFor(currentWebOrigin())) window.location.replace(href);
  } else if (href.startsWith("/") && !href.startsWith("//") && !href.includes("\\")) navigate(href);
}
