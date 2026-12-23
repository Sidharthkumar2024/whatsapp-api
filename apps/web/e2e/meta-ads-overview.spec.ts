import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

async function setup(page: Page, baseURL: string, options: { missing?: boolean; hold?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  const state = { oldArrived: false, oldFinished: false, failed: false, writes: [] as string[] };
  await page.addInitScript(() => localStorage.setItem("nx_access", "meta-overview-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") { state.writes.push(url.pathname); return route.fulfill({ status: 405, headers, json: { success: false } }); }
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Ad owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/meta-ads/connection") return ok({ adAccountId: "123", adAccountName: "Fixture ad account", currency: "INR", timeZoneName: "Asia/Kolkata" });
    if (url.pathname === "/api/v1/meta-ads/campaigns") {
      const datePreset = url.searchParams.get("datePreset"), old = datePreset === "last_7d";
      if (old && options.hold) { state.oldArrived = true; await held; }
      if (state.failed) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Campaign insights temporarily unavailable." } } });
      const campaigns = [
        { id: "first", name: old ? "Earlier campaign" : "Current campaign", status: "ACTIVE", effective_status: "ACTIVE", insights: { spend: old ? "125.50" : "80.00", impressions: "1000", clicks: "50" } },
        { id: "second", name: "Paused campaign", status: "PAUSED", effective_status: "PAUSED", insights: options.missing ? null : { spend: "24.50", impressions: "500", clicks: "25" } },
      ];
      await ok({ datePreset, campaigns });
      if (old && options.hold) state.oldFinished = true;
      return;
    }
    if (url.pathname === "/api/v1/meta-ads/ctwa-report") return ok({ ads: [] });
    if (url.pathname === "/api/v1/ads-oauth/readiness") return ok({ metaAds: false, googleAds: false });
    if (url.pathname.endsWith("/capabilities")) return ok({ available: false, reason: "Connect your own provider." });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Not configured in fixture." } } });
  });
  return { state, release: () => release() };
}

test("Ad analytics derives its six cards and metric comparison from the selected campaigns", async ({ page, baseURL }) => {
  const f = await setup(page, baseURL!); await page.goto("/meta-ads");
  const summary = page.getByLabel("Meta campaign summary", { exact: true });
  await expect(summary.locator('dd[aria-label$=" value"]')).toHaveText([/150\.00/, "1,500", "75", "5%", /2\.00/, "1 / 2"]);
  await expect(page.getByRole("list", { name: "spend by campaign", exact: true })).toContainText("Earlier campaign");
  await page.getByRole("group", { name: "Campaign comparison metric" }).getByRole("button", { name: "Clicks", exact: true }).click();
  const comparison = page.getByRole("list", { name: "clicks by campaign", exact: true });
  await expect(comparison).toContainText("50"); await expect(comparison).toContainText("25"); expect(f.state.writes).toEqual([]);
});

test("missing Meta insights stay unavailable rather than becoming zero totals", async ({ page, baseURL }) => {
  await setup(page, baseURL!, { missing: true }); await page.goto("/meta-ads");
  const summary = page.getByLabel("Meta campaign summary", { exact: true });
  await expect(summary.locator('dd[aria-label$=" value"]')).toHaveText(["—", "—", "—", "—", "—", "1 / 2"]);
  await expect(page.getByRole("list", { name: "spend by campaign", exact: true }).getByRole("listitem")).toHaveCount(1);
});

test("a delayed previous date cannot overwrite current campaign analytics", async ({ page, baseURL }) => {
  const f = await setup(page, baseURL!, { hold: true }); await page.goto("/meta-ads"); await expect.poll(() => f.state.oldArrived).toBe(true);
  await page.getByRole("combobox", { name: "Campaign date range", exact: true }).selectOption("today");
  const comparison = page.getByRole("list", { name: "spend by campaign", exact: true }); await expect(comparison).toContainText("Current campaign");
  f.release(); await expect.poll(() => f.state.oldFinished).toBe(true); await expect(comparison).not.toContainText("Earlier campaign");
  await expect(page.getByLabel("Total ad spend value", { exact: true })).toHaveText(/104\.50/); expect(f.state.writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`Ad analytics remains readable and contained in ${theme} mobile`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme); await page.emulateMedia({ colorScheme: theme });
  const f = await setup(page, baseURL!); await page.goto("/meta-ads"); const summary = page.getByLabel("Meta campaign summary", { exact: true });
  await expect(summary.getByLabel("Active campaigns value", { exact: true })).toHaveText("1 / 2");
  expect(await summary.evaluate(element => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
  const region = page.getByRole("region", { name: "Ad analytics", exact: true }); expect(await region.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (process.env.META_OVERVIEW_SCREENSHOTS) { await mkdir(process.env.META_OVERVIEW_SCREENSHOTS, { recursive: true }); await region.screenshot({ path: `${process.env.META_OVERVIEW_SCREENSHOTS}/ad-overview-${theme}-390.png`, animations: "disabled" }); }
  expect(f.state.writes).toEqual([]);
});
