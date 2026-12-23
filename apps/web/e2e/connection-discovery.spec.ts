import { expect, test, type Page } from "@playwright/test";
import { showCustomerTools } from "./helpers";

async function fixture(page: Page, baseURL: string, options: { readiness?: boolean | "unknown"; popup?: "blocked" | "success" | "error" | "waiting" | "closed"; invalidUrl?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const state = { writes: [] as string[], reads: 0, ready: options.readiness ?? true, saved: false };
  await page.addInitScript(({ popup }) => {
    localStorage.setItem("nx_access", "connection-discovery-fixture");
    const owned = { closed: false, opener: null, document: { title: "" }, location: { href: "about:blank", replace(value: string) {
      (window as Window & { fixtureMetaDestination?: string }).fixtureMetaDestination = value;
      if (popup === "success" || popup === "error") owned.location.href = `${location.origin}/meta-ads?oauth=${popup}`;
      if (popup === "closed") owned.closed = true;
    } }, close() { owned.closed = true; } };
    window.open = () => popup === "blocked" ? null : owned as unknown as Window;
  }, { popup: options.popup ?? "success" });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (request.method() !== "GET") state.writes.push(path);
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "synthetic-workspace", role: "BUSINESS_ADMIN", name: "Sample operator", email: "operator@example.test" }, products: { social_scheduling: true, commerce: true }, features: { integrations: true } });
    if (path === "/api/v1/social/accounts" || path === "/api/v1/social/posts" || path === "/api/v1/instagram/rules") return ok([]);
    if (path.endsWith("/youtube/oauth/enabled") || path.endsWith("/linkedin/oauth/enabled")) return state.ready === "unknown" ? route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Unavailable in fixture." } } }) : ok({ enabled: state.ready });
    if (path === "/api/v1/social/meta/oauth/readiness") return ok({ enabled: false, reason: "Meta platform OAuth is not configured." });
    if (path === "/api/v1/instagram/account") return ok({ connected: false, username: null, igUserId: null, pageId: null, hasAccessToken: false });
    if (path === "/api/v1/meta-ads/connection") { state.reads++; return ok(state.saved ? { adAccountId: "123456789", adAccountName: "Sample ad account", authMethod: "OAUTH", currency: "INR" } : null); }
    if (path === "/api/v1/ads-oauth/readiness") return ok({ metaAds: true, googleAds: false });
    if (path === "/api/v1/ads-oauth/meta/start") { expect(request.postDataJSON()).toEqual({ adAccountId: "act_123456789" }); state.saved = options.popup === "success"; return ok({ authorizationUrl: options.invalidUrl ? "https://example.test/steal" : "https://www.facebook.com/v24.0/dialog/oauth?client_id=fixture&state=opaque" }); }
    if (path === "/api/v1/meta-ads/lead-forms" || path === "/api/v1/meta-ads/audiences") return ok([]);
    if (path === "/api/v1/meta-ads/ctwa-report") return ok({ ads: [] });
    if (path === "/api/v1/meta-ads/campaigns") return ok({ datePreset: "last_7d", campaigns: [] });
    if (path.endsWith("/capabilities")) return ok({ available: false, reason: "Not configured in fixture." });
    return ok(null);
  });
  return state;
}

for (const readiness of [false, "unknown"] as const) test(`Social shows unavailable ${readiness === false ? "configuration" : "readiness"} instead of hiding YouTube`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { readiness }); await page.goto("/social");
  await expect(page.getByRole("button", { name: "Connect YouTube", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Connect LinkedIn", exact: true })).toBeDisabled();
  await expect(page.getByText(readiness === false ? /YouTube sign-in is not enabled/ : /YouTube sign-in availability could not be checked/)).toBeVisible();
  expect(state.writes).toEqual([]); state.ready = true; await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("button", { name: "Connect YouTube", exact: true })).toBeEnabled(); expect(state.writes).toEqual([]);
});

test("Instagram account entry separates publishing and scheduling from DM credentials", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await showCustomerTools(page, baseURL!); await page.goto("/instagram?view=account");
  await expect(page.getByRole("heading", { name: "Account settings", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Instagram for publishing", exact: true })).toHaveAttribute("href", "/social#social-accounts-heading");
  await expect(page.getByRole("link", { name: "Schedule Instagram posts", exact: true })).toHaveAttribute("href", "/social#social-posts-heading");
  await expect(page.getByLabel("Instagram username")).toBeVisible(); expect(state.writes).toEqual([]);
  if (process.env.CONNECTION_SCREENSHOTS) await page.locator("main").screenshot({ path: `${process.env.CONNECTION_SCREENSHOTS}/instagram-account-entry.png` });
  await page.getByRole("link", { name: "Connect Instagram for publishing", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeInViewport(); expect(state.writes).toEqual([]);
});

async function start(page: Page) {
  await page.goto("/meta-ads"); await page.getByRole("button", { name: "Connect ad account", exact: true }).click();
  await page.getByLabel("Ad account ID", { exact: true }).fill("act_123456789");
  await page.getByRole("button", { name: "Continue with Meta", exact: true }).click();
}

test("Meta Ads popup success keeps the main page and confirms the saved scoped account", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { popup: "success" }); await start(page);
  await expect(page).toHaveURL(/\/meta-ads$/); await expect(page.getByRole("status").filter({ hasText: "Meta returned successfully" })).toBeVisible();
  await expect(page.getByText("Sample ad account", { exact: true })).toBeVisible(); expect(state.reads).toBe(2); expect(state.writes).toEqual(["/api/v1/ads-oauth/meta/start"]);
  expect(await page.evaluate(() => (window as Window & { fixtureMetaDestination?: string }).fixtureMetaDestination)).toMatch(/^https:\/\/www.facebook.com\/v24\.0\/dialog\/oauth\?/);
});

test("a blocked Meta Ads popup keeps the setup and makes no OAuth start request", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { popup: "blocked" }); await start(page);
  await expect(page.getByRole("alert").filter({ hasText: "Allow pop-ups" })).toBeVisible(); await expect(page).toHaveURL(/\/meta-ads$/); expect(state.writes).toEqual([]);
});

test("Meta Ads rejects an unexpected provider destination before navigating the popup", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { invalidUrl: true }); await start(page);
  await expect(page.getByRole("alert").filter({ hasText: "invalid sign-in destination" })).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { fixtureMetaDestination?: string }).fixtureMetaDestination)).toBeUndefined(); expect(state.reads).toBe(1); await expect(page).toHaveURL(/\/meta-ads$/);
});

test("Meta Ads cancellation shows failure without a connected claim", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { popup: "error" }); await start(page);
  await expect(page.getByRole("alert").filter({ hasText: "cancelled or could not be completed" })).toBeVisible(); await expect(page.getByText("Meta returned successfully", { exact: false })).toHaveCount(0); expect(state.reads).toBe(1);
});

test("closing the Meta popup refreshes actual saved status without claiming success", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { popup: "closed" }); await start(page);
  await expect(page.getByRole("status").filter({ hasText: "Saved connection status has been refreshed" })).toBeVisible(); expect(state.reads).toBe(2); await expect(page.getByRole("heading", { name: "Connect Meta Ads", exact: true })).toBeVisible();
});

test("Meta Ads wait can stop without implying the provider authorization was undone", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { popup: "waiting" }); await start(page);
  await expect(page.getByRole("button", { name: "Close Meta Ads connection setup" })).toBeDisabled();
  if (process.env.CONNECTION_SCREENSHOTS) await page.locator("main").screenshot({ path: `${process.env.CONNECTION_SCREENSHOTS}/meta-ads-popup-pending.png` });
  await page.getByRole("button", { name: "Stop waiting for Meta sign-in" }).click();
  await expect(page.getByRole("status").filter({ hasText: "check whether authorization completed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Meta", exact: true })).toBeEnabled(); expect(state.reads).toBe(1); await expect(page).toHaveURL(/\/meta-ads$/);
});
