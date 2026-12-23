import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const channel = `UC${"a".repeat(22)}`;
const account = { id: "owned-youtube", channelId: channel, handle: "Our YouTube channel", status: "CONNECTED", available: true, canAuthorize: true, reason: null };
type Rule = { key: string; name: string; enabled: boolean; matchType: string; keywords: string[]; replyText: string; priority: number };
type Saved = { id: string; accountId: string; videoId: string; liveChatId: string; enabled: boolean; policyRevision: number; rules: Rule[]; dailyCap: number; lastPollAt: null; lastSuccessAt: null; nextPollAt: null; endedAt: null; errorCode: null };
async function fixture(page: Page, baseURL: string, options: { enabled?: boolean; product?: boolean; permission?: boolean; hold?: boolean; oauth?: boolean; overviewError?: { status: number; code: string; message: string } } = {}) {
  const origin = new URL(baseURL).origin;
  const state = { saved: [] as Saved[], failSave: false, started: false, oldRequestCompleted: false };
  const calls: string[] = [], writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  const readActors: string[] = [];
  let release = () => {}; const held = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(() => localStorage.setItem("nx_access", "youtube-ui-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path); const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    const actor = request.headers().authorization === "Bearer replacement-youtube-account" ? "replacement-owner" : "owner";
    if (path === "/api/v1/auth/me") return ok({ user: { id: actor, tenantId: `${actor}-workspace`, role: "BUSINESS_ADMIN", name: actor === "owner" ? "Owner" : "Replacement owner", email: `${actor}@example.test` }, products: { social_scheduling: options.product !== false }, ...(options.permission === false && { access: { permissions: [] } }) });
    if (path === "/api/v1/youtube/live-chat") {
      readActors.push(actor); state.started = true; if (options.hold && actor === "owner") await held;
      if (options.overviewError) return route.fulfill({ headers, status: options.overviewError.status, json: { success: false, error: { code: options.overviewError.code, message: options.overviewError.message } } });
      await ok({ featureEnabled: options.enabled !== false, oauthReady: options.oauth !== false, canManage: true, accounts: actor === "owner" ? [{ ...account, available: options.enabled !== false, canAuthorize: options.enabled !== false && options.oauth !== false, reason: options.enabled === false ? "INSTALLATION_DISABLED" : null }] : [], settings: actor === "owner" ? state.saved : [], receipts: [] });
      if (actor === "owner") state.oldRequestCompleted = true; return;
    }
    if (path === "/api/v1/social/comment-automation") return ok({ featureEnabled: options.enabled !== false, accounts: [], receipts: [] });
    if (path === "/api/v1/social/accounts") return ok([{ id: account.id, platform: "YOUTUBE", handle: account.handle, externalId: channel, status: "CONNECTED", hasToken: true }, { id: "facebook", platform: "FACEBOOK", handle: "Our page", externalId: "123", status: "CONNECTED", hasToken: true }]);
    if (path === "/api/v1/social/posts") return ok([]);
    if (path.endsWith("/youtube/oauth/enabled")) return ok({ enabled: options.oauth !== false });
    if (path.endsWith("/linkedin/oauth/enabled")) return ok({ enabled: false });
    if (request.method() !== "GET") writes.push({ path, body: request.postDataJSON() });
    if (path === "/api/v1/youtube/live-chat/preview") { const body = request.postDataJSON(); const rule = body.rules.find((item: Rule) => item.enabled && item.keywords.some(keyword => String(body.text).toLowerCase().includes(keyword.toLowerCase()))); return ok({ matched: rule?.key ?? null, replyText: rule?.replyText ?? null, sent: false }); }
    if (path === "/api/v1/youtube/live-chat/accounts/owned-youtube/settings") {
      if (state.failSave) return route.fulfill({ headers, status: 409, json: { success: false, error: { message: "Settings changed; draft kept." } } });
      const body = request.postDataJSON(); state.saved = [{ ...body, id: "setup", accountId: account.id, liveChatId: "verified-live-room", policyRevision: Number(body.expectedRevision) + 1, lastPollAt: null, lastSuccessAt: null, nextPollAt: null, endedAt: null, errorCode: null }]; return ok({ id: "setup" });
    }
    return ok(null);
  });
  return { state, calls, writes, readActors, release };
}
async function fillRule(page: Page) {
  await page.getByRole("button", { name: "Add keyword rule", exact: true }).click();
  const rule = page.getByRole("group", { name: "Keyword rule 1", exact: true });
  await rule.getByRole("textbox", { name: "Rule name", exact: true }).fill("Price questions");
  await rule.getByRole("textbox", { name: "Keywords, one per line", exact: true }).fill("price");
  await rule.getByRole("textbox", { name: /^Approved public reply\b/ }).fill("Our approved price reply.");
  await rule.getByLabel("Enable this keyword rule", { exact: true }).check();
}
test("all three workflows are discoverable while disabled capabilities make no provider claim or action", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { enabled: false, oauth: false }); await page.goto("/youtube");
  await expect(page.getByRole("heading", { name: "Video & Shorts publishing", exact: true })).toBeVisible();
  await expect(page.getByText(/no separate Shorts upload endpoint/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect YouTube channel", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Comment chatbot", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Comment automation is off" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open comment chatbot", exact: true })).toHaveAttribute("href", "/social/comment-replies");
  await page.getByRole("button", { name: "Live chat chatbot", exact: true }).click();
  await expect(page.getByRole("note")).toContainText("not enabled");
  await expect(page.getByLabel("Enable automatic live-chat replies", { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Authorize live-chat access", exact: true })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});
test("a missing Social Publishing catalog entry explains setup and preserves access boundaries across all workflows", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { overviewError: { status: 404, code: "NOT_FOUND", message: "Product not found." } }); await page.goto("/youtube");
  const setup = page.getByRole("alert").filter({ hasText: "Social Publishing has not been set up for this installation" });
  for (const name of ["Videos & Shorts", "Comment chatbot", "Live chat chatbot"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(setup).toBeVisible();
    await expect(setup.getByRole("link", { name: "Review workspace access", exact: true })).toHaveAttribute("href", "/dashboard/billing");
    await expect(setup.getByRole("link", { name: "Contact Support", exact: true })).toHaveAttribute("href", "/dashboard/support");
    await expect(page.getByRole("button", { name: "Connect YouTube channel", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Authorize live-chat access", exact: true })).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Live-chat settings", exact: true })).toHaveCount(0);
  }
  await expect(page.getByText("Product not found.", { exact: true })).toHaveCount(0); expect(f.writes).toEqual([]);
});
for (const error of [
  { status: 404, code: "NOT_FOUND", message: "YouTube channel not found." },
  { status: 503, code: "SERVICE_UNAVAILABLE", message: "Product not found." },
]) test(`unrelated YouTube load failure remains visible: ${error.status}/${error.code}`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { overviewError: error }); await page.goto("/youtube?tab=live");
  await expect(page.getByRole("alert").filter({ hasText: error.message })).toBeVisible();
  await expect(page.getByText(/Social Publishing has not been set up for this installation/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Review workspace access", exact: true })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});
test("live rules preview, save and stop are explicit and retain the policy revision", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/youtube?tab=live");
  await page.getByRole("textbox", { name: /^Broadcast video ID\b/ }).fill("video000001"); await fillRule(page);
  await page.getByRole("textbox", { name: "Preview incoming text", exact: true }).fill("price please");
  await page.getByRole("button", { name: "Preview without sending", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preview only — would post" })).toBeVisible();
  expect(f.writes.map(write => write.path)).toEqual(["/api/v1/youtube/live-chat/preview"]);
  await page.getByLabel("Enable automatic live-chat replies", { exact: true }).check();
  await page.getByLabel("I authorize these exact approved replies", { exact: false }).check();
  await page.getByRole("button", { name: "Save live-chat settings", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop live replies", exact: true })).toBeVisible();
  expect(f.writes[1].body).toMatchObject({ videoId: "video000001", enabled: true, consent: true, expectedRevision: 0, rules: [expect.objectContaining({ enabled: true, replyText: "Our approved price reply." })] });
  await page.getByRole("button", { name: "Stop live replies", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Live replies stopped" })).toBeVisible();
  expect(f.writes[2].body).toMatchObject({ enabled: false, consent: false, expectedRevision: 1 });
  expect(f.writes.some(write => /publish|upload|authorize|send/.test(write.path))).toBe(false);
});
test("a failed settings save keeps the approved reply and only an explicit retry persists it", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); f.state.failSave = true; await page.goto("/youtube?tab=live");
  await page.getByRole("textbox", { name: /^Broadcast video ID\b/ }).fill("video000001"); await fillRule(page);
  await page.getByRole("button", { name: "Save live-chat settings", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "draft kept" })).toBeVisible(); await expect(page.getByRole("textbox", { name: /^Approved public reply\b/ })).toHaveValue("Our approved price reply.");
  f.state.failSave = false; await page.getByRole("button", { name: "Save live-chat settings", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Disabled live-chat settings saved" })).toBeVisible();
  expect(f.writes).toHaveLength(2); expect(f.writes.every(write => write.body.enabled === false)).toBe(true);
});
test("changing accounts cannot restore a delayed earlier workspace's channel setup", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { hold: true }); await page.goto("/youtube?tab=live"); await expect.poll(() => f.state.started).toBe(true);
  await page.evaluate(() => { localStorage.setItem("nx_access", "replacement-youtube-account"); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); });
  await expect(page.getByRole("status").filter({ hasText: "Connect a YouTube channel in Videos & Shorts first" })).toBeVisible();
  f.release(); await expect.poll(() => f.state.oldRequestCompleted).toBe(true);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByRole("combobox", { name: "YouTube channel", exact: true })).toHaveValue("");
  await expect(page.getByRole("option", { name: account.handle, exact: true })).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Live-chat settings", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Authorize live-chat access", exact: true })).toHaveCount(0);
  expect(f.readActors).toEqual(["owner", "replacement-owner"]); expect(f.writes).toEqual([]);
});
for (const option of [{ product: false }, { permission: false }]) test(`YouTube denies protected reads for ${JSON.stringify(option)}`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, option); await page.goto("/youtube");
  await expect(page.getByRole("heading", { name: "YouTube setup requires Social Publishing access", exact: true })).toBeVisible();
  expect(f.calls).not.toContain("/api/v1/youtube/live-chat"); expect(f.calls).not.toContain("/api/v1/social/comment-automation"); expect(f.writes).toEqual([]);
});
test("publishing opens the owned YouTube VIDEO composer and refreshing does not reset a dirty draft", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/youtube");
  const cta = page.getByRole("link", { name: "Open video publishing", exact: true }); await expect(cta).toHaveAttribute("href", `/social?platform=YOUTUBE&account=${account.id}#social-composer`); await cta.click();
  const composer = page.getByRole("region", { name: "Compose a post", exact: true });
  await expect(composer.getByRole("button", { name: `YouTube · ${account.handle}`, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByRole("button", { name: "Video", exact: true })).toHaveAttribute("aria-pressed", "true");
  await composer.getByRole("textbox", { name: "Description", exact: true }).fill("Keep this unsaved description");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(composer.getByRole("textbox", { name: "Description", exact: true })).toHaveValue("Keep this unsaved description"); expect(f.writes).toEqual([]);
});
for (const [id, oauth] of [["foreign-account", true], [account.id, false]] as const) test(`publishing rejects unavailable account deep-link ${id}/${oauth}`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { oauth }); await page.goto(`/social?platform=YOUTUBE&account=${id}#social-composer`);
  const composer = page.getByRole("region", { name: "Compose a post", exact: true }); await expect(page.getByText(/No account was selected from this link/)).toBeVisible();
  await expect(composer.getByRole("group", { name: "Publish to", exact: true }).getByRole("button", { pressed: true })).toHaveCount(0); expect(f.writes).toEqual([]);
});
for (const theme of ["light", "dark"]) test(`live-chat rules and controls fit ${theme} mobile and desktop`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/youtube?tab=live");
  await page.getByRole("textbox", { name: /^Broadcast video ID\b/ }).fill("video000001"); await fillRule(page);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const output = process.env.NEXAFLOW_YOUTUBE_SCREENSHOTS;
    if (output) { await mkdir(output, { recursive: true }); await page.screenshot({ path: join(output, `youtube-live-${theme}-${width}.png`), animations: "disabled" }); }
  }
  expect(f.writes).toEqual([]);
});
