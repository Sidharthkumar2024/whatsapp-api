import { afterEach, describe, expect, it, vi } from "vitest";
import { NEXADLY_ORIGINS, NEXTEDLY_ORIGINS, UserRole } from "@nexaflow/shared";
import { getPlatformRedirect } from "./platformRedirect";
import { inboxDestination, isPlatformSessionOrigin, loginHref, navigatePlatform, platformAppHref, signupHref } from "./platformOrigins";
import { resolveApiBase } from "./apiBase";

const redirect = (host: string, path: string, query = "") =>
  getPlatformRedirect(host, path, new URLSearchParams(query))?.href;

describe("Nextedly routing", () => {
  it("routes known public entries and role surfaces to exact hosts", () => {
    expect(redirect("nextedly.com", "/whatsapp")).toBe("https://whatsapp.nextedly.com/");
    expect(redirect("whatsapp.nextedly.com", "/login", "billing=1&plan=PRO")).toBe("https://login.nextedly.com/login?billing=1&plan=PRO");
    expect(redirect("login.nextedly.com", "/")).toBe("https://login.nextedly.com/login");
    expect(redirect("signup.nextedly.com", "/")).toBe("https://signup.nextedly.com/signup");
    expect(redirect("inbox.nextedly.com", "/")).toBe("https://inbox.nextedly.com/inbox");
    expect(redirect("whatsapp.nextedly.com", "/agent/inbox")).toBe("https://inbox.nextedly.com/agent/inbox");
    expect(redirect("inbox.nextedly.com", "/agent/tasks")).toBe("https://whatsapp.nextedly.com/agent/tasks");
    expect(redirect("inbox.nextedly.com", "/inbox")).toBeUndefined();
  });

  it("routes the real Nexadly DNS family without sending users or API calls to the legacy family", () => {
    expect(redirect("nexadly.com", "/whatsapp")).toBe("https://whatsapp.nexadly.com/");
    expect(redirect("whatsapp.nexadly.com", "/login", "continue=inbox&token=secret")).toBe("https://login.nexadly.com/login?continue=inbox");
    expect(redirect("login.nexadly.com", "/")).toBe("https://login.nexadly.com/login");
    expect(redirect("signup.nexadly.com", "/")).toBe("https://signup.nexadly.com/signup");
    expect(redirect("inbox.nexadly.com", "/")).toBe("https://inbox.nexadly.com/inbox");
    expect(redirect("inbox.nexadly.com", "/agent/tasks")).toBe("https://whatsapp.nexadly.com/agent/tasks");
    expect(redirect("whatsapp.nexadly.com.evil.test", "/signup")).toBeUndefined();
    expect(signupHref("/signup", NEXADLY_ORIGINS.whatsapp)).toBe("https://signup.nexadly.com/signup");
    expect(platformAppHref("/inbox", NEXADLY_ORIGINS.login)).toBe("https://inbox.nexadly.com/inbox");
    const replace = vi.fn();
    vi.stubGlobal("window", { location: { origin: NEXADLY_ORIGINS.whatsapp, replace } });
    vi.stubEnv("NEXT_PUBLIC_API_URL", NEXTEDLY_ORIGINS.api);
    expect(resolveApiBase()).toBe(NEXADLY_ORIGINS.api);
    navigatePlatform(`${NEXTEDLY_ORIGINS.login}/login`, vi.fn());
    expect(replace).not.toHaveBeenCalled();
    navigatePlatform(`${NEXADLY_ORIGINS.login}/login`, vi.fn());
    expect(replace).toHaveBeenCalledWith("https://login.nexadly.com/login");
  });

  it("leaves local, custom and corporate hosts intact and omits auth credentials from redirects", () => {
    expect(redirect("nextedly.com", "/")).toBeUndefined();
    expect(redirect("localhost:3202", "/inbox")).toBeUndefined();
    expect(redirect("customer.nextedly.com", "/login")).toBeUndefined();
    expect(redirect("whatsapp.nextedly.com.evil.test", "/signup")).toBeUndefined();
    expect(redirect("whatsapp.nextedly.com", "/verify-email", "token=old-link")).toBeUndefined();
    expect(redirect("whatsapp.nextedly.com", "/reset-password", "token=old-link")).toBeUndefined();
    expect(redirect("whatsapp.nextedly.com", "/login", "password=x&token=x&accessToken=x&sessionToken=x&continue=inbox")).toBe("https://login.nextedly.com/login?continue=inbox");
  });

  it("gives Nexadly partners a dedicated host while preserving legacy and custom partner sessions", () => {
    expect(redirect("partner.nexadly.com", "/", "portal=reseller&token=secret")).toBe("https://partner.nexadly.com/partner/dashboard?portal=reseller");
    expect(redirect("partner.nexadly.com", "/partner")).toBe("https://partner.nexadly.com/partner/dashboard");
    expect(redirect("partner.nexadly.com", "/partner/plan")).toBeUndefined();
    expect(redirect("partner.nexadly.com", "/login", "portal=reseller")).toBe("https://login.nexadly.com/login?portal=reseller");
    expect(redirect("partner.nexadly.com", "/security")).toBe("https://whatsapp.nexadly.com/security");
    expect(redirect("login.nexadly.com", "/partner/tickets")).toBe("https://partner.nexadly.com/partner/tickets");
    expect(redirect("login.nextedly.com", "/partner/tickets")).toBe("https://whatsapp.nextedly.com/partner/tickets");
    expect(redirect("whatsapp.nexadly.com", "/partner/plan")).toBeUndefined();
    expect(redirect("reseller-example.nexadly.com", "/partner/plan")).toBeUndefined();
    expect(redirect("partner.nexadly.com.attacker.example", "/login")).toBeUndefined();
    expect(platformAppHref("/partner/dashboard", NEXADLY_ORIGINS.login)).toBe("https://partner.nexadly.com/partner/dashboard");
    expect(platformAppHref("/partner/tickets", NEXADLY_ORIGINS.partner)).toBe("/partner/tickets");
    expect(platformAppHref("/partner/plan", NEXADLY_ORIGINS.whatsapp)).toBe("/partner/plan");
    expect(isPlatformSessionOrigin(NEXADLY_ORIGINS.partner)).toBe(true);
    expect(isPlatformSessionOrigin("https://partner.nextedly.com")).toBe(false);
  });

  it("builds origin-aware links and chooses the inbox only for eligible roles", () => {
    expect(signupHref("/signup?billing=1", NEXTEDLY_ORIGINS.whatsapp)).toBe("https://signup.nextedly.com/signup?billing=1");
    expect(loginHref("/login", "https://customer.example")).toBe("/login");
    expect(platformAppHref("/dashboard", NEXTEDLY_ORIGINS.login)).toBe("https://whatsapp.nextedly.com/dashboard");
    expect(platformAppHref("//evil.test", NEXTEDLY_ORIGINS.login)).toBe("/");
    expect(inboxDestination(UserRole.AGENT, true)).toBe("/agent/inbox");
    expect(inboxDestination(UserRole.BUSINESS_ADMIN, true)).toBe("/inbox");
    expect(inboxDestination(UserRole.WHITE_LABEL_ADMIN, true)).toBeNull();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
