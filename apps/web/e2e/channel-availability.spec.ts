import { expect, test, type Page } from "@playwright/test";
import { openInboxFilters } from "./helpers";

const all = { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false as const };
const revision = "2026-11-27T18:00:00.000Z";
async function fixture(page: Page, baseURL: string, options: { admin?: boolean; flags?: Record<string, boolean>; productFlags?: Record<string, boolean>; stale?: boolean; unavailable?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const calls: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const state = { delayReplacementAuth: false, replacementAuthStarted: false, releaseReplacementAuth: () => undefined as void,
    delayOldRead: false, oldReadStarted: false, oldReadFinished: false, releaseOldRead: () => undefined as void, replacementReadStarted: false };
  const authGate = new Promise<void>(resolve => { state.releaseReplacementAuth = resolve; });
  const oldGate = new Promise<void>(resolve => { state.releaseOldRead = resolve; });
  let current = { channels: { ...all }, updatedAt: revision };
  await page.addInitScript(() => { localStorage.setItem("nx_access", "channel-availability-local-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path);
    const replacement = ["Bearer another-account-local-fixture", "Bearer another-product-account-local-fixture"].includes(request.headers().authorization ?? "");
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") {
      if (replacement) { state.replacementAuthStarted = true; if (state.delayReplacementAuth) await authGate; }
      return success({ user: { id: replacement ? "other-owner" : "owner", tenantId: options.admin ? null : replacement ? "other-store" : "store", role: options.admin ? "SUPER_ADMIN" : "BUSINESS_ADMIN", platformRole: options.admin ? "OWNER" : null, name: replacement ? "Replacement owner" : "Preview owner", email: replacement ? "other@example.test" : "owner@example.test" }, features: { ...options.flags }, products: {} });
    }
    if (path === "/api/v1/products/customer-access" && options.productFlags) return success({ products: [], productsByKey: {}, features: options.productFlags, terminology: { public: "Customer", internal: "Tenant" } });
    if (path === "/api/v1/admin/channel-availability") {
      if (replacement) state.replacementReadStarted = true;
      if (options.unavailable) return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Settings temporarily unavailable." } } });
      if (request.method() === "PATCH") {
        const body = request.postDataJSON(); writes.push(body);
        if (options.stale) { current = { channels: { ...all, INSTAGRAM: false }, updatedAt: "2026-11-27T18:01:00.000Z" }; return route.fulfill({ headers, status: 409, json: { success: false, error: { message: "Availability changed. Refresh before saving." } } }); }
        current = { channels: { ...current.channels, ...body.channels }, updatedAt: "2026-11-27T18:02:00.000Z" };
      }
      const snapshot = { channels: { ...current.channels }, updatedAt: current.updatedAt };
      if (state.delayOldRead && !replacement && request.method() === "GET") { state.oldReadStarted = true; await oldGate; }
      return success(snapshot).finally(() => { if (state.delayOldRead && !replacement && request.method() === "GET") state.oldReadFinished = true; });
    }
    if (path === "/api/v1/conversations") return success([]);
    if (path === "/api/v1/social/accounts") return success([]);
    if (path === "/api/v1/instagram/rules" || path === "/api/v1/instagram/comment-replies") return success([]);
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  return { calls, writes, state };
}

test("disabled channels disappear from Inbox, header number tools and connection cards without reading their settings", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, baseURL!, { flags: { channelWhatsApp: false, channelInstagram: false, channelMessenger: true, channelWebchat: false } });
  await page.goto("/inbox");
  const picker = page.getByRole("combobox", { name: "Inbox channel", exact: true });
  await openInboxFilters(page);
  await expect(picker).toBeVisible();
  await expect(picker.locator("option")).toHaveText(["All channels", "Messenger"]);
  await expect(page.getByRole("button", { name: "WhatsApp numbers", exact: true })).toHaveCount(0);
  await page.goto("/channels");
  await expect(page.getByRole("heading", { name: "Facebook Messenger", exact: true })).toBeVisible();
  for (const name of ["WhatsApp", "Instagram DMs", "Website live chat"]) await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
  expect(calls).not.toContain("/api/v1/instagram/account");
  expect(calls).not.toContain("/api/v1/whatsapp/config");
  expect(calls).not.toContain("/api/v1/whatsapp/numbers");
});

test("a disabled direct channel link shows unavailable without fetching another channel", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, baseURL!, { flags: { channelInstagram: false } });
  await page.goto("/inbox?channel=INSTAGRAM");
  await expect(page.getByRole("heading", { name: "Channel unavailable", exact: true })).toBeVisible();
  expect(calls).not.toContain("/api/v1/conversations");
  await page.getByRole("button", { name: "Open enabled channels", exact: true }).click();
  await openInboxFilters(page);
  await expect(page.getByRole("combobox", { name: "Inbox channel", exact: true })).toBeVisible();
});

test("Inbox empty copy follows the selected channel", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.goto("/inbox");
  const picker = page.getByRole("combobox", { name: "Inbox channel", exact: true });
  await expect(page.getByText("Incoming messages from your channels will appear here.", { exact: false })).toBeVisible();
  await openInboxFilters(page);
  await picker.selectOption("INSTAGRAM");
  await expect(page.getByText("Incoming Instagram DMs will appear here.", { exact: false })).toBeVisible();
  await openInboxFilters(page);
  await picker.selectOption("WEBCHAT");
  await expect(page.getByText("Incoming website chat messages will appear here.", { exact: false })).toBeVisible();
});

test("Facebook comment controls retain only enabled platforms and omit WhatsApp continuation", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, baseURL!, { flags: { channelWhatsApp: false, channelInstagram: false, channelMessenger: true } });
  await page.goto("/instagram");
  await page.getByRole("button", { name: "Create rule", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Rule trigger", exact: true }).locator("option")).toHaveText(["On comment"]);
  await expect(page.getByRole("combobox", { name: "Comments on", exact: true }).locator("option")).toHaveText(["Comments on Facebook Page"]);
  await expect(page.getByRole("group", { name: "Continue on WhatsApp", exact: true })).toHaveCount(0);
  await expect(page.getByPlaceholder("IG username", { exact: true })).toHaveCount(0);
  expect(calls).not.toContain("/api/v1/instagram/account");
  expect(calls).not.toContain("/api/v1/whatsapp/numbers");
});

test("Super Admin saves only changed channel choices with the observed revision", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { admin: true });
  await page.goto("/platform-settings");
  const section = page.getByRole("region", { name: "Channel availability", exact: true });
  await section.getByRole("checkbox", { name: /Instagram/ }).uncheck();
  await section.getByRole("button", { name: "Save channel availability", exact: true }).click();
  await expect(section.getByRole("status")).toContainText("Channel availability saved");
  expect(writes).toEqual([{ channels: { INSTAGRAM: false }, expectedUpdatedAt: revision }]);
  await expect(section.getByRole("checkbox", { name: /Instagram/ })).not.toBeChecked();
  await expect(section.getByRole("checkbox", { name: /Telegram/ })).toBeVisible();
  await expect(section.getByRole("checkbox", { name: /Telegram/ })).not.toBeChecked();
});

test("stale global choices require a deliberate reload", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { admin: true, stale: true });
  await page.goto("/platform-settings");
  const section = page.getByRole("region", { name: "Channel availability", exact: true });
  await section.getByRole("checkbox", { name: /WhatsApp/ }).uncheck();
  await section.getByRole("button", { name: "Save channel availability", exact: true }).click();
  await expect(section.getByRole("alert")).toContainText("Availability changed");
  await expect(section.getByRole("button", { name: "Save channel availability", exact: true })).toBeDisabled();
  page.once("dialog", dialog => dialog.accept());
  await section.getByRole("button", { name: "Reload current settings", exact: true }).click();
  await expect(section.getByRole("checkbox", { name: /WhatsApp/ })).toBeChecked();
  await expect(section.getByRole("checkbox", { name: /Instagram/ })).not.toBeChecked();
  expect(writes).toHaveLength(1);
});

test("a failed availability read cannot enable editing or save inferred defaults", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { admin: true, unavailable: true });
  await page.goto("/platform-settings");
  const section = page.getByRole("region", { name: "Channel availability", exact: true });
  await expect(section.getByRole("alert")).toContainText("Settings temporarily unavailable");
  await expect(section.getByRole("checkbox")).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Save channel availability", exact: true })).toBeDisabled();
  expect(writes).toHaveLength(0);
});

test("command search uses the same disabled-channel restrictions as navigation", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { flags: { channelWhatsApp: false, channelInstagram: false, channelMessenger: false, channelWebchat: true } });
  await page.goto("/inbox");
  await page.getByRole("button", { name: "Search pages and tools", exact: true }).click();
  const search = page.getByRole("dialog", { name: "Search pages and tools", exact: true });
  const query = search.getByRole("searchbox", { name: "Search pages and tools", exact: true });
  for (const disabled of ["WhatsApp", "Instagram", "Templates", "Campaigns"]) {
    await query.fill(disabled);
    await expect(search.getByRole("link")).toHaveCount(0);
    await expect(search.getByText("No matching page", { exact: true })).toBeVisible();
  }
  await query.fill("Website");
  await expect(search.getByRole("link", { name: "Website live chat", exact: true })).toBeVisible();
});

test("product grants cannot reopen disabled channel menus, search or header tools", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, baseURL!, {
    flags: { channelWhatsApp: false, channelInstagram: false, channelMessenger: false, channelWebchat: true, aiStudio: false },
    productFlags: { channelWhatsApp: true, channelInstagram: true, channelMessenger: true, aiStudio: true },
  });
  const overlay = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/products/customer-access");
  await page.goto("/inbox");
  await overlay;
  await expect(page.getByRole("button", { name: "WhatsApp numbers", exact: true })).toHaveCount(0);
  const navigation = page.getByRole("navigation", { name: "Portal navigation", exact: true }).first();
  for (const href of ["/whatsapp-settings", "/whatsapp-numbers", "/dashboard/templates", "/dashboard/campaigns", "/instagram"]) {
    await expect(navigation.locator(`a[href="${href}"]`)).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Search pages and tools", exact: true }).click();
  const search = page.getByRole("dialog", { name: "Search pages and tools", exact: true });
  const query = search.getByRole("searchbox", { name: "Search pages and tools", exact: true });
  for (const disabled of ["WhatsApp", "Instagram", "Templates", "Campaigns"]) {
    await query.fill(disabled);
    await expect(search.getByRole("link")).toHaveCount(0);
  }
  // Ordinary product grants keep their existing precedence.
  await query.fill("AI Studio");
  await expect(search.getByRole("link", { name: "AI Studio", exact: true })).toBeVisible();
  expect(calls).not.toContain("/api/v1/whatsapp/numbers");
  await page.evaluate(() => {
    localStorage.setItem("nx_access", "another-product-account-local-fixture");
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  });
  await expect(search.getByRole("link", { name: "AI Studio", exact: true })).toHaveCount(0);
});

test("canceling a dirty refresh keeps the edited choices without reading or saving settings", async ({ page, baseURL }) => {
  const { calls, writes } = await fixture(page, baseURL!, { admin: true });
  await page.goto("/platform-settings");
  const section = page.getByRole("region", { name: "Channel availability", exact: true });
  await section.getByRole("checkbox", { name: /Instagram/ }).uncheck();
  const reads = calls.filter(path => path === "/api/v1/admin/channel-availability").length;
  page.once("dialog", dialog => dialog.dismiss());
  await section.getByRole("button", { name: "Refresh availability", exact: true }).click();
  await expect(section.getByRole("checkbox", { name: /Instagram/ })).not.toBeChecked();
  await expect(section.getByRole("button", { name: "Save channel availability", exact: true })).toBeEnabled();
  expect(calls.filter(path => path === "/api/v1/admin/channel-availability")).toHaveLength(reads);
  expect(writes).toHaveLength(0);
});

test("a changed browser account discards availability choices and prevents a write", async ({ page, baseURL }) => {
  const { writes, state } = await fixture(page, baseURL!, { admin: true });
  state.delayReplacementAuth = true;
  await page.goto("/platform-settings");
  const section = page.getByRole("region", { name: "Channel availability", exact: true });
  await section.getByRole("checkbox", { name: /Instagram/ }).uncheck();
  // Hold a real A read after discarding the edited choice, then finish it only
  // after the browser has replaced the principal.
  state.delayOldRead = true; page.once("dialog", dialog => dialog.accept());
  await section.getByRole("button", { name: "Refresh availability", exact: true }).click();
  await expect.poll(() => state.oldReadStarted).toBe(true);
  await page.evaluate(() => {
    localStorage.setItem("nx_access", "another-account-local-fixture");
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  });
  await expect.poll(() => state.replacementAuthStarted).toBe(true);
  await expect(section).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save channel availability", exact: true })).toHaveCount(0);
  state.releaseOldRead(); await expect.poll(() => state.oldReadFinished).toBe(true);
  await expect(section).toHaveCount(0); expect(writes).toHaveLength(0);
  state.releaseReplacementAuth(); await expect.poll(() => state.replacementReadStarted).toBe(true);
  await expect(section.getByRole("checkbox", { name: /Instagram/ })).toBeChecked();
  await expect(section.getByRole("button", { name: "Save channel availability", exact: true })).toBeDisabled();
  await expect(section.getByRole("button", { name: "Refresh availability", exact: true })).toBeEnabled();
  await expect(page.getByText("Preview owner", { exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(0);
});
