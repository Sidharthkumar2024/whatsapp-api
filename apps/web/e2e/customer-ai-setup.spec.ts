import { expect, test, type Page, type Route } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";
import { showCustomerTools } from "./helpers";

async function fixture(page: Page, baseURL: string, options: { role?: string; permissions?: string[]; capability?: boolean; handle?: (route: Route, path: string) => Promise<boolean | void> } = {}) {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [], reads: string[] = [];
  let available = options.capability ?? false;
  await page.addInitScript(() => { localStorage.setItem("nx_access", "own-ai-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (req.method() === "GET") reads.push(path); else writes.push(path);
    if (await options.handle?.(route, path)) return;
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner-a", tenantId: "tenant-a", role: options.role ?? "BUSINESS_ADMIN", name: "Fixture owner", email: "owner@example.test" }, features: { aiStudio: true, adsIntegration: true }, access: options.permissions ? { permissions: options.permissions } : null });
    if (path.endsWith("/capabilities")) return ok({ available, reason: available ? "Uses your connected AI provider. Provider billing applies." : "Connect your own text AI provider and enable Copywriting in AI providers." });
    if (path === "/api/v1/ai/copy") return ok({ variants: [{ id: "draft-a", text: "Reviewed own-provider draft" }] });
    if (path === "/api/v1/google-ads/connection" || path === "/api/v1/meta-ads/connection") return ok(null);
    if (path === "/api/v1/ads-oauth/readiness") return ok({ metaAds: false, googleAds: false });
    if (path === "/api/v1/ad-plans") return ok([]);
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this controlled fixture" } } });
  });
  return { reads, writes, connect: () => { available = true; } };
}

test("Studio retains a useful draft workspace but requires own AI connection before generation", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ai-studio");
  await expect(page.getByRole("heading", { name: "Your copywriting workspace", exact: true })).toBeVisible();
  await page.getByLabel("What's the message?", { exact: true }).fill("Promote an honest product offer");
  await expect(page.getByRole("button", { name: "Generate 3 variants", exact: true })).toBeDisabled();
  const setup = page.getByRole("note", { name: "AI provider connection", exact: true });
  await expect(setup.getByRole("link", { name: "Open AI providers", exact: true })).toHaveAttribute("href", "/ai-providers");
  expect(state.writes).toEqual([]);
  state.connect(); await setup.getByRole("button", { name: "Recheck AI connection", exact: true }).click();
  await expect(page.getByRole("button", { name: "Generate 3 variants", exact: true })).toBeEnabled();
  await expect(page.getByLabel("What's the message?", { exact: true })).toHaveValue("Promote an honest product offer");
  await page.getByRole("button", { name: "Generate 3 variants", exact: true }).click();
  await expect(page.getByText("Reviewed own-provider draft", { exact: true })).toBeVisible();
  expect(state.writes).toEqual(["/api/v1/ai/copy"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("failed connection checks and failed generation keep the brief and show actionable recovery", async ({ page, baseURL }) => {
  let checks = 0;
  const state = await fixture(page, baseURL!, { capability: true, handle: async (route, path) => {
    if (path === "/api/v1/ai/copy/capabilities" && checks++ === 0) { await route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: false, error: { message: "AI connection check is temporarily unavailable" } } }); return true; }
    if (path === "/api/v1/ai/copy") { await route.fulfill({ status: 502, headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: false, error: { message: "Your AI provider could not complete this request. Check its billing and limits. Your draft is unchanged." } } }); return true; }
  } });
  await page.goto("/ai-studio");
  await page.getByLabel("What's the message?", { exact: true }).fill("Keep this brief through errors");
  await expect(page.getByRole("button", { name: "Generate 3 variants", exact: true })).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "AI connection check is temporarily unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Recheck AI connection", exact: true }).click();
  await page.getByRole("button", { name: "Generate 3 variants", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check its billing and limits" })).toBeVisible();
  await expect(page.getByLabel("What's the message?", { exact: true })).toHaveValue("Keep this brief through errors");
  expect(state.writes).toEqual(["/api/v1/ai/copy"]);
});

test("team members receive setup guidance without unauthorized provider management links", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { role: "TEAM_LEAD" });
  await page.goto("/ai-studio");
  const setup = page.getByRole("note", { name: "AI provider connection", exact: true });
  await expect(setup.getByText("Ask your workspace administrator to manage AI provider connections.", { exact: true })).toBeVisible();
  await expect(setup.getByRole("link", { name: "Open AI providers", exact: true })).toHaveCount(0);
});

test("a late previous-workspace capability cannot enable actions before replacement verification", async ({ page, baseURL }) => {
  let release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; }); let arrived = false;
  const state = await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/ai/copy/capabilities") return false;
    arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { available: true, reason: "Old workspace configuration" } } }).catch(() => undefined); return true;
  } });
  const replacement = await holdReplacementAccount(page, baseURL!);
  await page.goto("/ai-studio"); await expect.poll(() => arrived).toBe(true);
  await page.evaluate(token => { localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, replacement.token);
  await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
  release();
  await expect(page.getByRole("button", { name: "Generate 3 variants", exact: true })).toHaveCount(0);
  await expect(page.getByText("Old workspace configuration", { exact: true })).toHaveCount(0);
  expect(replacement.state.resourceRequests).toEqual([]); expect(state.writes).toEqual([]);
});

test("manual Google reporting and ad planning remain available without an AI connection", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await showCustomerTools(page, baseURL!);
  await page.goto("/google-ads");
  await expect(page.getByText("Connection, reporting and manual ad planning do not require an AI provider.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Plan an ad", exact: true }).click();
  await page.getByLabel("Plan name", { exact: true }).fill("Manual plan without AI");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await page.getByLabel("Headline", { exact: true }).fill("Written manually");
  await expect(page.getByRole("button", { name: "Generate suggestion", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Headline", { exact: true })).toHaveValue("Written manually");
  expect(state.writes).toEqual([]);
});

test("Meta analysis discards late and completed results when date or connected ad account changes", async ({ page, baseURL }) => {
  let connection: { adAccountId: string; adAccountName: string; currency: string } | null = { adAccountId: "111", adAccountName: "First fixture ad account", currency: "INR" };
  let release = () => undefined as void; let calls = 0; const gate = new Promise<void>(resolve => { release = resolve; });
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin };
  await fixture(page, baseURL!, { capability: true, handle: async (route, path) => {
    const method = route.request().method();
    const ok = async (data: unknown) => { await route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined); return true; };
    if (path === "/api/v1/meta-ads/connection") {
      if (method === "DELETE") connection = null;
      return ok(connection);
    }
    if (path === "/api/v1/ads-oauth/meta/accounts") {
      if (method === "POST") { expect(route.request().postDataJSON()).toEqual({ adAccountId: "222" }); connection = { adAccountId: "222", adAccountName: "Replacement fixture ad account", currency: "INR" }; return ok({ adAccountId: "222" }); }
      return ok([{ id: "222", name: "Replacement", currency: "INR" }, { id: "333", name: "Other", currency: "USD" }]);
    }
    if (path === "/api/v1/meta-ads/optimizer" && method === "POST") {
      const call = ++calls; if (call === 1) await gate;
      return ok({ datePreset: "today", analyzedCampaignCount: 1, summary: call === 1 ? "Old late analysis" : "Completed first-account analysis", findings: [], generatedAt: "2026-12-04T12:00:00Z" });
    }
    if (path === "/api/v1/meta-ads/campaigns") return ok({ campaigns: [] });
    if (["/api/v1/meta-ads/lead-forms", "/api/v1/meta-ads/audiences", "/api/v1/meta-ads/pages"].includes(path)) return ok([]);
    if (path === "/api/v1/meta-ads/ctwa-report") return ok({ sinceDays: 30, totalConversations: 0, totalAds: 0, ads: [] });
    return false;
  } });
  await page.goto("/meta-ads");
  const run = page.getByRole("button", { name: "Run optimizer", exact: true });
  await expect(run).toBeEnabled(); await run.click(); await expect.poll(() => calls).toBe(1);
  const header = page.locator("header").filter({ has: page.getByRole("heading", { name: "Meta Ads", exact: true }) });
  await header.getByRole("combobox").selectOption("today");
  release(); await expect(run).toBeEnabled();
  await expect(page.getByText("Old late analysis", { exact: true })).toHaveCount(0);
  await run.click(); await expect(page.getByText("Completed first-account analysis", { exact: true })).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByText("Completed first-account analysis", { exact: true })).toHaveCount(0);
  // Meta returned several ad accounts: the person picks one, nothing is typed.
  await page.goto("/meta-ads?oauth=choose");
  const choice = page.getByRole("form", { name: "Choose ad account" });
  await choice.getByRole("combobox").selectOption("222");
  await choice.getByRole("button", { name: "Save ad account", exact: true }).click();
  await expect(page.getByText("Replacement fixture ad account", { exact: true })).toBeVisible();
  await expect(run).toBeEnabled();
  await expect(page.getByText("Completed first-account analysis", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Old late analysis", { exact: true })).toHaveCount(0);
});
