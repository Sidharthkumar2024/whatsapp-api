import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, enabled = true) {
  const origin = new URL(baseURL).origin;
  const state = { historyReads: [] as URL[], actions: [] as string[], fail: false };
  const call = { id: "call-demo", numberId: "number-demo", caller: "Demo customer", status: "ENDED", createdAt: "2026-12-15T08:00:00Z", connectedAt: "2026-12-15T08:00:01Z", endedAt: "2026-12-15T08:01:02Z", durationSeconds: 61, endReason: "provider_terminated", conversationId: "conversation-demo", agent: { id: "agent-demo", name: "Demo agent" }, number: { id: "number-demo", label: "Demo support", phone: "+12025550123" } };
  await page.addInitScript(() => localStorage.setItem("nx_access", `head.${btoa(JSON.stringify({ userId: "owner", tenantId: "business", role: "BUSINESS_ADMIN", exp: Math.floor(Date.now() / 1000) + 3600 }))}.fixture`));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return (url.origin === origin || (request.method() === "GET" && ["https://fonts.googleapis.com", "https://fonts.gstatic.com"].includes(url.origin))) ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() !== "GET" && !path.endsWith("/panel-presence")) state.actions.push(path);
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "business", role: "BUSINESS_ADMIN", name: "Demo owner", email: "owner@example.test" }, features: { channelWhatsApp: true } });
    if (path === "/api/v1/channel-availability") return ok({ channels: { WHATSAPP: true } });
    if (path === "/api/v1/whatsapp-calls/discovery") return ok({ enabled, iceServers: [] });
    if (path === "/api/v1/whatsapp-calls") return ok({ calls: [], numbers: [] });
    if (path === "/api/v1/whatsapp-calls/history") {
      state.historyReads.push(url);
      if (state.fail) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "History is temporarily unavailable" } } });
      return ok({ calls: [call], numbers: [call.number], page: Number(url.searchParams.get("page") || 1), pageSize: Number(url.searchParams.get("pageSize") || 15), total: 31, totalPages: 3 });
    }
    if (path.endsWith("/panel-presence")) return ok({ known: true });
    if (path.endsWith("/unread-count")) return ok({ count: 0 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this read-only history fixture" } } });
  });
  return state;
}

for (const theme of ["light", "dark"] as const) for (const width of [390, 1440]) {
  test(`history stays readable in ${theme} at ${width}px without calling actions`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!);
    await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/whatsapp-calls");
    const history = page.locator("[data-whatsapp-call-history]");
    await expect(history.getByRole("heading", { name: "Call history", exact: true })).toBeVisible();
    await expect(history.getByText("Demo customer", { exact: true }).filter({ visible: true })).toBeVisible();
    const link = history.getByRole("link", { name: "Open chat" }).filter({ visible: true });
    await expect(link).toHaveAttribute("href", /\/inbox\?conversation=conversation-demo$/);
    await expect(link).toHaveAttribute("target", "_blank");
    expect(await page.locator("body").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(state.actions).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `../../outputs/meapi-whatsapp-calling-2026-12-15/history-${theme}-${width}.png`, fullPage: true });
  });
}

test("history applies server filters and pagination without starting audio", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/whatsapp-calls");
  const history = page.locator("[data-whatsapp-call-history]");
  await history.getByRole("combobox", { name: "Number", exact: true }).selectOption("number-demo");
  await history.getByRole("combobox", { name: "Status", exact: true }).selectOption("ANSWERED");
  await history.getByLabel("From", { exact: true }).fill("2026-12-15");
  await history.getByLabel("To", { exact: true }).fill("2026-12-15");
  await history.getByRole("button", { name: "Apply filters", exact: true }).click();
  await expect.poll(() => state.historyReads.at(-1)?.searchParams.get("status")).toBe("ANSWERED");
  expect(state.historyReads.at(-1)?.searchParams.get("numberId")).toBe("number-demo");
  const bounds = state.historyReads.at(-1)!.searchParams;
  expect(new Date(bounds.get("to")!).getTime() - new Date(bounds.get("from")!).getTime()).toBe(86_400_000);
  await history.getByRole("button", { name: "Next page", exact: true }).click();
  await expect.poll(() => state.historyReads.at(-1)?.searchParams.get("page")).toBe("2");
  expect(state.actions).toEqual([]);
});

test("disabled discovery never reads history", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, false); await page.goto("/whatsapp-calls");
  await expect(page.getByText("Calling is unavailable for this account.", { exact: false })).toBeVisible();
  expect(state.historyReads).toEqual([]); expect(state.actions).toEqual([]);
});

test("history failures stay errors and can retry without claiming an empty result", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.fail = true; await page.goto("/whatsapp-calls");
  const history = page.locator("[data-whatsapp-call-history]");
  await expect(history.getByRole("alert")).toHaveText("History is temporarily unavailable");
  await expect(history.getByText("No calls in this view", { exact: true })).toHaveCount(0);
  state.fail = false; await history.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(history.getByText("Demo customer", { exact: true }).first()).toBeVisible();
  expect(state.actions).toEqual([]);
});
