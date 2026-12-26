import { expect, test, type Page } from "@playwright/test";

const endpoint = "/api/v1/social/meta/oauth";
const attemptId = "a".repeat(43);
const accountPicker = (page: Page) => page.getByRole("form", { name: "Choose Meta publishing account" });
const connectRegion = (page: Page) => page.getByRole("region", { name: "Connect Meta for publishing", exact: true });

async function fixture(page: Page, baseURL: string, options: {
  configured?: boolean; authorizationUrl?: string; status?: string; platform?: string;
  restricted?: boolean; productDisabled?: boolean; flags?: Record<string, boolean>;
  holdAttempt?: boolean; noAssets?: boolean; attemptExpired?: boolean;
} = {}) {
  const origin = new URL(baseURL).origin;
  const calls: string[] = [], writes: Array<{ path: string; body: unknown }> = [];
  const state = { attemptStarted: false, saved: false };
  let releaseAttempt: () => void = () => {};
  const pending = new Promise<void>(resolve => { releaseAttempt = resolve; });
  await page.addInitScript(() => localStorage.setItem("nx_access", "meta-connect-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) {
      if (url.origin === "https://www.facebook.com") return route.fulfill({ contentType: "text/html", body: "<h1>Meta consent fixture</h1>" });
      return url.origin === origin ? route.continue() : route.abort();
    }
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path);
    const respond = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (request.method() !== "GET") writes.push({ path, body: request.postDataJSON() });
    if (path === "/api/v1/auth/me") return respond({
      user: { id: "owner", tenantId: "workspace", role: options.restricted ? "TEAM_LEAD" : "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" },
      features: options.flags, products: { social_scheduling: !options.productDisabled },
      ...(options.restricted ? { access: { permissions: ["conversation:read"] } } : {}),
    });
    if (path === `${endpoint}/readiness`) return respond({ configured: options.configured !== false, missing: [], callbackUrl: "https://api.example.test/api/v1/social/meta/oauth/callback" });
    if (path === `${endpoint}/start`) return respond({ attemptId, expiresInSeconds: 600, authorizationUrl: options.authorizationUrl ?? "https://www.facebook.com/v25.0/dialog/oauth?client_id=app&state=opaque" });
    if (path === `${endpoint}/attempts/${attemptId}`) {
      state.attemptStarted = true;
      if (options.holdAttempt) await pending;
      if (options.attemptExpired) return route.fulfill({ status: 410, headers, json: { success: false, error: { message: "Expired" } } });
      return respond({ status: options.status ?? "SELECT_ASSET", platform: options.platform ?? "INSTAGRAM", assets: options.noAssets ? [] : [
        { id: "asset-1", name: "@studio", pageId: "page-1", pageName: "Studio Page" },
        { id: "asset-2", name: "@shop", pageId: "page-2", pageName: "Shop Page" },
      ], error: options.status === "ERROR" ? "Meta sign-in was cancelled. Start again." : undefined });
    }
    if (path === `${endpoint}/attempts/${attemptId}/select`) {
      state.saved = true;
      return respond({ accountId: "saved-account", platform: options.platform ?? "INSTAGRAM", externalId: "asset-2" });
    }
    if (path === "/api/v1/social/accounts") return respond(state.saved ? [{ id: "saved-account", platform: "INSTAGRAM", externalId: "asset-2", handle: "@shop", status: "CONNECTED", hasToken: true }] : []);
    if (path === "/api/v1/social/posts") return respond([]);
    if (path === "/api/v1/whatsapp/embedded-signup/config") return respond({ appId: "wa-app", configId: "signup-config" });
    if (path === "/api/v1/whatsapp/config") return respond({ hasAccessToken: false });
    if (path === "/api/v1/instagram/account") return respond({ connected: false, hasAccessToken: false });
    return respond(null);
  });
  return { calls, writes, state, releaseAttempt };
}

test("missing Meta setup keeps Connect now disabled and never asks for a token", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { configured: false });
  await page.goto("/social");
  await expect(connectRegion(page)).toContainText("Meta sign-in needs platform setup");
  await expect(page.getByRole("button", { name: "Connect Instagram now" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Connect Facebook now" })).toBeDisabled();
  await expect(page.getByText(/manual connection/i)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Accounts", exact: true }).getByRole("textbox")).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const route of ["social", "channels"] as const) test(`Connect now from ${route} opens verified Meta consent with return location and browser credentials`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  let credentialMode: string | undefined;
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = (input, init) => {
      if (String(input).endsWith("/social/meta/oauth/start")) sessionStorage.setItem("meta-start-credentials", init?.credentials ?? "default");
      return original(input, init);
    };
  });
  await page.goto(`/${route}`);
  await expect(page.getByRole("button", { name: "Connect Facebook now" })).toBeEnabled();
  // Read the start request before navigation changes the origin.
  await page.route(`**${endpoint}/start`, async request => {
    credentialMode = await page.evaluate(() => sessionStorage.getItem("meta-start-credentials") ?? undefined);
    await request.fallback();
  });
  await page.getByRole("button", { name: "Connect Facebook now" }).click();
  await expect(page).toHaveURL(/^https:\/\/www\.facebook\.com\/v25\.0\/dialog\/oauth\?/);
  expect(credentialMode).toBe("include");
  expect(f.writes).toEqual([{ path: `${endpoint}/start`, body: { platform: "FACEBOOK", returnTo: route } }]);
});

test("a returned grant requires explicit account selection before saving and refreshing", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/social?metaConnect=${attemptId}&keep=1`);
  await expect(accountPicker(page)).toBeVisible();
  await expect(page).toHaveURL(/\/social\?keep=1$/);
  await expect(accountPicker(page).getByRole("combobox")).toHaveValue("");
  await expect(accountPicker(page).getByRole("option")).toHaveText(["Choose an account…", "@studio · Page: Studio Page", "@shop · Page: Shop Page"]);
  await expect(accountPicker(page).getByRole("button", { name: "Save selected account" })).toBeDisabled();
  expect(f.writes).toEqual([]);
  await accountPicker(page).getByRole("combobox").selectOption("asset-2");
  await accountPicker(page).getByRole("button", { name: "Save selected account" }).click();
  await expect(accountPicker(page)).toHaveCount(0);
  await expect(connectRegion(page)).toContainText("Instagram publishing connection saved");
  const popup = page.getByRole("dialog", { name: "Instagram publishing connected successfully" });
  await expect(popup).toBeVisible();
  await expect(page.locator("[data-save-toast] [data-tone]")).toHaveCount(0);
  await popup.getByRole("button", { name: "Done" }).click();
  await expect(popup).toHaveCount(0);
  await expect(page.getByRole("article").filter({ hasText: "@shop" })).toBeVisible();
  expect(f.writes).toEqual([{ path: `${endpoint}/attempts/${attemptId}/select`, body: { assetId: "asset-2" } }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("cancelled consent and invalid state show fixed errors without selecting an account", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { status: "ERROR" });
  await page.goto(`/channels?metaConnect=${attemptId}`);
  await expect(connectRegion(page).getByRole("alert")).toContainText("Meta sign-in was cancelled");
  await expect(accountPicker(page)).toHaveCount(0);
  await page.goto("/social?metaConnectError=1");
  await expect(connectRegion(page).getByRole("alert")).toContainText("Meta sign-in link is invalid");
  await expect(page).toHaveURL(/\/social$/);
  expect(f.writes).toEqual([]);
});

test("a customer can cancel asset selection and receives no automatic connected status", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  await page.goto(`/channels?metaConnect=${attemptId}`);
  await expect(accountPicker(page)).toBeVisible();
  await page.getByRole("button", { name: "Cancel connection", exact: true }).click();
  await expect(accountPicker(page)).toHaveCount(0);
  await expect(connectRegion(page)).toContainText("Connection cancelled");
  expect(f.writes).toEqual([]);
});

test("empty eligible assets require access changes rather than a fabricated connection", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { noAssets: true });
  await page.goto(`/social?metaConnect=${attemptId}`);
  await expect(accountPicker(page)).toContainText("No eligible accounts were returned");
  await expect(accountPicker(page).getByRole("button", { name: "Save selected account" })).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("an unverified authorization destination is rejected without leaving the workspace", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { authorizationUrl: "https://www.facebook.com.attacker.test/v25.0/dialog/oauth" });
  await page.goto("/social");
  await page.getByRole("button", { name: "Connect Instagram now" }).click();
  await expect(connectRegion(page).getByRole("alert")).toContainText("Could not open a verified Meta sign-in page");
  await expect(page).toHaveURL(/\/social$/);
});

test("late asset details cannot appear in a replacement browser account", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { holdAttempt: true });
  await page.goto(`/social?metaConnect=${attemptId}`);
  await expect.poll(() => f.state.attemptStarted).toBe(true);
  await page.evaluate(() => {
    localStorage.setItem("nx_access", "different-account");
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  });
  f.releaseAttempt();
  await expect(page.getByRole("heading", { name: "Social Publishing", exact: true })).toBeVisible();
  await expect(connectRegion(page)).toBeVisible();
  await expect(accountPicker(page)).toHaveCount(0);
  await expect(page.getByText("@studio", { exact: true })).toHaveCount(0);
  expect(f.calls.filter(path => path === `${endpoint}/attempts/${attemptId}`)).toHaveLength(1);
  expect(f.writes).toEqual([]);
});

test("an expired attempt clears the selection and offers a fresh connection", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { attemptExpired: true });
  await page.goto(`/social?metaConnect=${attemptId}`);
  await expect(connectRegion(page).getByRole("alert")).toContainText("It may have expired or belong to a different session");
  await expect(accountPicker(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Connect Instagram now" })).toBeEnabled();
  expect(f.writes).toEqual([]);
});

for (const restricted of ["permission", "product", "channels"] as const) test(`Meta setup is not requested when ${restricted} guards disallow it`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { restricted: restricted === "permission", productDisabled: restricted === "product", flags: restricted === "channels" ? { channelMessenger: false, channelInstagram: false } : undefined });
  await page.goto("/channels");
  await expect(page.getByRole("heading", { name: "Connected channels", exact: true })).toBeVisible();
  await expect(connectRegion(page)).toHaveCount(0);
  // Messages do not need the publishing product, so that card may still check sign-in.
  if (restricted !== "product") expect(f.calls.some(path => path.startsWith(endpoint))).toBe(false);
  expect(f.writes).toEqual([]);
});

test("starting Meta sign-in preserves an unsaved social draft when leaving is declined", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  await page.goto("/social");
  await page.getByRole("textbox", { name: "Caption", exact: true }).fill("Keep my unsaved draft");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Connect Instagram now" }).click();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Keep my unsaved draft");
  expect(f.writes).toEqual([]);
});

test("messages connect from the channel card, and only that card continues the sign-in", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { platform: "INSTAGRAM" });
  await page.goto("/channels");
  await page.getByRole("button", { name: "Connect Instagram inbox now" }).click();
  await expect(page).toHaveURL(/^https:\/\/www\.facebook\.com\/v25\.0\/dialog\/oauth\?/);
  expect(f.writes).toEqual([{ path: `${endpoint}/start`, body: { platform: "INSTAGRAM", returnTo: "channels", purpose: "inbox" } }]);
  await page.goto(`/channels?metaConnect=${attemptId}&metaInbox=INSTAGRAM`);
  const picker = page.getByRole("form", { name: "Choose account for messages" });
  await expect(picker).toBeVisible();
  await expect(accountPicker(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/channels$/);
  await picker.getByRole("combobox").selectOption("asset-2");
  await picker.getByRole("button", { name: "Save selected account" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Instagram is connected" })).toBeVisible();
});

for (const [name, path, title] of [
  ["LinkedIn", "/social?linkedin=connected", "LinkedIn connected successfully"],
  ["YouTube", "/social?youtube=connected", "YouTube connected successfully"],
] as const) test(`returning from ${name} shows one success popup that a reload does not repeat`, async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.goto(path);
  const popup = page.getByRole("dialog", { name: title });
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await page.reload();
  await expect(connectRegion(page)).toBeVisible();
  await expect(popup).toHaveCount(0);
});

test("a failed or cancelled connection never shows the success popup", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { status: "ERROR" });
  await page.goto(`/social?metaConnect=${attemptId}`);
  await expect(connectRegion(page).getByRole("alert")).toContainText("Meta sign-in was cancelled");
  await expect(page.locator("[data-connected-popup]")).toHaveCount(0);
});
