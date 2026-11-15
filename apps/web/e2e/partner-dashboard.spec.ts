import { expect, test } from "@playwright/test";

test("Partner dashboard uses real fixture totals and readable theme controls", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const periods: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "partner-fixture");
    localStorage.setItem("nexaflow_partner_theme_v2", "light");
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
      case "/api/v1/partner/menu-config": return success(null);
      default: return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/partner/dashboard");
  const heading = page.getByRole("heading", { name: "Welcome back, Partner fixture" });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS("color", "rgb(23, 23, 31)");
  await expect(page.getByText("321 Cr", { exact: true })).toBeVisible();
  await expect(page.getByText("4,520 Credits", { exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Usage period" }).selectOption("7d");
  await expect(page.getByText("13", { exact: true })).toBeVisible();
  expect(periods).toContain("7d");

  const theme = page.getByRole("button", { name: "Preview partner theme" });
  for (let index = 0; index < 3; index += 1) await theme.click();
  await expect(heading).toHaveCSS("color", "rgb(232, 241, 236)");
  await page.setViewportSize({ width: 390, height: 840 });
  const menu = page.getByRole("button", { name: "Open partner navigation" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});
