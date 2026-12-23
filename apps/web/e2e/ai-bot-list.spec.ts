import { expect, test, type Page } from "@playwright/test";

test.setTimeout(60_000);

async function fixture(page: Page, baseURL: string | undefined, options: { fail?: boolean; theme?: "light" | "dark" } = {}) {
  const origin = new URL(baseURL!).origin;
  const bot = (id: string, name: string, status: string, isDefault: boolean, description: string) => ({
    id, tenantId: "bot-tenant", name, description, status, isDefault, persona: "Answer customer questions", provider: "openai", model: "fixture-model",
    temperature: .3, maxTokens: 500, knowledgeScope: { categories: [], tags: [], topK: 5 }, tools: [], fallbackBehavior: "ESCALATE_TO_HUMAN", fallbackTemplateId: null,
    publishedAt: null, disabledAt: null, archivedAt: null, createdAt: "2026-11-28T10:00:00Z", updatedAt: "2026-11-28T10:00:00Z",
  });
  const agents = [bot("alpha", "Support concierge", "ACTIVE", true, "Product support"), bot("beta", "Billing helper", "DRAFT", false, "Support for invoices")];
  const state = { fail: options.fail ?? false, errorStatus: 503, reads: [] as string[], writes: [] as string[], delaySearch: "", release: undefined as (() => void) | undefined };
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "bot-list-fixture"); localStorage.setItem("nx-theme", theme); }, options.theme ?? "light");
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const send = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() !== "GET") state.writes.push(path);
    if (path === "/api/v1/auth/me") return send({ user: { id: "bot-owner", tenantId: "bot-tenant", role: "BUSINESS_ADMIN", name: "Bot owner", email: "owner@example.test" }, features: { aiAgents: true, knowledgeBase: true } });
    if (path === "/api/v1/ai-agents/settings") return send({ aiAgentAutoReply: true });
    if (path === "/api/v1/knowledge-base/collections") return send([]);
    if (path === "/api/v1/channel-availability") return send({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false } });
    if (path.endsWith("/unread-count")) return send({ count: 0 });
    if (path === "/api/v1/ai-agents") {
      state.reads.push(url.search);
      if (state.fail) return route.fulfill({ status: state.errorStatus, headers, json: { success: false, error: { message: "Bot list temporarily unavailable" } } });
      const query = url.searchParams.get("search")?.toLowerCase() ?? "";
      const status = url.searchParams.get("status");
      const rows = agents.filter(agent => (!query || `${agent.name} ${agent.description}`.toLowerCase().includes(query)) && (!status || agent.status === status));
      if (query && query === state.delaySearch) await new Promise<void>(resolve => { state.release = resolve; });
      return send({ agents: rows, pagination: { page: 1, limit: 100, total: rows.length } }).catch(() => undefined);
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside the bot-list fixture." } } });
  });
  return state;
}

test("bot search uses the route-supported query, preserves selection and keeps a filtered-out default known", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  await page.goto("/dashboard/ai-agents", { waitUntil: "domcontentloaded" });
  const list = page.getByRole("region", { name: "Bot list", exact: true });
  await list.getByRole("button", { name: "Billing helper", exact: true }).click();
  await list.getByLabel("Search bots", { exact: true }).fill("Support");
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("region", { name: "Selected bot", exact: true }).getByRole("heading", { name: "Billing helper", exact: true })).toBeVisible();
  expect(new URLSearchParams(state.reads.at(-1)).get("search")).toBe("Support");
  await list.getByLabel("Search bots", { exact: true }).fill("Billing");
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await expect(list.getByRole("button", { name: "Support concierge", exact: true })).toHaveCount(0);
  await expect(page.getByText("Default bot: Support concierge", { exact: false })).toBeVisible();
  await expect(page.getByText("Set an active bot as the default to start answering messages.", { exact: true })).toHaveCount(0);
  await list.getByLabel("Status", { exact: true }).selectOption("DRAFT");
  await expect.poll(() => new URLSearchParams(state.reads.at(-1)).get("status")).toBe("DRAFT");
  await list.getByLabel("Search bots", { exact: true }).fill("missing bot");
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await expect(list.getByText("No bots match this search and status. Try another name or description.", { exact: true })).toBeVisible();
  await list.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(list.getByRole("button", { name: "Billing helper", exact: true })).toBeVisible();
  const reads = state.reads.length;
  await list.getByRole("button", { name: "Refresh bots", exact: true }).click();
  await expect.poll(() => state.reads.length).toBe(reads + 1);
  expect(state.writes).toEqual([]);
});

test("bot list errors are retryable and preserve the previous selected bot instead of reporting an empty workspace", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, { fail: true });
  await page.goto("/ai-agents", { waitUntil: "domcontentloaded" });
  const list = page.getByRole("region", { name: "Bot list", exact: true });
  await expect(list.getByRole("alert")).toContainText("Bot list temporarily unavailable");
  await expect(list.getByText("No bots yet. Create a bot to get started.", { exact: true })).toHaveCount(0);
  state.fail = false;
  await list.getByRole("button", { name: "Retry loading bots", exact: true }).click();
  await list.getByRole("button", { name: "Billing helper", exact: true }).click();
  state.fail = true;
  await list.getByRole("button", { name: "Refresh bots", exact: true }).click();
  await expect(list.getByRole("alert")).toContainText("The previous list is still shown.");
  await expect(page.getByRole("region", { name: "Selected bot", exact: true }).getByRole("heading", { name: "Billing helper", exact: true })).toBeVisible();
  state.fail = false;
  await list.getByRole("button", { name: "Retry loading bots", exact: true }).click();
  await expect(list.getByRole("alert")).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("a later bot search supersedes a slow response without restoring stale results", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  await page.goto("/ai-agents", { waitUntil: "domcontentloaded" });
  const list = page.getByRole("region", { name: "Bot list", exact: true });
  await expect(list.getByRole("button", { name: "Support concierge", exact: true })).toBeVisible();
  state.delaySearch = "product";
  await list.getByLabel("Search bots", { exact: true }).fill("Product");
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => Boolean(state.release)).toBe(true);
  await expect(list.getByRole("status")).toHaveText("Loading bots…");
  await list.getByLabel("Search bots", { exact: true }).fill("Billing");
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await expect(list.getByRole("button", { name: "Billing helper", exact: true })).toBeVisible();
  state.release?.();
  await expect(list.getByRole("button", { name: "Support concierge", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Selected bot", exact: true }).getByRole("heading", { name: "Billing helper", exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("revoked bot access clears the previous list and selected bot", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  await page.goto("/ai-agents", { waitUntil: "domcontentloaded" });
  const list = page.getByRole("region", { name: "Bot list", exact: true });
  await expect(list.getByRole("button", { name: "Support concierge", exact: true })).toBeVisible();
  state.fail = true; state.errorStatus = 403;
  await list.getByRole("button", { name: "Refresh bots", exact: true }).click();
  await expect(list.getByRole("alert")).toBeVisible();
  await expect(list.getByRole("button", { name: "Support concierge", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Selected bot", exact: true })).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`bot list search and status controls fit mobile and remain labelled in ${theme}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fixture(page, baseURL, { theme });
    await page.goto("/ai-agents", { waitUntil: "domcontentloaded" });
    const list = page.getByRole("region", { name: "Bot list", exact: true });
    await expect(list.getByLabel("Search bots", { exact: true })).toBeVisible();
    const status = list.getByLabel("Status", { exact: true });
    await status.focus(); await status.press("Escape"); await expect(status).toBeFocused();
    const arrow = await status.evaluate(element => { const style = getComputedStyle(element); return { repeat: style.backgroundRepeat, padding: parseFloat(style.paddingInlineEnd) }; });
    expect(arrow.repeat).toBe("no-repeat"); expect(arrow.padding).toBeGreaterThanOrEqual(32);
    await list.getByRole("button", { name: "Refresh bots", exact: true }).hover();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
