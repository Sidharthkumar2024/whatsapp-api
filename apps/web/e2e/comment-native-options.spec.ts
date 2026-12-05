import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { Permissions } from "@nexaflow/shared";

type Rule = Record<string, unknown> & { id: string; name: string };
type Target = { id: string; name: string; channel: "INSTAGRAM" | "FACEBOOK"; accountId: string };
type Write = { method: string; input: Record<string, unknown> };
const capabilities = {
  platforms: [
    { platform: "INSTAGRAM", available: true, autoHide: true, autoLike: false, note: "Non-Live media only." },
    { platform: "FACEBOOK", available: true, autoHide: true, autoLike: true, note: "Connected Page permissions apply." },
  ],
  continuation: { types: ["NONE", "AI_AGENT", "VISUAL_FLOW"], requiresUserReply: true, replyWindowHours: 24 },
};
const aiTargets: Target[] = [
  { id: "ai-instagram", name: "Instagram sales assistant", channel: "INSTAGRAM", accountId: "ig-account" },
  { id: "ai-facebook", name: "Facebook sales assistant", channel: "FACEBOOK", accountId: "fb-page" },
];
const flowTargets: Target[] = [
  { id: "flow-instagram", name: "Instagram product flow", channel: "INSTAGRAM", accountId: "ig-account" },
  { id: "flow-facebook", name: "Facebook product flow", channel: "FACEBOOK", accountId: "fb-page" },
];
const savedRule = (extra: Record<string, unknown> = {}): Rule => ({
  id: "native-rule", name: "Saved native rule", trigger: "COMMENT", platform: "INSTAGRAM", replyVia: "DM",
  matchType: "ANY", keywords: [], responseText: "Reply here for product advice.", enabled: true, order: 0,
  continuationType: "AI_AGENT", continuationTargetId: "ai-instagram", autoHide: false, autoLike: false,
  ...extra,
});
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
};
async function ok(route: Route, data: unknown) { await route.fulfill({ json: { success: true, data } }).catch(() => undefined); }
async function fail(route: Route, message: string) {
  await route.fulfill({ status: 503, json: { success: false, error: { code: "FIXTURE_UNAVAILABLE", message } } }).catch(() => undefined);
}

async function fixture(page: Page, baseURL: string, options: {
  theme?: "light" | "dark";
  rules?: Rule[];
  permissions?: string[];
  capabilities?: unknown;
  targets?: Target[];
  intercept?: (route: Route, url: URL) => Promise<boolean>;
} = {}) {
  const origin = new URL(baseURL).origin;
  const rules = [...(options.rules ?? [])];
  const writes: Write[] = [];
  const targetTypes: string[] = [];
  let failedSaves = 0;
  let capabilityReads = 0;
  await page.context().addCookies([{ name: "nx-theme", value: options.theme ?? "light", url: origin }]);
  await page.addInitScript(theme => {
    localStorage.setItem("nx_access", "comment-native-owner");
    localStorage.setItem("nx-theme", theme);
  }, options.theme ?? "light");
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const path = url.pathname;
    if (path === "/api/v1/auth/me") return ok(route, {
      user: { id: "owner", tenantId: "native-workspace", role: "BUSINESS_ADMIN", name: "Native owner", email: "owner@example.test" },
      ...(options.permissions ? { access: { permissions: options.permissions } } : {}),
      features: { channelInstagram: true, channelMessenger: true, channelWhatsApp: true, aiAgents: true, flows: true },
    });
    if (path === "/api/v1/instagram/rules/capabilities") capabilityReads += 1;
    if (path === "/api/v1/instagram/rules/continuation-targets") targetTypes.push(url.searchParams.get("type")!);
    if (options.intercept && await options.intercept(route, url)) return;
    if (path === "/api/v1/instagram/account") return ok(route, { connected: true, username: "studio", igUserId: "ig-account", pageId: "fb-page", hasAccessToken: true, connectedAt: null });
    if (path === "/api/v1/instagram/rules/capabilities") return ok(route, options.capabilities ?? capabilities);
    if (path === "/api/v1/instagram/rules/continuation-targets") return ok(route, { targets: options.targets ?? (url.searchParams.get("type") === "AI_AGENT" ? aiTargets : flowTargets) });
    if (path === "/api/v1/instagram/rules" && route.request().method() === "GET") return ok(route, rules);
    if (/^\/api\/v1\/instagram\/rules(?:\/native-rule)?$/.test(path) && ["POST", "PATCH"].includes(route.request().method())) {
      const method = route.request().method();
      const input = route.request().postDataJSON() as Record<string, unknown>;
      writes.push({ method, input });
      if (failedSaves > 0) { failedSaves -= 1; return fail(route, "The native fixture could not save. Try again."); }
      const updated = { ...savedRule({ continuationType: "NONE", continuationTargetId: null }), ...rules[0], ...input } as Rule;
      rules.splice(0, rules.length, updated);
      return ok(route, updated);
    }
    if (path === "/api/v1/instagram/rules/summary") return ok(route, { recordedComments: 0, successfulRuns: 0, failedRuns: 0 });
    if (path === "/api/v1/whatsapp/numbers") return ok(route, [{ id: "workspace-primary", label: "Studio primary", status: "ACTIVE", isPrimary: true, displayPhoneNumber: "+919900000001" }]);
    if (path.startsWith("/api/v1/instagram/")) return ok(route, []);
    return route.fulfill({ status: 404, json: { success: false, error: { message: "Outside native comment fixture." } } });
  });
  return { writes, rules, targetTypes, capabilityReads: () => capabilityReads, failNextSave: () => { failedSaves += 1; } };
}

async function createRule(page: Page) {
  await page.goto("/instagram", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Create rule", exact: true }).click();
  await page.getByLabel("Rule name", { exact: true }).fill("Native product enquiries");
  await page.getByLabel("Match type", { exact: true }).selectOption("ANY");
  await page.getByLabel("Response message", { exact: true }).fill("Reply here for product advice.");
}
const continuation = (page: Page) => page.getByRole("combobox", { name: "Native continuation", exact: true });
const chatbot = (page: Page) => page.getByRole("combobox", { name: "Native chatbot", exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save rule", exact: true });
async function chooseType(page: Page, type: "AI_AGENT" | "VISUAL_FLOW") {
  await expect(continuation(page).locator(`option[value="${type}"]`)).toHaveJSProperty("disabled", false);
  await continuation(page).selectOption(type);
}
async function chooseTarget(page: Page, id: string) {
  await expect(chatbot(page).locator(`option[value="${id}"]`)).toBeAttached();
  await expect(chatbot(page)).toBeEnabled();
  await chatbot(page).selectOption(id);
}
async function readable(locator: Locator) {
  await expect(locator).toBeVisible();
  const contrast = await locator.evaluate(element => {
    const color = getComputedStyle(element).color;
    let surface: Element | null = element;
    let background = getComputedStyle(element).backgroundColor;
    while (surface && ["transparent", "rgba(0, 0, 0, 0)"].includes(background)) {
      surface = surface.parentElement;
      if (surface) background = getComputedStyle(surface).backgroundColor;
    }
    const luminance = (value: string) => {
      const [r, g, b] = (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(value => {
        const channel = value / 255;
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const [low, high] = [luminance(color), luminance(background)].sort((a, b) => a - b);
    return (high + .05) / (low + .05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
}

for (const theme of ["light", "dark"] as const) {
  test(`native AI selection saves explicitly, reloads and retains a failed edit on ${theme} mobile`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, { theme });
    await page.setViewportSize({ width: 390, height: 844 });
    await createRule(page);
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
    await chooseType(page, "AI_AGENT");
    await chooseTarget(page, "ai-instagram");
    await expect(chatbot(page).getByRole("option", { name: /Facebook sales assistant/ })).toHaveCount(0);
    await page.getByRole("checkbox", { name: "Auto-hide comment", exact: true }).check();
    await page.getByRole("checkbox", { name: "Respond once per person for this rule", exact: true }).check();
    await page.getByLabel("Public note under the comment", { exact: true }).fill("Please check your inbox.");
    await page.getByRole("button", { name: "Add public reply variant", exact: true }).click();
    await page.getByRole("textbox", { name: "Public reply variant 1", exact: true }).fill("I sent the details privately.");
    for (const control of [continuation(page), chatbot(page), page.getByRole("group", { name: "Native chatbot continuation", exact: true }).locator("legend")]) await readable(control);
    await continuation(page).focus();
    await readable(continuation(page));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/private/tmp/nexa-comment-editor-${theme}.png`, fullPage: true });
    expect(state.writes).toHaveLength(0);
    await save(page).click();
    await expect(page.getByRole("rowheader", { name: /Native product enquiries/ })).toBeVisible();
    expect(state.writes[0]).toMatchObject({ method: "POST", input: { continuationType: "AI_AGENT", continuationTargetId: "ai-instagram", autoHide: true, autoLike: false, oncePerSender: true, publicReplyVariants: ["I sent the details privately."], waNumberId: null } });
    await page.reload();
    await page.getByRole("button", { name: "Edit Native product enquiries", exact: true }).click();
    await expect(chatbot(page)).toHaveValue("ai-instagram");
    await expect(page.getByRole("checkbox", { name: "Auto-hide comment", exact: true })).toBeChecked();
    await expect(page.getByRole("textbox", { name: "Public reply variant 1", exact: true })).toHaveValue("I sent the details privately.");
    await expect(chatbot(page)).toBeEnabled();
    await page.getByLabel("Response message", { exact: true }).fill("This unsaved reply must survive a save error.");
    state.failNextSave();
    await save(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "The native fixture could not save." })).toBeVisible();
    await expect(page.getByLabel("Response message", { exact: true })).toHaveValue("This unsaved reply must survive a save error.");
    await expect(chatbot(page)).toHaveValue("ai-instagram");
    await expect(page.getByRole("checkbox", { name: "Respond once per person for this rule", exact: true })).toBeChecked();
    await save(page).click();
    await expect(page.getByRole("rowheader", { name: /Native product enquiries/ })).toBeVisible();
    expect(state.writes).toHaveLength(3);
    expect(state.writes[2]).toMatchObject({ method: "PATCH", input: { responseText: "This unsaved reply must survive a save error.", continuationTargetId: "ai-instagram", autoHide: true, publicReplyVariants: ["I sent the details privately."] } });
  });
}

test("a missing saved target survives lookup failure and can be explicitly removed after retry", async ({ page, baseURL }) => {
  let targetReads = 0;
  const state = await fixture(page, baseURL!, { theme: "dark", rules: [savedRule({ continuationTargetId: "removed-target" })], intercept: async (route, url) => {
    if (url.pathname !== "/api/v1/instagram/rules/continuation-targets") return false;
    targetReads += 1;
    if (targetReads === 1) await fail(route, "Native target lookup is temporarily unavailable.");
    else await ok(route, { targets: [] });
    return true;
  } });
  await page.goto("/instagram");
  await page.getByRole("button", { name: "Edit Saved native rule", exact: true }).click();
  const lookupError = page.getByRole("alert").filter({ hasText: "Native target lookup is temporarily unavailable." });
  await expect(lookupError).toBeVisible();
  await readable(lookupError);
  const errorRgb = await lookupError.evaluate(element => (getComputedStyle(element).color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
  expect(errorRgb[0]).toBeGreaterThan(errorRgb[1] * 1.3);
  await page.screenshot({ path: "/private/tmp/nexa-comment-warning-dark.png", fullPage: true });
  await expect(chatbot(page)).toHaveValue("removed-target");
  await save(page).click();
  expect(state.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Reload native chatbots", exact: true }).click();
  await page.getByRole("button", { name: "Remove unavailable chatbot", exact: true }).click();
  await expect(continuation(page)).toHaveValue("NONE");
  expect(state.writes).toHaveLength(0);
  await save(page).click();
  await expect(page.getByRole("rowheader", { name: /Saved native rule/ })).toBeVisible();
  expect(state.writes[0]).toMatchObject({ method: "PATCH", input: { continuationType: "NONE", continuationTargetId: null } });
});

test("late native targets cannot replace the current type or platform choices", async ({ page, baseURL }) => {
  const pending: Array<{ type: string; done: ReturnType<typeof deferred> }> = [];
  await fixture(page, baseURL!, { intercept: async (route, url) => {
    if (url.pathname !== "/api/v1/instagram/rules/continuation-targets") return false;
    const entry = { type: url.searchParams.get("type")!, done: deferred() };
    pending.push(entry);
    await entry.done.promise;
    await ok(route, { targets: entry.type === "AI_AGENT" ? aiTargets : flowTargets });
    return true;
  } });
  await createRule(page);
  await chooseType(page, "AI_AGENT");
  await expect.poll(() => pending.length).toBe(1);
  await chooseType(page, "VISUAL_FLOW");
  await expect.poll(() => pending.length).toBe(2);
  pending[0].done.resolve();
  await page.getByLabel("Comments on", { exact: true }).selectOption("FACEBOOK");
  await expect.poll(() => pending.length).toBe(3);
  pending[1].done.resolve();
  pending[2].done.resolve();
  await chooseTarget(page, "flow-facebook");
  await expect(continuation(page)).toHaveValue("VISUAL_FLOW");
  await expect(chatbot(page).getByRole("option", { name: /Instagram product flow|sales assistant/ })).toHaveCount(0);
  await page.getByLabel("Comments on", { exact: true }).selectOption("ALL");
  await expect.poll(() => pending.length).toBe(4);
  pending[3].done.resolve();
  await expect(chatbot(page).locator('option[value="flow-instagram"]')).toBeAttached();
  await expect(chatbot(page).locator('option[value="flow-facebook"]')).toBeAttached();
});

test("cancelled capability reads cannot overwrite a reopened editor", async ({ page, baseURL }) => {
  const first = deferred();
  let reads = 0;
  const state = await fixture(page, baseURL!, { intercept: async (route, url) => {
    if (url.pathname !== "/api/v1/instagram/rules/capabilities") return false;
    reads += 1;
    if (reads > 1) return false;
    await first.promise;
    await fail(route, "Previous editor capability failure.");
    return true;
  } });
  await createRule(page);
  await expect.poll(() => reads).toBe(1);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Create rule", exact: true }).click();
  await expect(page.getByLabel("Rule name", { exact: true })).toHaveValue("");
  await chooseType(page, "VISUAL_FLOW");
  await chooseTarget(page, "flow-instagram");
  first.resolve();
  await expect(page.getByText("Previous editor capability failure.", { exact: false })).toHaveCount(0);
  await expect(continuation(page)).toHaveValue("VISUAL_FLOW");
  expect(state.writes).toHaveLength(0);
});

test("an account switch discards pending native targets and rejects the old draft save", async ({ page, baseURL }) => {
  const pending = deferred();
  let reads = 0;
  const state = await fixture(page, baseURL!, { intercept: async (route, url) => {
    if (url.pathname !== "/api/v1/instagram/rules/continuation-targets") return false;
    reads += 1;
    await pending.promise;
    await ok(route, { targets: aiTargets });
    return true;
  } });
  await createRule(page);
  await chooseType(page, "AI_AGENT");
  await expect.poll(() => reads).toBe(1);
  await page.evaluate(() => localStorage.setItem("nx_access", "another-native-workspace"));
  pending.resolve();
  await expect(chatbot(page).locator('option[value="ai-instagram"]')).toHaveCount(0);
  await save(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The browser account changed. Reopen the editor" })).toBeVisible();
  expect(state.writes).toHaveLength(0);
});

test("custom permissions trim native choices and keep a saved original type locked", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { rules: [savedRule()], permissions: [Permissions.TEAM_MANAGE, Permissions.FLOW_PUBLISH] });
  await createRule(page);
  await expect(continuation(page).locator('option[value="AI_AGENT"]')).toHaveJSProperty("disabled", true);
  await chooseType(page, "VISUAL_FLOW");
  await chooseTarget(page, "flow-instagram");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Enable Saved native rule", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Delete Saved native rule", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Edit Saved native rule", exact: true }).click();
  await expect(continuation(page)).toBeDisabled();
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "You need chatbot management permission" })).toBeVisible();
  expect(state.targetTypes).toEqual(["VISUAL_FLOW"]);
  expect(state.writes).toHaveLength(0);
});

test("capability failure keeps the standard reply saveable and supports explicit reload", async ({ page, baseURL }) => {
  let reads = 0;
  const state = await fixture(page, baseURL!, { intercept: async (route, url) => {
    if (url.pathname !== "/api/v1/instagram/rules/capabilities") return false;
    reads += 1;
    if (reads > 2) return false;
    if (reads === 1) await fail(route, "Supported action lookup is temporarily unavailable.");
    else await ok(route, []); // A successful but malformed response must also fail closed.
    return true;
  } });
  await createRule(page);
  await expect(page.getByRole("status").filter({ hasText: "The standard reply can still be saved." })).toBeVisible();
  await expect(continuation(page).locator('option[value="AI_AGENT"]')).toHaveJSProperty("disabled", true);
  await save(page).click();
  await expect(page.getByRole("rowheader", { name: /Native product enquiries/ })).toBeVisible();
  expect(state.writes[0].input).toMatchObject({ continuationType: "NONE", autoHide: false, autoLike: false });
  await page.getByRole("button", { name: "Edit Native product enquiries", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Supported comment options could not be loaded." })).toBeVisible();
  await page.getByRole("button", { name: "Reload supported actions", exact: true }).click();
  await page.getByRole("checkbox", { name: "Auto-hide comment", exact: true }).check();
  await chooseType(page, "VISUAL_FLOW");
  await chooseTarget(page, "flow-instagram");
  await save(page).click();
  await expect(page.getByRole("rowheader", { name: /Native product enquiries/ })).toBeVisible();
  expect(state.writes[1]).toMatchObject({ method: "PATCH", input: { continuationType: "VISUAL_FLOW", continuationTargetId: "flow-instagram", autoHide: true } });
  expect(state.capabilityReads()).toBe(3);
});

test("moderation follows platform support and Facebook auto-like needs explicit removal on a scope change", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { capabilities: { ...capabilities, platforms: capabilities.platforms.map(row => row.platform === "FACEBOOK" ? { ...row, autoHide: false } : row) } });
  await createRule(page);
  await expect(page.getByRole("checkbox", { name: "Auto-like Facebook comment", exact: true })).toHaveCount(0);
  const hide = page.getByRole("checkbox", { name: "Auto-hide comment", exact: true });
  await hide.check();
  await page.getByLabel("Comments on", { exact: true }).selectOption("FACEBOOK");
  await expect(hide).toBeChecked();
  await save(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Auto-hide is unavailable" })).toBeVisible();
  await hide.click();
  await expect(hide).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Auto-like Facebook comment", exact: true }).check();
  await page.getByLabel("Comments on", { exact: true }).selectOption("ALL");
  await save(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Auto-like applies only to Facebook Page comments" })).toBeVisible();
  expect(state.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Remove unsupported auto-like", exact: true }).click();
  expect(state.writes).toHaveLength(0);
  await save(page).click();
  await expect(page.getByRole("rowheader", { name: /Native product enquiries/ })).toBeVisible();
  expect(state.writes[0].input).toMatchObject({ platform: "ALL", autoHide: false, autoLike: false });
});

test("native continuation requires a private reply and cannot share a rule with a WhatsApp link", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await createRule(page);
  await chooseType(page, "AI_AGENT");
  await chooseTarget(page, "ai-instagram");
  const whatsapp = page.getByRole("checkbox", { name: "Add a WhatsApp link to the private reply", exact: true });
  await expect(whatsapp).toBeDisabled();
  await page.getByLabel("Reply delivery", { exact: true }).selectOption("COMMENT");
  await expect(continuation(page)).toHaveValue("AI_AGENT");
  await save(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Native chatbot continuation requires a private DM" })).toBeVisible();
  expect(state.writes).toHaveLength(0);
  await continuation(page).selectOption("NONE");
  await expect(continuation(page).locator('option[value="AI_AGENT"]')).toHaveJSProperty("disabled", true);
  await page.getByLabel("Reply delivery", { exact: true }).selectOption("DM");
  await whatsapp.check();
  await expect(continuation(page).locator('option[value="AI_AGENT"]')).toHaveJSProperty("disabled", true);
  await expect(continuation(page).locator('option[value="VISUAL_FLOW"]')).toHaveJSProperty("disabled", true);
  await page.getByRole("combobox", { name: "Destination WhatsApp number", exact: true }).selectOption("workspace-primary");
  await save(page).click();
  await expect(page.getByRole("rowheader", { name: /Native product enquiries/ })).toBeVisible();
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0].input).toMatchObject({ replyVia: "DM", continuationType: "NONE", continuationTargetId: null, waNumberId: "workspace-primary" });
});

test("opening either chatbot setup keeps the unsaved native rule in its current tab", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.context().route(/\/(ai-agents|chatbot)$/, route => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><html lang='en'><title>Chatbot setup fixture</title><h1>Chatbot setup fixture</h1></html>",
  }));
  await createRule(page);
  for (const item of [
    { type: "AI_AGENT", target: "ai-instagram", label: "Open AI bots", path: "/ai-agents" },
    { type: "VISUAL_FLOW", target: "flow-instagram", label: "Open visual chatbots", path: "/chatbot" },
  ] as const) {
    await chooseType(page, item.type);
    await chooseTarget(page, item.target);
    const opened = page.waitForEvent("popup");
    await page.getByRole("link", { name: item.label, exact: true }).click();
    const setup = await opened;
    await expect(setup).toHaveURL(new URL(item.path, baseURL!).href);
    await expect(setup.getByRole("heading", { name: "Chatbot setup fixture", exact: true })).toBeVisible();
    await setup.close();
    await expect(continuation(page)).toHaveValue(item.type);
    await expect(chatbot(page)).toHaveValue(item.target);
    await expect(page.getByRole("textbox", { name: "Response message", exact: true })).toHaveValue("Reply here for product advice.");
    expect(state.writes).toHaveLength(0);
  }
});

test("recent outcomes distinguish queued processing, individual actions and waiting for the customer", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { rules: [savedRule()], intercept: async (route, url) => {
    if (url.pathname !== "/api/v1/instagram/comment-replies") return false;
    const common = { platform: "FACEBOOK", postId: null, ruleId: "native-rule", error: null, createdAt: "2026-12-02T06:00:00Z" };
    await ok(route, [
      { ...common, id: "queued", commentId: "queued-comment", status: "PENDING", processingStatus: "PENDING" },
      { ...common, id: "processing", commentId: "processing-comment", status: "PENDING", processingStatus: "RUNNING" },
      { ...common, id: "actions", commentId: "actions-comment", status: "SENT", processingStatus: "COMPLETE", actionResults: [
        { kind: "private", status: "CONFIRMED" }, { kind: "hide", status: "FAILED", error: "Page moderation permission is missing." }, { kind: "like", status: "CONFIRMED" },
      ], continuation: { type: "AI_AGENT", status: "WAITING_REPLY", confirmedAt: "2026-12-02T06:00:00Z", expiresAt: "2026-12-03T06:00:00Z" } },
    ]);
    return true;
  } });
  await page.goto("/instagram");
  const recent = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recent comment replies", exact: true }) });
  const rows = recent.locator(":scope > ul > li");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).getByText("Queued", { exact: true })).toBeVisible();
  await expect(rows.nth(1).getByText("Processing", { exact: true })).toBeVisible();
  await expect(rows.nth(0).getByText("Sent", { exact: true })).toHaveCount(0);
  await expect(rows.nth(1).getByText("Sent", { exact: true })).toHaveCount(0);
  const actions = rows.nth(2).getByRole("list", { name: "Recorded comment actions", exact: true });
  await expect(actions.getByRole("listitem").filter({ hasText: "Private DM" })).toContainText("Confirmed");
  await expect(actions.getByRole("listitem").filter({ hasText: "Hide" })).toContainText("Failed");
  await expect(actions.getByRole("listitem").filter({ hasText: "Hide" })).toContainText("Page moderation permission is missing.");
  await expect(actions.getByRole("listitem").filter({ hasText: "Facebook like" })).toContainText("Confirmed");
  await expect(rows.nth(2)).toContainText("Chatbot is waiting for the customer's private reply.");
});
