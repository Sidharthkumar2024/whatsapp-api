import { expect, test } from "@playwright/test";

test("Partner dashboard uses real fixture totals and readable theme controls", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const periods: string[] = [];
  let assistantRequests = 0;
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "partner-fixture");
    localStorage.setItem("nx-theme", "light");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "partner-owner", tenantId: "partner-tenant", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Partner Owner", email: "partner@example.test" } });
      case "/api/v1/partner/dashboard": {
        const period = url.searchParams.get("period") ?? "30d";
        periods.push(period);
        return success({ partnerName: "Partner fixture", customers: 4, activeCustomers: 3, contacts: 10, usage: { period, messages: period === "7d" ? 13 : 72, aiCostInCents: 0 }, walletBalanceCredits: 321, creditLimitCredits: 400, demosExpiringSoon: 0, billingCurrency: "INR", activeSubscriptionCount: 3, baseMrrInPaisa: 10_000, agencyProfitInPaisa: 900, partnerMarginEnabled: true, partnerMarginBps: 900, planDistribution: [] });
      }
      case "/api/v1/partner/customer-health": return success([{ tenantId: "studio", tenantName: "Studio Bloom", status: "ACTIVE", score: 72, tier: "AT_RISK", recommendation: "Review the customer wallet balance before the next campaign.", assessedAt: "2026-11-20T00:00:00Z", metrics: { messages30d: 240, complianceReview30d: 0, complianceBlock30d: 0, walletRiskTier: "LOW_BALANCE" } }]);
      case "/api/v1/partner/assistant/summary": assistantRequests += 1; return route.fulfill({ status: 503, headers, json: { success: false } });
      case "/api/v1/partner/menu-config": return success(null);
      default: return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/partners");
  await page.getByRole("link", { name: "Open reseller portal" }).click();
  const heading = page.getByRole("heading", { name: "Welcome back, Partner fixture" });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS("color", "rgb(23, 23, 31)");
  const assistant = page.getByRole("heading", { name: "Portfolio summary unavailable" });
  await expect(assistant).toBeVisible();
  await expect(assistant).toHaveCSS("color", "rgb(23, 23, 31)");
  await expect(page.getByRole("button", { name: "Refresh assistant" })).toHaveCSS("min-height", "48px");
  await expect(page.getByRole("link", { name: "+ Onboard Client" })).toHaveCSS("min-height", "48px");
  await expect(page.getByRole("heading", { name: "Customer Health Radar" })).toBeVisible();
  await expect(page.getByText("Studio Bloom", { exact: true })).toBeVisible();
  const requestsBeforeRefresh = assistantRequests;
  await page.getByRole("button", { name: "Refresh assistant" }).click();
  await expect.poll(() => assistantRequests).toBe(requestsBeforeRefresh + 1);
  await expect(assistant).toBeVisible();
  await expect(page.getByText("321 Cr", { exact: true })).toBeVisible();
  await expect(page.getByText("4,520 Credits", { exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Usage period" }).selectOption("7d");
  await expect(page.getByText("13", { exact: true })).toBeVisible();
  expect(periods).toContain("7d");

  await page.screenshot({ path: test.info().outputPath("nexa-partner-dashboard-light.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator(".nx-partner-shell")).toHaveAttribute("data-portal-appearance", "dark");
  await expect(page.locator(".nx-partner-shell")).toHaveCSS("background-color", "rgb(17, 26, 23)");
  await expect(page.locator(".nx-surface").first()).toHaveCSS("border-top-color", "rgb(52, 73, 62)");
  await expect(page.getByRole("link", { name: "View customers", exact: true })).toHaveCSS("color", "rgb(188, 181, 255)");
  const lightness = await assistant.evaluate((element) => {
    const channels = getComputedStyle(element).color.match(/\d+/g)!.slice(0, 3).map(Number);
    return channels.reduce((total, channel) => total + channel, 0);
  });
  expect(lightness).toBeGreaterThan(600);
  await page.screenshot({ path: test.info().outputPath("nexa-partner-dashboard-dark.png"), fullPage: true, animations: "disabled" });
  await page.locator(".nx-surface").filter({ has: page.getByRole("heading", { name: "Customer Health Radar" }) }).screenshot({ path: test.info().outputPath("nexa-partner-health-dark.png"), animations: "disabled" });
  await page.locator("main").evaluate((element) => { element.scrollTop = 0; });
  await page.setViewportSize({ width: 390, height: 840 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("nexa-partner-dashboard-mobile.png"), fullPage: true, animations: "disabled" });
  const menu = page.getByRole("button", { name: "Open partner navigation" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("partner staff entering through the reseller link go to Tickets", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let dashboardRequests = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "partner-staff-fixture"));
  await page.route("**/api/v1/**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname.startsWith("/api/v1/partner/dashboard")) dashboardRequests++;
    const data = pathname === "/api/v1/auth/me"
      ? { user: { id: "staff", tenantId: "reseller", role: "WHITE_LABEL_ADMIN", partnerRole: "STAFF", name: "Test Staff" } }
      : [];
    return route.fulfill({ headers, json: { success: true, data } });
  });
  await page.goto("/partners");
  await page.getByRole("link", { name: "Open reseller portal" }).click();
  await expect(page).toHaveURL(/\/partner\/tickets$/);
  expect(dashboardRequests).toBe(0);
});
