import { expect, test, type Page } from "@playwright/test";

test.setTimeout(60_000);

type Channel = "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
type Binding = { channel: Channel; accountId: string; enabled: boolean };
type Connection = { channel: Channel; accountId: string; label: string; available: boolean; boundAgentId: string | null };
const accountToken = (replacement = false) => `h.${Buffer.from(JSON.stringify({ userId: replacement ? "other-owner" : "bot-owner", tenantId: replacement ? "other-tenant" : "bot-tenant", role: "BUSINESS_ADMIN", authSessionVersion: 1, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.fixture-signature`;

async function fixture(page: Page, baseURL: string | undefined, config: { theme?: "light" | "dark"; disconnected?: boolean; longNames?: boolean } = {}) {
  const origin = new URL(baseURL!).origin;
  const alphaName = "Support concierge";
  const betaName = config.longNames ? "Billing".repeat(16) : "Billing helper";
  const bot = (id: string, name: string, status: string, isDefault: boolean) => ({
    id, tenantId: "bot-tenant", name, description: "Support for customer questions", status, isDefault,
    persona: "Answer customer questions", provider: "openai", model: "fixture-model", temperature: .3, maxTokens: 500,
    knowledgeScope: { categories: [], tags: [], topK: 5 }, tools: [], fallbackBehavior: "ESCALATE_TO_HUMAN", fallbackTemplateId: null,
    publishedAt: null, disabledAt: null, archivedAt: null, createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z",
  });
  const agents = [bot("alpha", alphaName, "ACTIVE", true), bot("beta", betaName, config.longNames ? "ACTIVE" : "DRAFT", false)];
  const accessA = accountToken(); const accessB = accountToken(true);
  const replacementBot = { ...bot("gamma", "Replacement workspace bot", "ACTIVE", true), tenantId: "other-tenant" };
  const state = {
    options: [
      { channel: "INSTAGRAM", accountId: "ig-main", label: config.longNames ? "InstagramAccount".repeat(12) : "Salon Instagram", available: true, boundAgentId: null },
      { channel: "FACEBOOK", accountId: "fb-main", label: "Salon Facebook Page", available: true, boundAgentId: null },
      { channel: "WEBCHAT", accountId: "widget-main", label: "Customer website", available: true, boundAgentId: "other-bot" },
    ] as Connection[],
    bindings: {
      alpha: config.disconnected ? [{ channel: "INSTAGRAM", accountId: "ig-disconnected", enabled: true }] : [],
      beta: [],
    } as Record<string, Binding[]>,
    writes: [] as Array<{ method: string; path: string; body: unknown }>,
    bindingReads: [] as string[],
    failSaves: 0,
    delayBindings: false,
    releaseBindings: undefined as (() => void) | undefined,
    oldBindingsFinished: false,
    delayReplacementAuth: false, replacementAuthStarted: false, releaseReplacementAuth: () => undefined as void,
    delayReplacementList: false, replacementListStarted: false, releaseReplacementList: () => undefined as void,
    oldIdRequestsAfterSwitch: [] as string[],
  };
  const authGate = new Promise<void>(resolve => { state.releaseReplacementAuth = resolve; });
  const listGate = new Promise<void>(resolve => { state.releaseReplacementList = resolve; });
  await page.addInitScript(({ theme, accessA }) => {
    localStorage.setItem("nx_access", accessA);
    localStorage.setItem("nx-theme", theme);
  }, { theme: config.theme ?? "light", accessA });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const send = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    const replacement = request.headers().authorization === `Bearer ${accessB}`;
    if (request.method() !== "GET") state.writes.push({ method: request.method(), path, body: request.postDataJSON() });
    if (path === "/api/v1/auth/me") {
      if (replacement) { state.replacementAuthStarted = true; if (state.delayReplacementAuth) await authGate; }
      return send({ user: { id: replacement ? "other-owner" : "bot-owner", tenantId: replacement ? "other-tenant" : "bot-tenant", role: "BUSINESS_ADMIN", name: replacement ? "Replacement owner" : "Bot owner", email: replacement ? "other@example.test" : "owner@example.test" }, features: { aiAgents: true, knowledgeBase: true } });
    }
    if (path === "/api/v1/ai-agents/settings") return send({ aiAgentAutoReply: !replacement });
    if (path === "/api/v1/knowledge-base/collections") return send([]);
    if (path === "/api/v1/channel-availability") return send({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false } });
    if (path.endsWith("/unread-count")) return send({ count: 0 });
    if (path === "/api/v1/ai-agents") {
      if (replacement) { state.replacementListStarted = true; if (state.delayReplacementList) await listGate; }
      return send({ agents: replacement ? [replacementBot] : agents, pagination: { page: 1, limit: 100, total: replacement ? 1 : agents.length } });
    }
    if (path === "/api/v1/ai-agents/channel-options") return send({ options: replacement ? [{ channel: "INSTAGRAM", accountId: "other-instagram", label: "Replacement Instagram", available: true, boundAgentId: null }] : state.options });
    const match = path.match(/^\/api\/v1\/ai-agents\/([^/]+)\/channel-bindings$/);
    if (match) {
      const agentId = match[1];
      if (replacement && agentId !== "gamma") {
        state.oldIdRequestsAfterSwitch.push(`${request.method()} ${path}`);
        return route.fulfill({ status: 403, headers, json: { success: false, error: { message: "Bot belongs to the previous workspace." } } });
      }
      if (request.method() === "PUT") {
        if (state.failSaves > 0) {
          state.failSaves -= 1;
          return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Reply channel save temporarily unavailable" } } });
        }
        state.bindings[agentId] = request.postDataJSON().bindings;
        return send({ bindings: state.bindings[agentId] });
      }
      state.bindingReads.push(agentId);
      if (state.delayBindings && !replacement) {
        await new Promise<void>(resolve => { state.releaseBindings = resolve; });
        state.oldBindingsFinished = true;
      }
      return send({ bindings: replacement ? [] : state.bindings[agentId] ?? [] });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside the bot-bindings fixture." } } });
  });
  return { state, alphaName, betaName, accessB };
}

const channels = (page: Page, name = "Support concierge") => page.getByRole("region", { name: `Reply channels for ${name}`, exact: true });

test("an available Telegram bot binds explicitly while an inactive AI agent stays disabled", async ({ page, baseURL }) => {
  const { state, betaName } = await fixture(page, baseURL);
  state.options.push({ channel: "TELEGRAM", accountId: "telegram-bot", label: "Customer Telegram bot", available: true, boundAgentId: null });
  await page.goto("/ai-agents"); const panel = channels(page);
  const choice = panel.getByRole("checkbox", { name: "Telegram — Customer Telegram bot", exact: true });
  await expect(choice).not.toBeChecked(); await choice.check(); expect(state.writes).toEqual([]);
  await panel.getByRole("button", { name: "Save reply channels", exact: true }).click();
  await expect(panel.getByRole("status")).toContainText("Reply channels saved.");
  expect(state.writes.at(-1)?.body).toEqual({ bindings: [{ channel: "TELEGRAM", accountId: "telegram-bot", enabled: true }] });
  await page.reload(); await expect(channels(page).getByRole("checkbox", { name: "Telegram — Customer Telegram bot", exact: true })).toBeChecked();
  await page.getByRole("region", { name: "Bot list", exact: true }).getByRole("button", { name: betaName, exact: true }).click();
  await expect(channels(page, betaName).getByRole("checkbox", { name: "Telegram — Customer Telegram bot", exact: true })).toBeDisabled();
  expect(state.writes).toHaveLength(1);
});

test("new reply connections stay off and selecting a connection or bot makes no implicit writes", async ({ page, baseURL }) => {
  const { state, betaName } = await fixture(page, baseURL);
  await page.goto("/ai-agents");
  const panel = channels(page);
  await expect(panel.getByRole("checkbox")).toHaveCount(3);
  for (const checkbox of await panel.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
  await expect(panel.getByRole("button", { name: "Save reply channels" })).toBeDisabled();
  await panel.getByRole("checkbox", { name: "Instagram — Salon Instagram", exact: true }).check();
  await expect(panel.getByText("Unsaved changes", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
  await page.getByRole("region", { name: "Bot list", exact: true }).getByRole("button", { name: betaName, exact: true }).click();
  await expect(channels(page, betaName).getByRole("checkbox").first()).not.toBeChecked();
  expect(state.writes).toEqual([]);
  await expect(page.getByRole("switch", { name: "Inbound auto-reply" })).toBeChecked();
});

test("explicit save persists only the selected bot's binding and survives page reload", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL);
  await page.goto("/ai-agents");
  await channels(page).getByRole("checkbox", { name: "Instagram — Salon Instagram", exact: true }).check();
  await channels(page).getByRole("button", { name: "Save reply channels" }).click();
  await expect(channels(page).getByRole("status")).toContainText("Reply channels saved.");
  expect(state.writes).toEqual([{ method: "PUT", path: "/api/v1/ai-agents/alpha/channel-bindings", body: { bindings: [{ channel: "INSTAGRAM", accountId: "ig-main", enabled: true }] } }]);
  expect(state.bindings.beta).toEqual([]);
  await page.reload();
  await expect(channels(page).getByRole("checkbox", { name: "Instagram — Salon Instagram", exact: true })).toBeChecked();
  await expect(channels(page).getByRole("button", { name: "Save reply channels" })).toBeDisabled();
  expect(state.writes).toHaveLength(1);
});

test("a connection assigned to another bot is disabled and explains the conflict", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL);
  await page.goto("/ai-agents");
  await expect(channels(page).getByRole("checkbox", { name: "Website chat — Customer website", exact: true })).toBeDisabled();
  await expect(channels(page).getByText("Assigned to another bot. Remove that assignment before choosing this connection.", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("an unavailable saved assignment can be removed without reconnecting it", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL, { disconnected: true });
  await page.goto("/ai-agents");
  const saved = channels(page).getByRole("checkbox", { name: "Instagram — Saved Instagram connection", exact: true });
  await expect(saved).toBeChecked();
  await expect(saved).toBeEnabled();
  await saved.uncheck();
  await channels(page).getByRole("button", { name: "Save reply channels" }).click();
  await expect(channels(page).getByRole("status")).toContainText("Reply channels saved.");
  expect(state.writes.at(-1)?.body).toEqual({ bindings: [] });
  await page.reload();
  await expect(channels(page).getByRole("checkbox", { name: "Instagram — Saved Instagram connection", exact: true })).toHaveCount(0);
});

test("a failed save keeps the selection available for an explicit retry", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL);
  state.failSaves = 1;
  await page.goto("/ai-agents");
  const choice = channels(page).getByRole("checkbox", { name: "Messenger — Salon Facebook Page", exact: true });
  await choice.check();
  await channels(page).getByRole("button", { name: "Save reply channels" }).click();
  await expect(channels(page).getByRole("alert")).toHaveText("Reply channel save temporarily unavailable");
  await expect(choice).toBeChecked();
  await expect(channels(page).getByRole("button", { name: "Save reply channels" })).toBeEnabled();
  expect(state.bindings.alpha).toEqual([]);
  await channels(page).getByRole("button", { name: "Save reply channels" }).click();
  await expect(channels(page).getByRole("status")).toContainText("Reply channels saved.");
  expect(state.writes).toHaveLength(2);
  expect(state.writes[1].body).toEqual(state.writes[0].body);
});

for (const event of ["auth", "storage"] as const) {
  test(`${event} account change clears channel data and blocks further writes`, async ({ page, baseURL }) => {
    const { state, accessB } = await fixture(page, baseURL);
    state.delayReplacementAuth = true; state.delayReplacementList = true;
    await page.goto("/ai-agents");
    await channels(page).getByRole("checkbox", { name: "Instagram — Salon Instagram", exact: true }).check();
    await page.evaluate(({ event, accessB }) => {
      const oldValue = localStorage.getItem("nx_access");
      localStorage.setItem("nx_access", accessB);
      window.dispatchEvent(event === "auth" ? new Event("nexaflow:auth-token-changed") : new StorageEvent("storage", { key: "nx_access", oldValue, newValue: accessB, storageArea: localStorage }));
    }, { event, accessB });
    await expect.poll(() => state.replacementAuthStarted).toBe(true);
    await expect(channels(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save reply channels" })).toHaveCount(0);
    await expect(page.getByText("Salon Instagram", { exact: true })).toHaveCount(0);
    expect(state.writes).toEqual([]);
    state.releaseReplacementAuth(); await expect.poll(() => state.replacementListStarted).toBe(true);
    await expect(page.getByRole("region", { name: "Bot list", exact: true }).getByRole("button", { name: "Support concierge", exact: true })).toHaveCount(0);
    await expect(channels(page)).toHaveCount(0); expect(state.oldIdRequestsAfterSwitch).toEqual([]);
    state.releaseReplacementList();
    await expect(channels(page, "Replacement workspace bot").getByRole("checkbox", { name: "Instagram — Replacement Instagram", exact: true })).toBeVisible();
    await expect(page.getByText("Salon Instagram", { exact: true })).toHaveCount(0);
    expect(state.oldIdRequestsAfterSwitch).toEqual([]); expect(state.writes).toEqual([]);
  });
}

test("a late channel response cannot restore the previous browser account's options", async ({ page, baseURL }) => {
  const { state, accessB } = await fixture(page, baseURL);
  state.delayBindings = true;
  state.delayReplacementAuth = true; state.delayReplacementList = true;
  await page.goto("/ai-agents");
  await expect.poll(() => Boolean(state.releaseBindings)).toBe(true);
  await page.evaluate(accessB => {
    localStorage.setItem("nx_access", accessB);
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  }, accessB);
  await expect.poll(() => state.replacementAuthStarted).toBe(true);
  state.releaseBindings?.();
  await expect.poll(() => state.oldBindingsFinished).toBe(true);
  await expect(channels(page)).toHaveCount(0);
  await expect(page.getByText("Salon Instagram", { exact: true })).toHaveCount(0);
  state.releaseReplacementAuth(); await expect.poll(() => state.replacementListStarted).toBe(true);
  await expect(channels(page)).toHaveCount(0); expect(state.oldIdRequestsAfterSwitch).toEqual([]);
  state.releaseReplacementList();
  await expect(channels(page, "Replacement workspace bot").getByRole("checkbox", { name: "Instagram — Replacement Instagram", exact: true })).toBeVisible();
  await expect(page.getByText("Salon Instagram", { exact: true })).toHaveCount(0);
  expect(state.oldIdRequestsAfterSwitch).toEqual([]); expect(state.writes).toEqual([]);
});

test("draft bots cannot enable channels but can remove existing assignments", async ({ page, baseURL }) => {
  const { state, betaName } = await fixture(page, baseURL);
  state.bindings.beta = [{ channel: "FACEBOOK", accountId: "fb-main", enabled: true }];
  await page.goto("/ai-agents");
  await page.getByRole("region", { name: "Bot list", exact: true }).getByRole("button", { name: betaName, exact: true }).click();
  const panel = channels(page, betaName);
  await expect(panel.getByText("This bot is draft. Publish it before enabling reply channels. You can remove existing assignments.", { exact: true })).toBeVisible();
  await expect(panel.getByRole("checkbox", { name: "Instagram — Salon Instagram", exact: true })).toBeDisabled();
  const saved = panel.getByRole("checkbox", { name: "Messenger — Salon Facebook Page", exact: true });
  await expect(saved).toBeChecked();
  await expect(saved).toBeEnabled();
  expect(state.writes).toEqual([]);
  await saved.uncheck();
  await panel.getByRole("button", { name: "Save reply channels" }).click();
  await expect(panel.getByRole("status")).toHaveText("Reply channels saved. Publish the bot before it can answer customers.");
  expect(state.writes.at(-1)?.body).toEqual({ bindings: [] });
});

for (const theme of ["light", "dark"] as const) {
  test(`reply channel controls fit mobile, wrap long names and support keyboard use in ${theme}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { betaName } = await fixture(page, baseURL, { theme, longNames: true });
    await page.goto("/ai-agents");
    await page.getByRole("region", { name: "Bot list", exact: true }).getByRole("button", { name: betaName, exact: true }).click();
    const panel = channels(page, betaName);
    const choice = panel.getByRole("checkbox", { name: /^Instagram — / });
    await expect(choice).toBeVisible();
    await choice.focus();
    await expect(choice).toBeFocused();
    await choice.press("Space");
    await expect(choice).toBeChecked();
    await expect(panel.getByRole("button", { name: "Save reply channels" })).toBeEnabled();
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const labelStyle = await panel.getByText("Instagram", { exact: true }).evaluate(element => {
      const style = getComputedStyle(element); return { color: style.color, visibility: style.visibility };
    });
    expect(labelStyle.visibility).toBe("visible");
    expect(labelStyle.color).not.toBe("rgba(0, 0, 0, 0)");
  });
}
