import { expect, test, type Page } from "@playwright/test";
import { showCustomerTools } from "./helpers";

async function fixture(page: Page, baseURL: string, options: {
  empty?: boolean; unavailable?: boolean; restricted?: boolean; telegram?: boolean;
  flags?: Record<string, boolean>; holdInstagram?: boolean;
} = {}) {
  const origin = new URL(baseURL).origin;
  const calls: string[] = [], writes: string[] = [];
  let releaseInstagram: () => void = () => {};
  const pending = new Promise<void>(resolve => { releaseInstagram = resolve; });
  const state = { unavailable: !!options.unavailable, instagramStarted: false };
  await page.addInitScript(() => localStorage.setItem("nx_access", "channels-layout-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path);
    if (request.method() !== "GET") writes.push(path);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") return ok({
      user: { id: "owner", tenantId: "workspace", role: options.restricted ? "TEAM_LEAD" : "BUSINESS_ADMIN", name: "Workspace operator", email: "operator@example.test" },
      features: { integrations: true, channelTelegram: !!options.telegram, ...options.flags },
      products: { social_scheduling: true, commerce: true },
      ...(options.restricted ? { access: { permissions: ["conversation:read"] } } : {}),
    });
    if (path === "/api/v1/whatsapp/config") return ok(options.empty ? { phoneNumberId: null, displayPhoneNumber: null, hasAccessToken: false } : { phoneNumberId: "public-phone-id", displayPhoneNumber: "+12025550101", hasAccessToken: true, accessToken: "must-never-be-rendered" });
    if (path === "/api/v1/whatsapp/embedded-signup/config") return ok({ appId: "app", configId: "configuration" });
    if (path === "/api/v1/instagram/account") {
      if (options.holdInstagram) { state.instagramStarted = true; await pending; }
      if (state.unavailable) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Temporarily unavailable." } } });
      return ok(options.empty ? { connected: false, username: null, igUserId: null, hasAccessToken: false } : { connected: true, username: "studio", igUserId: options.holdInstagram ? "earlier-private-account-id" : "public-instagram-id", hasAccessToken: true });
    }
    if (path === "/api/v1/social/accounts") return ok(options.empty ? [] : [{ platform: "FACEBOOK", handle: "Studio Page", externalId: "public-page-id", status: "CONNECTED", hasToken: true }]);
    if (path === "/api/v1/telegram/capabilities") return ok({ enabled: true, canManage: true, canReply: true, canDisconnect: true, canCancel: true, text: true, media: false, groups: false, channels: false, scheduling: true });
    if (path === "/api/v1/telegram/connections") return ok({ connections: [{ id: "saved-bot", botId: "public-bot-id", username: "studio_bot", displayName: "Studio bot", status: "ACTIVE" }], canManage: true, canReply: true, canDisconnect: true, canCancel: true });
    return ok(null);
  });
  return { state, calls, writes, releaseInstagram };
}

const connections = (page: Page) => page.getByRole("region", { name: "Saved channel connections", exact: true });

test("saved channel connections use public configuration fields and canonical review actions", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  await showCustomerTools(page, baseURL!);
  await page.goto("/channels");
  const table = connections(page);
  await expect(table.getByRole("columnheader")).toHaveText(["Channel", "Connection details", "Status", "Actions"]);
  await expect(table.getByText("public-phone-id", { exact: true })).toBeVisible();
  await expect(table.getByText("public-instagram-id", { exact: true })).toBeVisible();
  await expect(table.getByText("public-page-id", { exact: true })).toBeVisible();
  await expect(table.getByText("Settings saved", { exact: true })).toHaveCount(3);
  for (const [name, href] of [["Review WhatsApp", "/whatsapp-settings"], ["Review Instagram DMs", "/instagram?view=account"], ["Review Facebook Messenger", "/social#social-accounts-heading"]]) {
    await expect(table.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
  await expect(page.getByRole("heading", { name: "Available gateways", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Disconnect|Enable channel/i })).toHaveCount(0);
  await expect(page.getByText("must-never-be-rendered", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open calling setup", exact: true })).toHaveAttribute("href", "/calling");
  await expect(page.getByRole("link", { name: "Open SMS setup", exact: true })).toHaveAttribute("href", "/sms");
  await expect(page.getByRole("link", { name: "Open publishing connections", exact: true })).toHaveAttribute("href", "/social");
  await expect(page.getByRole("link", { name: "Open YouTube connections", exact: true })).toHaveAttribute("href", "/youtube");
  await expect(page.getByRole("link", { name: "Open Meta Ads connection", exact: true })).toHaveAttribute("href", "/meta-ads");
  expect(f.writes).toEqual([]);
  expect(f.calls.filter(path => path !== "/api/v1/social/meta/oauth/readiness").some(path => /oauth|subscribe|disconnect|register|send/.test(path))).toBe(false);
});

test("an empty connection table preserves setup gateways without inventing installed widgets", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { empty: true });
  await page.goto("/channels");
  await expect(page.getByText("No saved messaging connections to show", { exact: true })).toBeVisible();
  await expect(connections(page).getByRole("rowheader")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Set up WhatsApp", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Website live chat", exact: true })).toContainText("Installation not checked");
  await expect(page.getByRole("region", { name: "Ecommerce & store integrations", exact: true })).toContainText("not additional inbox channels");
  await expect(page.getByText(/Baileys|TikTok/i)).toHaveCount(0);
  expect(f.calls).not.toContain("/api/v1/telegram/capabilities");
  expect(f.writes).toEqual([]);
});

test("a failed channel read preserves other rows and never claims a verified empty table", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { unavailable: true });
  await page.goto("/channels");
  await expect(connections(page).getByText("public-page-id", { exact: true })).toBeVisible();
  await expect(page.getByText(/Some saved connections could not be checked/)).toBeVisible();
  await expect(connections(page).getByText("public-instagram-id", { exact: true })).toHaveCount(0);
  await expect(page.getByText("No saved messaging connections to show", { exact: true })).toHaveCount(0);
  f.state.unavailable = false;
  await page.getByRole("button", { name: "Refresh channels", exact: true }).click();
  await expect(connections(page).getByText("public-instagram-id", { exact: true })).toBeVisible();
  await expect(page.getByText(/Some saved connections could not be checked/)).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("restricted channel operators receive no protected details or unrelated setup shortcuts", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { restricted: true });
  await page.goto("/channels");
  await expect(page.getByText("Admin access needed", { exact: true })).toHaveCount(3);
  await expect(connections(page).getByRole("rowheader")).toHaveCount(0);
  for (const path of ["/api/v1/whatsapp/config", "/api/v1/instagram/account", "/api/v1/social/accounts", "/api/v1/telegram/capabilities"]) expect(f.calls).not.toContain(path);
  for (const name of ["Open SMS setup", "Open email marketing", "Open calling setup", "Open publishing connections", "Open YouTube connections", "Open Meta Ads connection"]) await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("disabled channels are absent from both the table and available gateway cards", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { flags: { channelWhatsApp: false, channelInstagram: false, channelWebchat: false } });
  await page.goto("/channels");
  await expect(connections(page).getByText("public-page-id", { exact: true })).toBeVisible();
  for (const name of ["WhatsApp", "Instagram DMs", "Website live chat", "Telegram"]) await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
  expect(f.calls).not.toContain("/api/v1/whatsapp/config");
  expect(f.calls).not.toContain("/api/v1/instagram/account");
  expect(f.calls).not.toContain("/api/v1/telegram/capabilities");
  expect(f.writes).toEqual([]);
});

test("explicitly available Telegram contributes its existing public bot summary", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { telegram: true });
  await page.goto("/channels");
  await expect(connections(page).getByText("public-bot-id", { exact: true })).toBeVisible();
  await expect(connections(page).getByRole("link", { name: "Review Telegram", exact: true })).toHaveAttribute("href", "/telegram");
  await expect(page.getByRole("region", { name: "Telegram", exact: true })).toContainText("Media, groups and channels are unavailable");
  expect(f.calls).toContain("/api/v1/telegram/connections");
  expect(f.writes).toEqual([]);
});

test("late public identifiers cannot appear in a replacement browser account", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { holdInstagram: true });
  await page.goto("/channels");
  await expect.poll(() => f.state.instagramStarted).toBe(true);
  await page.evaluate(() => localStorage.setItem("nx_access", "replacement-workspace"));
  f.releaseInstagram();
  await expect(page.getByRole("heading", { name: "Your browser account changed", exact: true })).toBeVisible();
  await expect(page.getByText("earlier-private-account-id", { exact: true })).toHaveCount(0);
  await expect(connections(page)).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`channel table scroll and gateway grids fit mobile/desktop in ${theme}`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/channels");
  const table = connections(page);
  await expect(table.getByText("public-page-id", { exact: true })).toBeVisible();
  expect(await table.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => table.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const grid = page.getByRole("region", { name: "Available gateways", exact: true }).locator("div.grid").first();
  for (const [width, columns] of [[1440, 3], [1920, 4]]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect.poll(() => grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(columns);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(f.writes).toEqual([]);
});
