import { expect, test } from "@playwright/test";

test("partner owner prepares a branded portal, copies DNS and rechecks before opening login", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const host = "www.brand.example";
  const branding = { id: "brand-1", logoUrl: null, logoSquareUrl: null, faviconUrl: null, primaryColor: "#116644", secondaryColor: "#f0f0f0", accentColor: "#ff6600", fontFamily: "Inter" };
  const dnsRecords = [
    { type: "CNAME", host, value: "customers.platform.example" },
    { type: "TXT", host: `_nexaflow_verify.${host}`, value: "nexaflow-verify=test" },
  ];
  const bodies: unknown[] = [];
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "partner-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", tenantId: "partner", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Partner Owner", email: "owner@example.test" } });
      case "/api/v1/partner/whitelabel": return success(branding);
      case "/api/v1/partner/program": return success({ tier: { name: "White-label", whiteLabel: true, isActive: true } });
      case "/api/v1/partner/whitelabel/email-sender": return success({ emailFromAddress: null, emailFromName: null, emailDomainVerifiedAt: null });
      case "/api/v1/domains": return success([]);
      case "/api/v1/partner/whitelabel/setup": {
        bodies.push(request.postDataJSON());
        const live = bodies.length === 2;
        return success({
          branding, paused: false, checkFailed: false,
          dns: live ? null : { status: "configured", recordsCreated: 2 },
          domain: { id: "portal-domain", domain: host, status: live ? "LIVE" : "SSL_PENDING", lastError: null, records: dnsRecords },
          loginUrl: live ? `https://${host}/login` : null,
        });
      }
      default: return success(null);
    }
  });

  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/partner/whitelabel");
  const panel = page.getByRole("region", { name: "Set up your branded customer portal" });
  await expect(page.locator(".nx-partner-shell")).toHaveAttribute("data-portal-appearance", "dark");
  await expect(panel.getByRole("heading")).toHaveCSS("color", "rgb(244, 244, 245)");
  await expect(panel).toHaveCSS("background-color", "rgb(20, 20, 22)");
  await panel.getByRole("textbox", { name: "Brand name" }).fill("Brand Co");
  await panel.getByRole("textbox", { name: "Customer portal domain" }).fill(host);
  await panel.getByRole("checkbox", { name: "Add DNS records through my connected Cloudflare zone" }).check();
  await panel.getByRole("button", { name: "Set up white label" }).click();
  await expect(panel.getByText("Waiting for SSL")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Open branded login" })).toHaveCount(0);
  await panel.getByRole("button", { name: "Copy DNS records" }).click();
  await expect(panel.getByText("DNS records copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`CNAME\t${host}\tcustomers.platform.example`);
  await panel.getByRole("button", { name: "Check DNS and SSL" }).click();
  await expect(panel.getByRole("link", { name: "Open branded login" })).toHaveAttribute("href", `https://${host}/login`);
  expect(bodies).toEqual([
    expect.objectContaining({ domain: host, branding: expect.objectContaining({ brandName: "Brand Co" }), applyDns: true }),
    { domain: host },
  ]);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
