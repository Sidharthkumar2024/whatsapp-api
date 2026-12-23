import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { showCustomerTools } from "./helpers";
const screenshots = process.env.NEXAFLOW_ACCEPTANCE_SCREENSHOTS;

async function fixture(page: Page, baseURL: string, options: { enabled?: boolean; granted?: boolean; deniedCatalog?: boolean; readOnly?: boolean } = {}) {
  const origin = new URL(baseURL).origin, writes: Array<{ path: string; body: any }> = [];
  const enabled = options.enabled ?? true, granted = options.granted ?? true;
  const youtube: any = { id: "youtube", platform: "YOUTUBE", handle: "Our channel", available: enabled && granted, canAuthorize: enabled, reason: !enabled ? "INSTALLATION_DISABLED" : !granted ? "COMMENT_AUTHORIZATION_REQUIRED" : null, settings: null, rules: [] };
  const linkedin = { id: "linkedin", platform: "LINKEDIN", handle: "Our member", available: false, canAuthorize: false, reason: "LINKEDIN_FEED_ACCESS_UNAVAILABLE", settings: null, rules: [] };
  let rejectSave = false;
  const receipts = [{ id: "unknown", accountId: "youtube", videoId: "video000001", commentText: "price please", replyText: "Our reply", status: "UNKNOWN", reason: "RECEIPT_UNCONFIRMED" }];
  await page.addInitScript(() => localStorage.setItem("nx_access", "comment-replies-fixture"));
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "business", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
    const base = "/api/v1/social/comment-automation";
    if (url.pathname === base) return options.deniedCatalog ? route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Product not found." } } }) : success({ featureEnabled: enabled, canManage: !options.readOnly, accounts: [youtube, linkedin], receipts });
    if (url.pathname.startsWith(base) && request.method() !== "GET") {
      const body = request.method() === "DELETE" ? null : request.postDataJSON(); writes.push({ path: url.pathname, body });
      if (url.pathname.endsWith("/rules")) {
        youtube.rules.push({ ...body, id: "saved-rule", keywords: body.keywords, revision: 1 });
        youtube.settings ??= { enabled: false, policyRevision: 0, allOwnVideos: false, videoIds: [], dailyCap: 10, lastPollAt: null, lastSuccessAt: null, backlog: false, errorCode: null };
        return success({ id: "saved-rule" });
      }
      if (url.pathname.endsWith("/settings")) {
        if (rejectSave) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Saved settings unavailable; retry." } } });
        if (body.enabled && (!body.consent || !youtube.rules.some((rule: any) => rule.enabled))) return route.fulfill({ status: 400, headers, json: { success: false, error: { message: "Consent and an enabled rule are required." } } });
        youtube.settings = { ...youtube.settings, ...body, policyRevision: body.expectedRevision + 1 }; return success({ id: "settings" });
      }
      if (url.pathname.endsWith("/test")) return success({ matches: body.text.toLowerCase().includes("price"), replyText: body.rule.replyText, sent: false });
      if (url.pathname.endsWith("/handoff")) { receipts[0].status = "HANDOFF"; return success({ handled: true }); }
      if (url.pathname.endsWith("/data")) { youtube.settings = null; youtube.rules = []; receipts.splice(0); return success({ deleted: true, nativeCommentsDeleted: false }); }
      return success(null);
    }
    return success(null);
  });
  return { writes, youtube, failSave: (value: boolean) => { rejectSave = value; } };
}
async function rule(page: Page) {
  await page.getByLabel("Rule name", { exact: true }).fill("Pricing"); await page.getByLabel("Keywords (one per line)").fill("price\ncost");
  await page.getByLabel("Public reply text", { exact: true }).fill("Our exact public reply."); await page.getByLabel("Enable this keyword rule").check();
}
test("read-only server capability keeps history and refresh but blocks every comment effect", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { readOnly: true }); await page.goto("/social/comment-replies");
  await expect(page.getByRole("status").filter({ hasText: "Your role can review comment replies." })).toBeVisible();
  for (const name of ["Authorize YouTube comment access", "Save reply settings", "Create keyword rule", "Preview matching without sending", "Mark handled without resending", "Delete stored comment data"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  }
  await expect(page.getByLabel("Enable automatic public replies")).toBeDisabled();
  const refreshed = page.waitForResponse(response => response.url().endsWith("/api/v1/social/comment-automation") && response.request().method() === "GET");
  await page.getByRole("button", { name: "Refresh", exact: true }).click(); await refreshed;
  await expect(page.getByText("price please", { exact: true })).toBeVisible(); expect(f.writes).toEqual([]);
});
test("missing Social Publishing catalog access shows a useful unavailable state without fake accounts", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { deniedCatalog: true }); await showCustomerTools(page, baseURL!); await page.goto("/social/comment-replies");
  const message = "Social reply automation is unavailable for this workspace. Ask your administrator to enable Social Publishing.";
  await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
  await expect(page.getByText("Product not found.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "Social publishing", exact: true })).toHaveAttribute("href", "/social");
  await expect(page.getByRole("combobox", { name: "Social account", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Enable automatic public replies")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible(); expect(f.writes).toEqual([]);
  if (screenshots) { await mkdir(screenshots, { recursive: true }); await page.setViewportSize({ width: 1440, height: 1000 }); await page.screenshot({ path: `${screenshots}/social-replies-unavailable.png`, animations: "disabled" }); }
});
test("off-by-default installation cannot authorize or enable public replies", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { enabled: false }); await page.goto("/social/comment-replies");
  await expect(page.getByRole("heading", { name: "Social comment replies", exact: true })).toBeVisible();
  await expect(page.getByText("YouTube comment replies are not enabled on this installation.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Enable automatic public replies")).toBeDisabled(); await expect(page.getByRole("button", { name: "Authorize YouTube comment access" })).toHaveCount(0);
  expect(f.writes).toEqual([]);
  if (screenshots) { await mkdir(screenshots, { recursive: true }); await page.setViewportSize({ width: 1440, height: 1000 }); await page.screenshot({ path: `${screenshots}/youtube-default-off.png`, fullPage: true, animations: "disabled" }); }
});
test("creating a rule preserves independent settings draft and requires explicit consent before enabling", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/social/comment-replies");
  await page.getByLabel("All videos owned by this channel").check(); await page.getByLabel("Maximum reply attempts per 24 hours").fill("7");
  await rule(page); await page.getByLabel("Test comment text").fill("PRICE please"); await page.getByRole("button", { name: "Preview matching without sending" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preview only" })).toBeVisible(); expect(f.youtube.settings).toBeNull();
  await page.getByRole("button", { name: "Create keyword rule", exact: true }).click(); await expect(page.getByRole("button", { name: "Edit Pricing" })).toBeVisible();
  await expect(page.getByLabel("All videos owned by this channel")).toBeChecked(); await expect(page.getByLabel("Maximum reply attempts per 24 hours")).toHaveValue("7");
  await page.getByLabel("Enable automatic public replies").check(); await page.getByRole("button", { name: "Save reply settings" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Consent" })).toBeVisible(); expect(f.youtube.settings.enabled).toBe(false);
  await page.getByLabel("I authorize the saved keyword rules", { exact: false }).check(); await page.getByRole("button", { name: "Save reply settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Public replies enabled" })).toBeVisible();
  expect(f.writes.filter(row => row.path.endsWith("/settings")).at(-1)?.body).toMatchObject({ allOwnVideos: true, dailyCap: 7, enabled: true, consent: true, expectedRevision: 0 });
  await page.reload(); await expect(page.getByLabel("Enable automatic public replies")).toBeChecked(); await expect(page.getByLabel("I authorize the saved keyword rules", { exact: false })).not.toBeChecked();
});
test("failed saves retain the draft for an explicit retry", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/social/comment-replies"); await page.getByLabel("Owned video IDs (one per line)").fill("video000001");
  await page.getByLabel("Maximum reply attempts per 24 hours").fill("6"); f.failSave(true);
  await page.getByRole("button", { name: "Save reply settings" }).click(); await expect(page.getByRole("alert").filter({ hasText: "Saved settings unavailable" })).toBeVisible();
  await expect(page.getByLabel("Owned video IDs (one per line)")).toHaveValue("video000001"); await expect(page.getByLabel("Maximum reply attempts per 24 hours")).toHaveValue("6");
  f.failSave(false); await page.getByRole("button", { name: "Save reply settings" }).click(); await expect(page.getByRole("status").filter({ hasText: "paused" })).toBeVisible();
});
test("LinkedIn states its missing feed access and offers no fake comment or DM action", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/social/comment-replies"); await page.getByRole("combobox", { name: "Social account", exact: true }).selectOption("linkedin");
  await expect(page.getByText(/LinkedIn comment monitoring and replies require approved feed/)).toBeVisible();
  await expect(page.getByRole("link", { name: "LinkedIn access requirements" })).toHaveAttribute("href", /learn.microsoft.com/);
  await expect(page.getByLabel("Enable automatic public replies")).toHaveCount(0); await expect(page.getByRole("button", { name: "Create keyword rule", exact: true })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});
test("unknown delivery stays visible and can only be marked handled without resend in dark/mobile mode", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.emulateMedia({ colorScheme: "dark" }); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/social/comment-replies");
  await expect(page.getByText("Delivery unconfirmed. Automatic resend is blocked; check the native thread.", { exact: true })).toBeVisible();
  if (screenshots) { await mkdir(screenshots, { recursive: true }); await page.getByText("Delivery unconfirmed. Automatic resend is blocked; check the native thread.", { exact: true }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${screenshots}/youtube-unknown-mobile-dark.png`, animations: "disabled" }); }
  await expect(page.getByRole("button", { name: /resend/i }).filter({ hasNotText: "without resending" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark handled without resending", exact: true }).click(); await expect(page.getByText("HANDOFF", { exact: true })).toBeVisible();
  expect(f.writes.map(row => row.path)).toEqual(["/api/v1/social/comment-automation/receipts/unknown/handoff"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Delete stored comment data", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Stored comment data deleted" })).toBeVisible(); expect(f.youtube.settings).toBeNull();
});
