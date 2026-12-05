import { expect, test, type Page } from "@playwright/test";

const ready = (count: number, note: string, href?: string) => ({ status: "ready", count, note, href, items: [] });
const unavailable = { status: "unavailable", note: "Your role cannot view this category.", items: [] };
function summary(agent = false) {
  return { generatedAt: "2026-12-04T01:00:00Z", campaignPeriod: { from: "2026-11-04T01:00:00Z", through: "2026-12-04T01:00:00Z" },
    unread: ready(3, "Unread visible inbound chats. Use Unread in the Inbox.", `${agent ? "/agent/inbox" : "/inbox"}?channel=WHATSAPP`),
    campaigns: agent ? unavailable : { ...ready(7, "Failed outbound attempts created in the past 30 days. A later successful retry does not remove earlier failed attempts.", "/campaigns"), relatedCount: 2, items: [{ label: "Campaign requiring review", detail: "7 failed attempts", href: "/campaigns/campaign-a/report" }] },
    subscription: agent ? unavailable : ready(0, "No software plan expiry within seven days.", "/dashboard/billing"),
    numbers: agent ? unavailable : ready(1, "2 saved numbers; 1 has no saved health. Saved state, not a live Meta check.", "/whatsapp-numbers") };
}
async function fixture(page: Page, baseURL: string, options: { agent?: boolean; dark?: boolean; failure?: boolean; partial?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const role = options.agent ? "AGENT" : "BUSINESS_ADMIN";
  let calls = 0;
  await page.addInitScript(({ role, dark }) => {
    localStorage.setItem("nx_access", `fixture.${btoa(JSON.stringify({ userId: "operator", tenantId: "workspace", role, exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`);
    localStorage.setItem("nx-theme", dark ? "dark" : "light");
  }, { role, dark: options.dark });
  await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin && !url.pathname.startsWith("/realtime") ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "workspace", role, name: "Local operator", email: "operator@example.test" } });
    if (url.pathname === "/api/v1/language-settings") return ok({
      setting: { tenantId: "workspace", languageCode: "en", locale: "en-IN", direction: "LTR", allowAutoTranslate: false, requireApprovalForSensitive: true, canUpdatePreference: true },
      policy: { source: "customer", defaultLanguageCode: "en", allowedLanguages: ["en"], allowCustomerOverride: true },
      languages: [{ code: "en", name: "English", nativeName: "English", direction: "LTR", isLaunchLanguage: true }],
    });
    if (url.pathname === "/api/v1/currency-settings") return ok({
      setting: { tenantId: "workspace", currencyCode: "INR", locale: "en-IN", symbol: "₹", minorUnit: 2, showConvertedAmounts: false, canUpdatePreference: true },
      policy: { source: "customer", defaultCurrencyCode: "INR", settlementCurrencyCode: "INR", allowedCurrencies: ["INR"], passThroughCustomerCurrency: false },
      currencies: [{ code: "INR", name: "Indian Rupee", symbol: "₹", minorUnit: 2, isLaunchCurrency: true }],
    });
    if (url.pathname === "/api/v1/needs-attention") {
      calls += 1;
      if (options.failure && calls === 1) return route.fulfill({ status: 503, headers, json: { success: false, error: { code: "UNAVAILABLE", message: "Could not load saved activity." } } });
      const data = summary(options.agent);
      if (options.partial && calls === 1) data.numbers = { status: "error", note: "This section could not be loaded. Refresh to try again.", items: [] };
      return ok(data);
    }
    if (url.pathname.endsWith("/unread-count")) return ok({ count: 0 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside the attention fixture." } } });
  });
  await page.goto("/needs-attention");
  return () => calls;
}

test("keeps counts separate, explains historical failures and links to the exact report", async ({ page, baseURL }) => {
  const calls = await fixture(page, baseURL!);
  const campaigns = page.getByRole("region", { name: "Failed campaign attempts" });
  await expect(campaigns).toContainText("Across 2 campaigns");
  await expect(campaigns).toContainText("later successful retry does not remove");
  await expect(campaigns.getByRole("link", { name: /Campaign requiring review/ })).toHaveAttribute("href", "/campaigns/campaign-a/report");
  await expect(page.getByRole("link", { name: "Open Billing" })).toHaveAttribute("href", "/dashboard/billing");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(calls).toBe(2); await expect(campaigns).toContainText("Across 2 campaigns");
});

test("an Agent sees assigned unread activity without false zeroes for restricted categories", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { agent: true });
  await expect(page.getByRole("link", { name: "Open WhatsApp Inbox" })).toHaveAttribute("href", "/agent/inbox?channel=WHATSAPP");
  for (const name of ["Failed campaign attempts", "Software plan expiry", "WhatsApp numbers requiring action"]) {
    const section = page.getByRole("region", { name }); await expect(section).toContainText("Unavailable for this account"); await expect(section.getByRole("link")).toHaveCount(0);
  }
});

test("temporary whole-page failures preserve retry and do not display stale counts", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { failure: true });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Could not load saved activity");
  await expect(page.getByRole("region", { name: "Unread WhatsApp chats" })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("region", { name: "Unread WhatsApp chats" })).toContainText("3");
});

test("a failed section stays explicit while other categories and section retry work", async ({ page, baseURL }) => {
  const calls = await fixture(page, baseURL!, { partial: true });
  const numbers = page.getByRole("region", { name: "WhatsApp numbers requiring action" });
  await expect(numbers).toContainText("Could not load"); await expect(numbers.getByRole("alert")).toContainText("Refresh to try again");
  await expect(page.getByRole("region", { name: "Unread WhatsApp chats" })).toContainText("3");
  await numbers.getByRole("button", { name: "Retry WhatsApp numbers requiring action" }).click();
  await expect.poll(calls).toBe(2); await expect(numbers).toContainText("Saved state, not a live Meta check");
});

for (const dark of [false, true]) test(`mobile ${dark ? "dark" : "light"} attention controls are readable and keyboard accessible`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await fixture(page, baseURL!, { dark });
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await expect(page.getByRole("region", { name: "Unread WhatsApp chats" })).toBeVisible();
  await refresh.focus(); await expect(refresh).toBeFocused(); expect((await refresh.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.getByRole("heading", { name: "Needs attention", exact: true }).evaluate(element => getComputedStyle(element).color)).not.toBe("rgba(0, 0, 0, 0)");
});
