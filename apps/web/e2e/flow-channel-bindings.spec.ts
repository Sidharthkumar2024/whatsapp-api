import { expect, test, type Page } from "@playwright/test";

type Binding = { channel: "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM"; accountId: string; enabled: boolean; priority: number };
async function fixture(page: Page, baseURL: string | undefined, draft = false, telegram = false) {
  const origin = new URL(baseURL!).origin;
  const state = { whatsappEnabled: true, bindings: [] as Binding[], revision: "a".repeat(64), writes: [] as unknown[], failure: false,
    delayBindings: false, oldBindingsStarted: false, oldBindingsFinished: false, releaseOldBindings: () => undefined as void,
    replacementAuthStarted: false, releaseReplacementAuth: () => undefined as void,
    replacementFlowStarted: false, releaseReplacementFlow: () => undefined as void, foreignBindingRequests: [] as string[] };
  const oldGate = new Promise<void>(resolve => { state.releaseOldBindings = resolve; });
  const authGate = new Promise<void>(resolve => { state.releaseReplacementAuth = resolve; });
  const flowGate = new Promise<void>(resolve => { state.releaseReplacementFlow = resolve; });
  await page.addInitScript(() => { localStorage.setItem("nx_access", "flow-channel-fixture"); });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,PUT,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const replacement = req.headers().authorization === "Bearer another-session";
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") {
      if (replacement) { state.replacementAuthStarted = true; await authGate; }
      return ok({ user: { id: replacement ? "other-owner" : "owner", tenantId: replacement ? "other-workspace" : "workspace", role: "BUSINESS_ADMIN", name: replacement ? "Replacement owner" : "Owner", email: replacement ? "other@example.test" : "owner@example.test" }, features: { flows: true } });
    }
    if (path.endsWith("unread-count")) return ok({ count: 0 });
    if (path === "/api/v1/flows/sample") {
      // The unchanged deep link must be reauthorized. B cannot load A's flow.
      if (replacement) { state.replacementFlowStarted = true; await flowGate; return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "This flow is not available in the current workspace." } } }); }
      return ok({ id: "sample", name: "Support flow", description: null, isPublished: !draft, isActive: !draft, runtimeVersion: draft ? null : 1, editRevision: 0, draft: null, trigger: "message_received", triggerKeywords: [], timeoutMinutes: 5, fallbackMessage: null, definition: { nodes: [{ id: "start", type: "START", isEntry: true, config: {} }], edges: [] } });
    }
    if (path === "/api/v1/flows/node-types") return ok([]);
    if (path.endsWith("/analytics")) return ok({});
    if (path === "/api/v1/flows/channel-options") return ok({ options: replacement ? [{ channel: "INSTAGRAM", accountId: "other-instagram", label: "Replacement Instagram", available: true }] : [{ channel: "INSTAGRAM", accountId: "ig-main", label: "Salon account", available: true }, { channel: "WEBCHAT", accountId: "web-main", label: "Website", available: true }, ...(telegram ? [{ channel: "TELEGRAM", accountId: "telegram-main", label: "Customer Telegram bot", available: true }] : [])] });
    if (path === "/api/v1/flows/channel-capabilities") return ok({ channels: [{ channel: "INSTAGRAM", textLimit: 1000, replyButtonLimit: 3, media: ["image"], sessionHours: 24, triggers: [], nodeTypes: [] }, ...(telegram ? [{ channel: "TELEGRAM", textLimit: 4096, replyButtonLimit: 0, media: [], sessionHours: null, triggers: [], nodeTypes: ["MESSAGE", "CONDITION"] }] : [])] });
    if (path === "/api/v1/flows/sample/channel-bindings") {
      if (replacement) { state.foreignBindingRequests.push(`${req.method()} ${path}`); return route.fulfill({ status: 403, headers, json: { success: false, error: { message: "This flow belongs to a different workspace." } } }); }
      if (req.method() === "PUT") {
        const body = req.postDataJSON(); state.writes.push(body);
        if (state.failure) return route.fulfill({ status: 409, headers, json: { success: false, error: { message: "Reply channels changed in another editor. Refresh before saving." } } });
        state.whatsappEnabled = body.whatsappEnabled; state.bindings = body.bindings; state.revision = "b".repeat(64);
      }
      if (state.delayBindings) { state.oldBindingsStarted = true; await oldGate; }
      return ok({ whatsappEnabled: state.whatsappEnabled, bindings: state.bindings, revision: state.revision }).finally(() => { if (state.delayBindings) state.oldBindingsFinished = true; });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside fixture" } } });
  });
  return state;
}
const channelSettingsButton = (page: Page) => page.getByRole("group", { name: "Chatbot settings and status", exact: true }).getByRole("button", { name: "Reply channels", exact: true });
async function open(page: Page) { await page.goto("/flows/sample/edit"); await channelSettingsButton(page).click(); await expect(page.getByRole("checkbox", { name: "WhatsApp", exact: true })).toBeVisible(); }

test("compact channel settings preserve unsaved inputs and return focus without writing", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  const flowWrites: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/v1/flows/") && !["GET", "OPTIONS"].includes(request.method())) flowWrites.push(request.url());
  });
  await open(page);
  const dialog = page.locator("#flow-settings-dialog");
  const checkbox = dialog.getByRole("checkbox", { name: "Instagram — Salon account", exact: true });
  const priority = dialog.getByRole("spinbutton", { name: "Priority for Instagram — Salon account", exact: true });
  await checkbox.check();
  await priority.fill("37");
  await dialog.getByRole("button", { name: "Loop limits", exact: true }).click();
  await expect(dialog.getByRole("region", { name: "Loop limit settings", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close chatbot settings", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(channelSettingsButton(page)).toBeFocused();
  await channelSettingsButton(page).click();
  await expect(checkbox).toBeChecked();
  await expect(priority).toHaveValue("37");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(channelSettingsButton(page)).toBeFocused();
  expect(flowWrites).toEqual([]);
  expect(state.writes).toEqual([]);
});

test("reply-channels deep links open the compact settings dialog without writes", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  await page.goto("/flows/sample/edit#reply-channels");
  const dialog = page.locator("#flow-settings-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "WhatsApp", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close chatbot settings", exact: true }).click();
  await page.goto("/flows/sample/edit");
  await expect(channelSettingsButton(page)).toBeVisible();
  await page.evaluate(() => { window.location.hash = "reply-channels"; });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "WhatsApp", exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("Telegram flow selection stays explicit and reports private text capability without a website session rule", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, false, true); await open(page);
  await page.getByRole("checkbox", { name: "Telegram — Customer Telegram bot", exact: true }).check();
  await page.getByRole("spinbutton", { name: "Priority for Telegram — Customer Telegram bot", exact: true }).fill("30"); expect(state.writes).toEqual([]);
  await page.getByRole("button", { name: "Save reply channels", exact: true }).click(); await expect(page.getByText("Reply channels saved.", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ expectedRevision: "a".repeat(64), whatsappEnabled: true, bindings: [{ channel: "TELEGRAM", accountId: "telegram-main", enabled: true, priority: 30 }] }]);
  await page.getByText("Supported native content", { exact: true }).click();
  const text = page.getByText(/^Telegram: up to 4096 text characters/); await expect(text).toContainText("no media"); await expect(text).toContainText("Observed authorized private chat"); await expect(text).not.toContainText("Active website session");
  await page.reload(); await channelSettingsButton(page).click(); await expect(page.getByRole("checkbox", { name: "Telegram — Customer Telegram bot", exact: true })).toBeChecked();
});

test("unpublished chatbots cannot enable a newly connected Telegram bot", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, true, true); await open(page); await expect(page.getByRole("checkbox", { name: "Telegram — Customer Telegram bot", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
});

test("explicit channel save preserves WhatsApp and reloads the observed revision", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); await open(page);
  await expect(page.getByRole("checkbox", { name: "WhatsApp", exact: true })).toBeChecked();
  await page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true }).check();
  expect(state.writes).toEqual([]);
  await page.getByRole("spinbutton", { name: "Priority for Instagram — Salon account" }).fill("20");
  await page.getByRole("button", { name: "Save reply channels" }).click();
  await expect(page.getByText("Reply channels saved.", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ expectedRevision: "a".repeat(64), whatsappEnabled: true, bindings: [{ channel: "INSTAGRAM", accountId: "ig-main", enabled: true, priority: 20 }] }]);
  await page.reload(); await channelSettingsButton(page).click();
  await expect(page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true })).toBeChecked();
  await expect(page.getByRole("spinbutton", { name: "Priority for Instagram — Salon account" })).toHaveValue("20");
  await page.getByRole("checkbox", { name: "WhatsApp", exact: true }).uncheck();
  await page.getByRole("button", { name: "Save reply channels" }).click();
  await expect.poll(() => state.whatsappEnabled).toBe(false);
});

test("stale save keeps selection and offers explicit discard before refresh", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); await open(page); state.failure = true;
  await page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true }).check();
  await page.getByRole("button", { name: "Save reply channels" }).click();
  await expect(page.locator("#reply-channels").getByRole("alert")).toContainText("another editor");
  await expect(page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "Refresh channels" })).toBeDisabled();
  await page.getByRole("button", { name: "Discard channel changes" }).click();
  await expect(page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "Refresh channels" }).click();
  expect(state.writes).toHaveLength(1);
});

test("draft native channels stay off and disconnected saved connections can be removed", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, true);
  state.bindings = [{ channel: "FACEBOOK", accountId: "old", enabled: true, priority: 10 }];
  await open(page);
  await expect(page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true })).toBeDisabled();
  const old = page.getByRole("checkbox", { name: "Messenger — Saved Messenger connection", exact: true });
  await expect(old).toBeEnabled(); await old.uncheck();
  await page.getByRole("button", { name: "Save reply channels" }).click();
  await expect.poll(() => state.bindings.length).toBe(0);
  expect(state.whatsappEnabled).toBe(true);
});

for (const theme of ["light", "dark"]) test(`channel priority validation and layout in ${theme} mobile mode`, async ({ page, baseURL }) => {
  await fixture(page, baseURL); await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
  await page.setViewportSize({ width: 390, height: 844 }); await open(page);
  await page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true }).check();
  await page.getByRole("spinbutton", { name: "Priority for Instagram — Salon account" }).fill("1001");
  await expect(page.locator("#reply-channels").getByRole("alert")).toContainText("0 to 1000");
  await expect(page.getByRole("button", { name: "Save reply channels" })).toBeDisabled();
  await page.getByRole("spinbutton", { name: "Priority for Instagram — Salon account" }).fill("5");
  await expect(page.getByRole("button", { name: "Save reply channels" })).toBeEnabled();
  const panel = page.locator("#reply-channels");
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByText("Supported native content", { exact: true }).click();
  await expect(page.getByText(/1000 text characters, 3 reply buttons/)).toBeVisible();
});

test("a browser account change invalidates channel controls without a write", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); state.delayBindings = true;
  await page.goto("/flows/sample/edit"); await expect(page.getByRole("heading", { name: "Support flow", exact: true })).toBeVisible();
  await expect.poll(() => state.oldBindingsStarted).toBe(true);
  await page.evaluate(() => { localStorage.setItem("nx_access", "another-session"); window.dispatchEvent(new Event("storage")); });
  await expect.poll(() => state.replacementAuthStarted).toBe(true);
  await expect(page.getByRole("heading", { name: "Support flow", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save reply channels" })).toHaveCount(0);
  state.releaseOldBindings(); await expect.poll(() => state.oldBindingsFinished).toBe(true);
  await expect(page.getByRole("checkbox", { name: "Instagram — Salon account", exact: true })).toHaveCount(0);
  state.releaseReplacementAuth(); await expect.poll(() => state.replacementFlowStarted).toBe(true);
  await expect(page.getByRole("heading", { name: "Support flow", exact: true })).toHaveCount(0);
  await expect(page.locator("#reply-channels")).toHaveCount(0); expect(state.foreignBindingRequests).toEqual([]);
  state.releaseReplacementFlow();
  await expect(page.getByText("This flow is not available in the current workspace.", { exact: true })).toBeVisible();
  await expect(page.locator("#reply-channels")).toHaveCount(0); expect(state.foreignBindingRequests).toEqual([]);
  expect(state.writes).toHaveLength(0);
});
