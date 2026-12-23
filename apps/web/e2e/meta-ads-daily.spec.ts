import { expect, test, type Page } from "@playwright/test";

const days = [
  { dateStart: "2026-12-01", dateStop: "2026-12-01", spend: 12.5, clicks: 3, impressions: 100 },
  { dateStart: "2026-12-02", dateStop: "2026-12-02", spend: null, clicks: 0, impressions: null },
  { dateStart: "2026-12-04", dateStop: "2026-12-04", spend: 0, clicks: null, impressions: 200 },
];
async function fixture(page: Page, baseURL: string, settings: { held?: boolean; denied?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  let actor = "daily-owner", version = 1, release = () => {};
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: actor, tenantId: actor + "-workspace", role: "BUSINESS_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  const held = new Promise<void>(resolve => { release = resolve; });
  const state = { failed: false, empty: false, mismatch: false, truncated: false, arrived: false, completed: false, verifiedActor: "", reads: [] as string[], writes: [] as string[] };
  await page.addInitScript(token => localStorage.setItem("nx_access", token), token());
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") { state.writes.push(path); return route.fulfill({ status: 405, headers }); }
    const captured = actor, ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") { state.verifiedActor = captured; return ok({ user: { id: captured, tenantId: captured + "-workspace", role: "BUSINESS_ADMIN", name: captured, email: "daily@example.test" }, features: { aiStudio: false }, access: { permissions: settings.denied ? [] : ["meta_ads:view"] } }); }
    if (path === "/api/v1/meta-ads/connection") return ok({ adAccountId: captured === "daily-owner" ? "123" : "456", adAccountName: "Synthetic ad account", currency: "INR", timeZoneName: "Asia/Kolkata", updatedAt: "2026-12-05T10:00:00Z" });
    if (path === "/api/v1/meta-ads/campaigns") return ok({ datePreset: url.searchParams.get("datePreset"), campaigns: [] });
    if (path === "/api/v1/meta-ads/analytics/daily") {
      const datePreset = url.searchParams.get("datePreset"); state.reads.push(`${captured}:${datePreset}`);
      if (settings.held && datePreset === "last_7d" && captured === "daily-owner") { state.arrived = true; await held; }
      if (state.failed) return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Daily provider read unavailable." } } });
      await ok({ accountId: state.mismatch ? "foreign" : captured === "daily-owner" ? "123" : "456", datePreset, rows: state.empty ? [] : datePreset === "today" ? [{ ...days[0], dateStart: "2026-12-05", dateStop: "2026-12-05", spend: 88 }] : days, truncated: state.truncated });
      if (datePreset === "last_7d" && captured === "daily-owner") state.completed = true; return;
    }
    if (path === "/api/v1/ads-oauth/readiness") return ok({ metaAds: false, googleAds: false });
    if (path === "/api/v1/meta-ads/ctwa-report") return ok({ ads: [] });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside daily-insights fixture." } } });
  });
  return { state, release, switchActor: async () => { actor = "replacement-owner"; version++; await page.evaluate(token => { localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
const region = (page: Page) => page.getByRole("region", { name: "Daily ad performance", exact: true });

test("daily account trend is an explicit read, preserves missing values and breaks lines across unavailable days", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/meta-ads"); const panel = region(page);
  await expect(panel).toBeVisible(); expect(f.state.reads).toEqual([]);
  await panel.getByRole("button", { name: "Load daily trend", exact: true }).click();
  const table = panel.getByRole("table"); await expect(table.getByRole("row", { name: /2026-12-02/ })).toContainText("—");
  await expect(table.getByRole("row", { name: /2026-12-02/ }).getByRole("cell")).toHaveText(["—", "0", "—"]);
  await expect(table.getByRole("row", { name: /2026-12-04/ }).getByRole("cell").first()).toHaveText(/0\.00/);
  await expect(panel.getByRole("img", { name: "Daily spend trend", exact: true })).toBeVisible(); await expect(panel.locator("svg circle")).toHaveCount(2); await expect(panel.locator("svg polyline")).toHaveCount(0);
  await panel.getByRole("group", { name: "Daily trend metric" }).getByRole("button", { name: "Clicks", exact: true }).click();
  await expect(panel.getByRole("img", { name: "Daily clicks trend", exact: true })).toBeVisible(); await expect(panel.locator("svg polyline")).toHaveCount(1);
  expect(f.state.reads).toEqual(["daily-owner:last_7d"]); expect(f.state.writes).toEqual([]);
});

test("daily failure, verified empty report and bounded incomplete report have distinct feedback", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); f.state.failed = true; await page.goto("/meta-ads"); const panel = region(page);
  await panel.getByRole("button", { name: "Load daily trend", exact: true }).click(); await expect(panel.getByRole("alert")).toContainText("Daily provider read unavailable");
  await expect(panel.getByText(/Meta returned no daily rows/)).toHaveCount(0); await expect(panel.getByRole("table")).toHaveCount(0);
  f.state.failed = false; f.state.empty = true; await panel.getByRole("button", { name: "Retry daily trend", exact: true }).click(); await expect(panel.getByText(/empty report, not a confirmed zero-spend result/)).toBeVisible();
  f.state.empty = false; f.state.truncated = true; await panel.getByRole("button", { name: "Refresh daily trend", exact: true }).click(); await expect(panel.getByRole("table")).toBeVisible(); await expect(panel.getByRole("status")).toContainText("bounded report is incomplete"); expect(f.state.writes).toEqual([]);
});

test("a held earlier date result cannot replace the selected date trend", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { held: true }); await page.goto("/meta-ads"); await region(page).getByRole("button", { name: "Load daily trend", exact: true }).click(); await expect.poll(() => f.state.arrived).toBe(true);
  await page.getByRole("combobox", { name: "Campaign date range", exact: true }).selectOption("today"); await expect(region(page).getByRole("table")).toHaveCount(0);
  await region(page).getByRole("button", { name: "Load daily trend", exact: true }).click(); await expect(region(page).getByRole("table")).toContainText("2026-12-05");
  f.release(); await expect.poll(() => f.state.completed).toBe(true); await expect(region(page).getByRole("table")).not.toContainText("2026-12-01"); await expect(region(page).getByRole("table")).toContainText(/88\.00/); expect(f.state.writes).toEqual([]);
});

test("an unexpected account result is rejected rather than attributed to the visible ad account", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); f.state.mismatch = true; await page.goto("/meta-ads"); const panel = region(page);
  await panel.getByRole("button", { name: "Load daily trend", exact: true }).click(); await expect(panel.getByRole("alert")).toContainText("ad account or date selection changed"); await expect(panel.getByRole("table")).toHaveCount(0); expect(f.state.writes).toEqual([]);
});

test("held daily data cannot appear or trigger a follow-up read after the browser principal changes", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { held: true }); await page.goto("/meta-ads"); await region(page).getByRole("button", { name: "Load daily trend", exact: true }).click(); await expect.poll(() => f.state.arrived).toBe(true);
  await f.switchActor(); await expect.poll(() => f.state.verifiedActor).toBe("replacement-owner"); await expect(region(page)).toContainText("Account 456");
  f.release(); await expect.poll(() => f.state.completed).toBe(true); await expect(region(page).getByRole("table")).toHaveCount(0); expect(f.state.reads).toEqual(["daily-owner:last_7d"]); expect(f.state.writes).toEqual([]);
});

test("custom read restrictions omit daily controls and protected daily reads", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { denied: true }); await page.goto("/meta-ads"); await expect(page.getByRole("heading", { name: "Meta Ads", exact: true })).toBeVisible(); await expect(region(page)).toHaveCount(0); expect(f.state.reads).toEqual([]); expect(f.state.writes).toEqual([]);
});

for (const theme of ["light", "dark"]) test(`daily chart and keyboard-scrollable values remain contained in ${theme} mobile`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.addInitScript(theme => localStorage.setItem("nx-theme", theme), theme); await page.emulateMedia({ colorScheme: theme });
  const f = await fixture(page, baseURL!); await page.goto("/meta-ads"); const panel = region(page); await panel.getByRole("button", { name: "Load daily trend", exact: true }).click();
  const table = panel.getByRole("region", { name: "Daily ad performance table", exact: true }); await table.focus(); await expect(table).toBeFocused(); await page.keyboard.press("ArrowRight");
  await expect(panel.getByRole("img", { name: "Daily spend trend", exact: true })).toBeVisible(); expect(await panel.evaluate(element => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: test.info().outputPath(`meta-daily-${theme}-390.png`), animations: "disabled" }); expect(f.state.writes).toEqual([]);
});
