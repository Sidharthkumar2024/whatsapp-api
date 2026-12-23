import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";
import type { TelegramCapabilities, TelegramConnection, TelegramDestination, TelegramOutbound } from "../src/lib/telegram";

const botId = "cm00000000000000000000001", destinationId = "cm00000000000000000000002", messageId = "cm00000000000000000000003";
type Entry = { method: string; path: string; body: Record<string, unknown> };
interface State { reads: string[]; writes: Entry[]; external: string[]; capability: TelegramCapabilities; connections: TelegramConnection[]; destinations: TelegramDestination[]; outbounds: TelegramOutbound[] }
async function fixture(page: Page, baseURL: string, options: { enabled?: boolean; canManage?: boolean; canReply?: boolean; role?: string; empty?: boolean; handle?: (route: Route, path: string, state: State) => Promise<boolean | void> } = {}) {
  const origin = new URL(baseURL).origin;
  const state: State = { reads: [], writes: [], external: [], capability: { enabled: options.enabled ?? true, canManage: (options.enabled ?? true) && (options.canManage ?? true), canReply: (options.enabled ?? true) && (options.canReply ?? true), canDisconnect: options.canManage ?? true, canCancel: options.canReply ?? true, text: options.enabled ?? true, media: false, groups: false, channels: false, scheduling: options.enabled ?? true, reason: "Telegram is disabled for this installation or plan." },
    connections: options.empty ? [] : [{ id: botId, botId: "123456789", username: "fixture_bot", displayName: "Fixture bot", status: "ACTIVE", revision: 1, credentialRevision: 1, lastCheckedAt: null, lastInboundAt: null, lastError: null, createdAt: "2026-12-04T00:00:00Z", updatedAt: "2026-12-04T00:00:00Z" }],
    destinations: options.empty ? [] : [{ id: destinationId, connectionId: botId, chatId: "987654321", title: "Observed customer", type: "PRIVATE", status: "AUTHORIZED", revision: 1, conversationId: "fixture-conversation", lastObservedAt: "2026-12-04T00:00:00Z", connection: { status: "ACTIVE", displayName: "Fixture bot" }, canSend: true }],
    outbounds: [] };
  const role = options.role ?? "BUSINESS_ADMIN", access = `fixture.${Buffer.from(JSON.stringify({ userId: "telegram-owner", tenantId: "telegram-tenant", role, authSessionVersion: 1, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature`;
  await page.addInitScript(value => { localStorage.setItem("nx_access", value); localStorage.setItem("nx-theme", "dark"); }, access);
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) { if (url.origin === origin) return route.continue(); state.external.push(url.origin); return route.abort(); }
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "GET") state.reads.push(`${path}${url.search}`); else state.writes.push({ method: request.method(), path, body: request.postDataJSON() });
    if (await options.handle?.(route, path, state)) return;
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "telegram-owner", tenantId: "telegram-tenant", role, name: "Fixture owner", email: "owner@example.test" }, access: null, features: { channelTelegram: true, integrations: true, aiAgents: true, flows: true } });
    if (path === "/api/v1/telegram/capabilities") return ok(state.capability);
    if (path === "/api/v1/telegram/connections" && request.method() === "GET") return ok({ connections: state.connections, canManage: state.capability.canManage, canReply: state.capability.canReply, canDisconnect: state.capability.canDisconnect, canCancel: state.capability.canCancel, capabilities: state.capability });
    if (path === "/api/v1/telegram/connections" && request.method() === "POST") { const row: TelegramConnection = { id: botId, botId: "123456789", username: "fixture_bot", displayName: "Fixture bot", status: "SETUP_PENDING", revision: 1, credentialRevision: 1, lastCheckedAt: null, lastInboundAt: null, lastError: null, createdAt: "2026-12-04T00:00:00Z", updatedAt: "2026-12-04T00:00:00Z" }; state.connections = [row]; return ok(row); }
    if (path === `/api/v1/telegram/connections/${botId}/setup` || path === `/api/v1/telegram/connections/${botId}/check`) { state.connections[0] = { ...state.connections[0], status: "ACTIVE", revision: state.connections[0].revision + 1 }; return ok(state.connections[0]); }
    if (path === `/api/v1/telegram/connections/${botId}/disconnect`) { state.connections[0].status = "DISCONNECTED"; return ok({ disconnected: true }); }
    if (path === "/api/v1/telegram/destinations") return ok({ destinations: state.destinations });
    if (path === "/api/v1/telegram/outbounds" && request.method() === "GET") return ok({ outbounds: state.outbounds });
    if (path === "/api/v1/telegram/outbounds" && request.method() === "POST") { const input = request.postDataJSON(); const row = outbound({ ...input, status: input.draft ? "DRAFT" : "SCHEDULED" }); state.outbounds = [row]; return ok(row); }
    if (path === `/api/v1/telegram/outbounds/${messageId}` && request.method() === "PATCH") { state.outbounds[0] = { ...state.outbounds[0], ...request.postDataJSON(), revision: Number(state.outbounds[0].revision) + 1 }; return ok(state.outbounds[0]); }
    if (path === `/api/v1/telegram/outbounds/${messageId}/cancel`) { state.outbounds[0] = { ...state.outbounds[0], status: "CANCELLED" }; return ok({ cancelled: true }); }
    if (path.endsWith("/unread-count")) return ok({ count: 0 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this controlled Telegram fixture" } } });
  });
  return state;
}
function outbound(extra: Partial<TelegramOutbound> = {}): TelegramOutbound { return { id: messageId, connectionId: botId, destinationId, conversationId: "fixture-conversation", source: "MANUAL", body: "Saved text", scheduledAt: null, status: "DRAFT", revision: 1, attempts: 0, nextAttemptAt: null, providerMessageId: null, failureReason: null, createdAt: new Date().toISOString(), sentAt: null, updatedAt: new Date().toISOString(), ...extra }; }
async function compose(page: Page, text = "Private customer draft") { await page.getByRole("combobox", { name: "Observed private chat", exact: true }).selectOption(destinationId); await page.getByRole("textbox", { name: /^Plain-text message/ }).fill(text); }
async function capture(page: Page, name: string) { const directory = process.env.NEXAFLOW_UI_CAPTURE_DIR; if (directory) { mkdirSync(directory, { recursive: true }); const fullPage = !name.includes("mobile"); if (fullPage) await page.evaluate(() => { for (const element of document.querySelectorAll<HTMLElement>("*")) if (element.scrollTop) element.scrollTop = 0; window.scrollTo(0, 0); }); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); await page.screenshot({ path: join(directory, name), fullPage }); } }
const fail = (route: Route, baseURL: string, status: number, message: string) => route.fulfill({ status, headers: { "Access-Control-Allow-Origin": new URL(baseURL).origin }, json: { success: false, error: { message } } });

test("disabled capability keeps authorized local history and stop actions without enabling sends", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { enabled: false }); state.outbounds = [outbound({ status: "SCHEDULED" })]; await page.goto("/telegram");
  await expect(page.getByRole("region", { name: "Telegram unavailable" })).toContainText("disabled for this installation or plan");
  await expect(page.getByLabel("Bot token", { exact: true })).toHaveCount(0); await expect(page.getByRole("textbox", { name: /^Plain-text message/ })).toHaveCount(0);
  await expect(page.getByText("Saved text", { exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "Install webhook", exact: true })).toHaveCount(0); await expect(page.getByRole("button", { name: "Edit pending message", exact: true })).toHaveCount(0);
  await capture(page, "telegram-disabled-local-history-dark.png"); expect(state.writes).toEqual([]); page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Cancel pending message", exact: true }).click(); await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Disconnect bot", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "Remote webhook cleanup is unconfirmed" })).toBeVisible(); expect(state.writes.map(row => row.path)).toEqual([`/api/v1/telegram/outbounds/${messageId}/cancel`, `/api/v1/telegram/connections/${botId}/disconnect`]); expect(state.external.filter(origin => !["https://fonts.googleapis.com", "https://fonts.gstatic.com"].includes(origin))).toEqual([]);
});

test("bot verification stores once and does not install a webhook or reveal its token implicitly", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { empty: true }); await page.goto("/telegram");
  const token = page.getByLabel("Bot token", { exact: true }); await token.fill("123456789:dummy-only-no-provider");
  await page.getByRole("button", { name: "Verify and save bot", exact: true }).click(); await expect(token).toHaveValue("");
  await expect(page.getByText("Webhook setup needed", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ method: "POST", path: "/api/v1/telegram/connections", body: { token: "123456789:dummy-only-no-provider" } }]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("dummy-only-no-provider"); expect(state.external.filter(origin => !["https://fonts.googleapis.com", "https://fonts.gstatic.com"].includes(origin))).toEqual([]);
});

test("existing-token replacement uses the saved revision and an explicit confirmation", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/telegram"); await page.getByRole("combobox", { name: "Token action", exact: true }).selectOption(botId); await page.getByLabel("Bot token", { exact: true }).fill("dummy-replacement");
  page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Verify and save bot", exact: true }).click(); await expect(page.getByLabel("Bot token", { exact: true })).toHaveValue("");
  expect(state.writes[0].body).toEqual({ token: "dummy-replacement", expectedRevision: 1 });
});

test("external webhook replacement requires separate checkbox and confirmation after conflict", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { handle: async (route, path) => { if (!path.endsWith("/setup") || route.request().postDataJSON().replaceExistingWebhook) return false; await fail(route, baseURL!, 409, "This bot has an external webhook. Confirm replacement explicitly to continue."); return true; } });
  await page.goto("/telegram"); await page.getByRole("button", { name: "Install webhook", exact: true }).click(); await expect(page.getByRole("alert").filter({ hasText: "external webhook" })).toBeVisible(); expect(state.writes).toHaveLength(1);
  await page.getByRole("checkbox", { name: /replacing an existing webhook/ }).check(); page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Install webhook", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Webhook installation confirmed" })).toBeVisible(); expect(state.writes.map(row => row.body)).toEqual([{ revision: 1, replaceExistingWebhook: false }, { revision: 1, replaceExistingWebhook: true }]);
});

test("failed credential verification keeps the masked input without storing it in browser persistence", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { handle: async (route, path) => { if (path !== "/api/v1/telegram/connections" || route.request().method() !== "POST") return false; await fail(route, baseURL!, 400, "Telegram could not verify this bot token. Check the token and try again."); return true; } });
  await page.goto("/telegram"); const token = page.getByLabel("Bot token", { exact: true }); await token.fill("dummy-sensitive-input"); await page.getByRole("button", { name: "Verify and save bot", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "could not verify" })).toBeVisible(); await expect(token).toHaveValue("dummy-sensitive-input"); await expect(token).toHaveAttribute("type", "password");
  await expect(page.getByText("dummy-sensitive-input", { exact: true })).toHaveCount(0); expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("dummy-sensitive-input"); expect(state.writes).toHaveLength(1);
});

test("Check bot is explicit and Disconnect uses confirmation and the fresh saved revision", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/telegram"); expect(state.writes).toEqual([]);
  await page.getByRole("button", { name: "Check bot", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "Bot status refreshed" })).toBeVisible();
  page.once("dialog", dialog => dialog.dismiss()); await page.getByRole("button", { name: "Disconnect bot", exact: true }).click(); expect(state.writes).toHaveLength(1);
  page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Disconnect bot", exact: true }).click(); await expect(page.getByText("Disconnected", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ method: "POST", path: `/api/v1/telegram/connections/${botId}/check`, body: {} }, { method: "POST", path: `/api/v1/telegram/connections/${botId}/disconnect`, body: { revision: 2 } }]);
});

test("draft save, reload, revision conflict, explicit edit and cancellation preserve intent", async ({ page, baseURL }) => {
  let conflict = true;
  const state = await fixture(page, baseURL!, { handle: async (route, path) => { if (path !== `/api/v1/telegram/outbounds/${messageId}` || !conflict) return false; await fail(route, baseURL!, 409, "This message changed. Your draft is kept."); return true; } });
  await page.goto("/telegram"); await compose(page); await page.getByRole("button", { name: "Save Telegram draft", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "Telegram draft saved." })).toBeVisible();
  await page.reload(); await page.getByRole("button", { name: "Edit pending message", exact: true }).click(); await page.getByRole("textbox", { name: /^Plain-text message/ }).fill("My revised draft"); await page.getByRole("button", { name: "Save message changes", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Your draft is kept" })).toBeVisible(); await expect(page.getByRole("textbox", { name: /^Plain-text message/ })).toHaveValue("My revised draft");
  conflict = false; await page.getByRole("button", { name: "Save message changes", exact: true }).click(); await expect(page.getByText("My revised draft", { exact: true })).toBeVisible();
  expect(state.writes.filter(row => row.method === "PATCH").map(row => row.body.revision)).toEqual([1, 1]);
  page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Cancel pending message", exact: true }).click(); await expect(page.getByText("Cancelled", { exact: true })).toBeVisible(); expect(state.writes.at(-1)?.body).toEqual({ revision: 2 });
});

test("create retry preserves a stable idempotency key while failed save keeps the composer", async ({ page, baseURL }) => {
  let failOnce = true;
  const state = await fixture(page, baseURL!, { handle: async (route, path) => { if (path !== "/api/v1/telegram/outbounds" || route.request().method() !== "POST" || !failOnce) return false; failOnce = false; await fail(route, baseURL!, 503, "Queue temporarily unavailable. Your text is kept."); return true; } });
  await page.goto("/telegram"); await compose(page, "Retry this exact draft"); await page.getByRole("button", { name: "Save Telegram draft", exact: true }).click(); await expect(page.getByRole("alert").filter({ hasText: "temporarily unavailable" })).toBeVisible(); await expect(page.getByRole("textbox", { name: /^Plain-text message/ })).toHaveValue("Retry this exact draft");
  await page.getByRole("button", { name: "Save Telegram draft", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "Telegram draft saved." })).toBeVisible(); expect(state.writes).toHaveLength(2); expect(state.writes[0].body.requestKey).toBe(state.writes[1].body.requestKey);
});

test("future schedules convert local time to UTC and queued is distinct from accepted", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/telegram"); await compose(page, "Schedule this plain text"); await page.getByRole("combobox", { name: "Delivery choice", exact: true }).selectOption("schedule");
  const future = new Date(Date.now() + 2 * 86400000); const local = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, "0")}-${String(future.getDate()).padStart(2, "0")}T12:30`;
  await page.getByLabel("Send at", { exact: true }).fill(local); await page.getByRole("button", { name: "Schedule Telegram message", exact: true }).click(); await expect(page.getByText("Queued", { exact: true })).toBeVisible();
  expect(state.writes[0].body.scheduledAt).toBe(new Date(local).toISOString()); expect(state.writes[0].body.draft).toBe(false); await expect(page.getByText("Accepted by Telegram", { exact: true })).toHaveCount(0);
});

test("Queue now requires confirmation and does not claim provider acceptance", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/telegram"); await compose(page); await page.getByRole("combobox", { name: "Delivery choice", exact: true }).selectOption("now");
  page.once("dialog", dialog => dialog.dismiss()); await page.getByRole("button", { name: "Queue Telegram message", exact: true }).click(); expect(state.writes).toEqual([]);
  page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Queue Telegram message", exact: true }).click(); await expect(page.getByText("Queued", { exact: true })).toBeVisible(); expect(state.writes[0].body.scheduledAt).toBeNull(); await expect(page.getByText("Accepted by Telegram", { exact: true })).toHaveCount(0);
});

test("UNKNOWN requires explicit checked-chat acknowledgment and never auto-retries", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.outbounds = [outbound({ status: "UNKNOWN", failureReason: "Check Telegram before another send." })]; await page.goto("/telegram"); await compose(page);
  const save = page.getByRole("button", { name: "Save Telegram draft", exact: true }); await expect(save).toBeDisabled(); await expect(page.getByText("Outcome uncertain", { exact: true })).toBeVisible(); expect(state.writes).toEqual([]);
  await page.getByRole("checkbox", { name: "I checked this chat in Telegram and want to create a new message.", exact: true }).check(); await save.click(); await expect(page.getByRole("status").filter({ hasText: "Telegram draft saved." })).toBeVisible(); expect(state.writes[0].body.acknowledgeUnknownId).toBe(messageId);
});

test("read-only operators retain safe history but no connection or reply mutations", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { role: "AGENT", canManage: false, canReply: false }); state.outbounds = [outbound({ status: "SENT" })]; await page.goto("/telegram");
  await expect(page.getByText("Accepted by Telegram", { exact: true })).toBeVisible(); await expect(page.getByLabel("Bot token", { exact: true })).toHaveCount(0);
  for (const name of ["Install webhook", "Check bot", "Disconnect bot", "Edit pending message", "Cancel pending message"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save Telegram draft", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
});

test("arbitrary chat IDs, groups and inactive destinations cannot be selected for sending", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.destinations[0].type = "GROUP"; state.destinations[0].canSend = true; await page.goto("/telegram");
  const picker = page.getByRole("combobox", { name: "Observed private chat", exact: true });
  // Playwright's disabled matcher does not apply native option semantics.
  // Check the DOM property and the real keyboard selection outcome instead.
  await expect(picker.locator(`option[value="${destinationId}"]`)).toHaveJSProperty("disabled", true);
  await picker.focus(); await page.keyboard.press("Home"); await page.keyboard.press("ArrowDown"); await expect(picker).toHaveValue("");
  await expect(page.getByLabel(/chat ID/i)).toHaveCount(0); await expect(page.getByRole("button", { name: "Save Telegram draft", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
});

test("history applies exact inclusive local dates without discarding an unsaved message", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/telegram"); await compose(page, "Keep this through history filters"); await page.getByLabel("From", { exact: true }).fill("2026-12-04"); await page.getByLabel("Through", { exact: true }).fill("2026-12-05"); await page.getByRole("button", { name: "Apply history dates", exact: true }).click();
  await expect(page.getByText(/Showing 2026-12-04 – 2026-12-05/)).toBeVisible(); const query = new URL(state.reads.filter(path => path.startsWith("/api/v1/telegram/outbounds?")).at(-1)!, "http://fixture").searchParams;
  expect(query.get("from")).toBe(new Date("2026-12-04T00:00").toISOString()); expect(query.get("to")).toBe(new Date("2026-12-06T00:00").toISOString()); await expect(page.getByRole("textbox", { name: /^Plain-text message/ })).toHaveValue("Keep this through history filters"); expect(state.writes).toEqual([]);
});

test("a late old-workspace capability cannot expose data or enable writes during replacement verification", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, { handle: async (route, path, data) => { if (path !== "/api/v1/telegram/capabilities") return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: data.capability } }).catch(() => undefined); return true; } });
  const replacement = await holdReplacementAccount(page, baseURL!); await page.goto("/telegram"); await expect.poll(() => arrived).toBe(true);
  await page.evaluate(token => { localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, replacement.token); await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1); release();
  await expect(page.getByLabel("Bot token", { exact: true })).toHaveCount(0); await expect(page.getByText("Fixture bot", { exact: true })).toHaveCount(0); expect(replacement.state.resourceRequests).toEqual([]); expect(state.writes).toEqual([]); replacement.releaseVerification();
});

for (const theme of ["light", "dark"]) test(`Telegram forms and warnings fit keyboard/mobile in ${theme} mode`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.outbounds = [outbound({ status: "UNKNOWN", body: "A very long safe message ".repeat(25), failureReason: "Check Telegram before another send." })]; await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/telegram");
  await compose(page); const check = page.getByRole("checkbox", { name: "I checked this chat in Telegram and want to create a new message.", exact: true }); await check.focus(); await page.keyboard.press("Space"); await expect(check).toBeChecked(); await expect(page.getByRole("button", { name: "Save Telegram draft", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect(state.writes).toEqual([]); await capture(page, `telegram-private-chat-mobile-${theme}.png`);
});

test("Connected channels exposes only the explicitly enabled Telegram setup and checks no provider directly", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/channels"); const card = page.getByRole("region", { name: "Telegram", exact: true }); await expect(card).toContainText("Fixture bot"); await expect(card.getByRole("link", { name: "Open Telegram setup", exact: true })).toHaveAttribute("href", "/telegram"); expect(state.writes).toEqual([]); expect(state.external.filter(origin => !["https://fonts.googleapis.com", "https://fonts.gstatic.com"].includes(origin))).toEqual([]);
});
