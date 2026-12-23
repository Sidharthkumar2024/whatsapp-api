import { expect, test, type Page } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";
import { openInboxFilters } from "./helpers";

const numberId = "ckv89xei00001siv2n7bfqwgg";
function chat(id: string, name: string, text = "Hello") {
  return { id, channel: "WHATSAPP", wabaNumberId: numberId, unreadCount: 1, chatbotPaused: false,
    contact: { id: `contact-${id}`, name, phoneNumber: "+12025550101" }, agent: null,
    messages: [{ id: `message-${id}`, content: text, direction: "INBOUND", createdAt: new Date().toISOString() }] };
}
function access(userId = "owner") { return `fixture.${btoa(JSON.stringify({ userId, tenantId: "workspace", role: "BUSINESS_ADMIN", exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`; }

async function fixture(page: Page, baseURL: string, options: { calls?: boolean; dark?: boolean; overflow?: boolean; deferred?: string; largeCounts?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const queries: URLSearchParams[] = [];
  const completedSearches: string[] = [];
  let release = () => {};
  const deferred = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(({ token, dark }) => { localStorage.setItem("nx_access", token); localStorage.setItem("nx-theme", dark ? "dark" : "light"); }, { token: access(), dark: options.dark });
  await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin && !url.pathname.startsWith("/realtime") ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me": return ok({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Inbox owner", email: "owner@example.test" } });
      case "/api/v1/conversations/channels": return ok({ history: { WHATSAPP: true }, sending: { WHATSAPP: true }, discovery: { calls: options.calls === true, botActive: true } });
      case "/api/v1/whatsapp/numbers": return ok([{ id: numberId, phoneNumberId: "10001", displayPhoneNumber: "+12025550100", label: "Support", isPrimary: true, status: "ACTIVE" }]);
      case "/api/v1/conversations/counts": return ok(options.largeCounts ? { all: 125000, mine: 10001, assigned: 2499, unassigned: 122501, unread: 1000 } : { all: 51, mine: 2, assigned: 2, unassigned: 49, unread: 7 });
      case "/api/v1/teams/members": return ok({ members: [{ id: "agent-a", name: "Asha Agent", status: "ACTIVE" }] });
      case "/api/v1/whatsapp-calls/discovery": return ok({ enabled: options.calls === true, iceServers: [] });
      case "/api/v1/whatsapp-calls": return ok({ calls: [], numbers: [] });
      case "/api/v1/notifications/unread-count": return ok({ count: 0 });
      case "/api/v1/conversations": {
        const query = new URLSearchParams(url.search); queries.push(query);
        if (options.overflow && query.has("botStatus")) return route.fulfill({ status: 422, headers, json: { success: false, error: { code: "FILTER_TOO_BROAD", message: "Bot active has too many eligible chats. Narrow the search, WhatsApp number or assignment, or clear this filter." } } });
        const search = query.get("search") ?? "";
        if (options.deferred === search && search) await deferred;
        const rows = search === "Older customer" ? [chat("older", "Older customer", "A different latest message")]
          : search === "Beta" ? [chat("beta", "Beta customer")]
          : search === "Alpha" ? [chat("alpha", "Alpha customer")]
          : query.has("botStatus") ? [chat(query.get("botStatus")!, `Matching ${query.get("botStatus")} chat`)]
          : query.has("fromAdsOnly") || query.has("missedCallsOnly") ? [chat("matching", "Matching active lead")]
          : Array.from({ length: 50 }, (_, index) => chat(`recent-${index}`, `Recent customer ${index}`));
        return ok(rows).catch(() => undefined).finally(() => { completedSearches.push(search); });
      }
      default: return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Not configured in this local fixture." } } });
    }
  });
  await page.goto(`/inbox?number=${numberId}`);
  await expect(page.getByRole("button", { name: /Recent customer 0/ })).toBeVisible();
  return { queries, release, completedSearches };
}

for (const dark of [false, true]) test(`assignment labels and large count badges stay inside separate buttons in ${dark ? "dark" : "light"} Inbox`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, baseURL!, { dark, largeCounts: true });
  const group = page.getByRole("group", { name: "Assignment filters", exact: true });
  await expect(group.getByRole("button", { name: "Unassigned", exact: true })).toHaveAccessibleDescription("122,501 WhatsApp chats across statuses");
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const boxes = await group.getByRole("button").evaluateAll(buttons => buttons.map(button => {
      const bounds = button.getBoundingClientRect();
      return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom,
        height: bounds.height, contentsInside: [...button.children].every(child => {
          const content = child.getBoundingClientRect();
          return content.left >= bounds.left && content.right <= bounds.right && content.top >= bounds.top && content.bottom <= bounds.bottom;
        }) };
    }));
    expect(boxes).toHaveLength(4);
    expect(boxes.every(box => box.contentsInside)).toBe(true);
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      expect(boxes[a].right <= boxes[b].left || boxes[b].right <= boxes[a].left || boxes[a].bottom <= boxes[b].top || boxes[b].bottom <= boxes[a].top).toBe(true);
    }
    for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const screenshot = testInfo.outputPath(`assignment-${dark ? "dark" : "light"}.png`);
  await group.screenshot({ path: screenshot });
  await testInfo.attach(`Assignment filters ${dark ? "dark" : "light"}`, { path: screenshot, contentType: "image/png" });
});

test("searches the full permitted set without locally rejecting an older match, preserving scope filters", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  const unassigned = page.getByRole("button", { name: "Unassigned", exact: true });
  await expect(unassigned).toContainText("49");
  await expect(unassigned).toHaveAccessibleDescription("49 WhatsApp chats across statuses");
  await page.getByRole("button", { name: "Assigned", exact: true }).click();
  await page.getByRole("combobox", { name: "Assigned to", exact: true }).selectOption("agent-a");
  await page.getByRole("button", { name: "Unread", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search chats" }).fill("Older customer");
  await expect(page.getByRole("button", { name: /Older customer/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Older customer/ })).toContainText("A different latest message");
  await expect(page.getByRole("button", { name: /Recent customer 0/ })).toHaveCount(0);
  const query = f.queries.at(-1)!;
  expect(query.get("search")).toBe("Older customer"); expect(query.get("limit")).toBe("50");
  expect(query.get("wabaNumberId")).toBe(numberId); expect(query.get("includePrimaryFallback")).toBe("true");
  expect(query.get("assignment")).toBe("assigned"); expect(query.get("assignedAgentId")).toBe("agent-a"); expect(query.get("unreadOnly")).toBe("true");
});

test("a delayed earlier search cannot replace a newer result", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { deferred: "Alpha" });
  const search = page.getByRole("searchbox", { name: "Search chats" });
  await search.fill("Alpha"); await expect.poll(() => f.queries.some(q => q.get("search") === "Alpha")).toBe(true);
  await search.fill("Beta"); await expect(page.getByRole("button", { name: /Beta customer/ })).toBeVisible();
  f.release(); await expect.poll(() => f.completedSearches.includes("Alpha")).toBe(true);
  await expect(page.getByRole("button", { name: /Alpha customer/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Beta customer/ })).toBeVisible();
});

test("activity controls compose with number/unread and explicitly disclose Bot active semantics", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { calls: true });
  await openInboxFilters(page);
  for (const name of ["Calls", "Missed calls", "From ads", "Unread"]) await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("combobox", { name: "Bot status", exact: true }).selectOption("active");
  await expect.poll(() => f.queries.some(q => q.get("botStatus") === "active" && ["callsOnly", "missedCallsOnly", "fromAdsOnly", "unreadOnly"].every(key => q.get(key) === "true"))).toBe(true);
  await expect(page.getByText("Bot active shows unpaused running or waiting visual flows. AI-only configuration and historical AI replies are excluded.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear search and activity" }).click();
  await expect.poll(() => f.queries.at(-1)?.get("botStatus")).toBe(null);
  expect(f.queries.at(-1)?.get("wabaNumberId")).toBe(numberId);
});

test("flag-off calling hides call filters and never asks for microphone access", async ({ page, baseURL }) => {
  await page.addInitScript(() => { Object.assign(window, { microphoneRequests: 0 }); navigator.mediaDevices.getUserMedia = async () => { (window as unknown as { microphoneRequests: number }).microphoneRequests += 1; throw new Error("No microphone for search"); }; });
  await fixture(page, baseURL!);
  await expect(page.getByRole("button", { name: "Calls", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Missed calls", exact: true })).toHaveCount(0);
  await openInboxFilters(page);
  await expect(page.getByRole("button", { name: "From ads", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { microphoneRequests: number }).microphoneRequests)).toBe(0);
});

test("a broad Bot lookup shows narrowing guidance and can be cleared without changing number", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { overflow: true });
  await openInboxFilters(page);
  await page.getByRole("combobox", { name: "Bot status", exact: true }).selectOption("active");
  await expect(page.getByRole("alert").filter({ hasText: "Bot active has too many eligible chats" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Recent customer 0/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search and activity" }).click();
  await expect(page.getByRole("button", { name: /Recent customer 0/ })).toBeVisible();
  expect(f.queries.at(-1)?.get("wabaNumberId")).toBe(numberId);
});

test("bot status options use server-side scope and clear without moving the selected number", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  const select = page.getByRole("combobox", { name: "Bot status", exact: true });
  await openInboxFilters(page);
  await page.getByRole("button", { name: "Unread", exact: true }).click();
  for (const status of ["running", "waiting", "paused", "timed_pause", "paused_until_resumed"]) {
    await select.selectOption(status);
    await expect(page.getByRole("button", { name: new RegExp(`Matching ${status} chat`) })).toBeVisible();
    const q = f.queries.at(-1)!;
    expect(q.get("botStatus")).toBe(status);
    expect(q.get("botActiveOnly")).toBeNull();
    expect(q.get("wabaNumberId")).toBe(numberId);
    expect(q.get("unreadOnly")).toBe("true");
  }
  await expect(select).toHaveAccessibleDescription(/including team handoffs/);
  await page.getByRole("button", { name: "Clear search and activity" }).click();
  await expect(select).toHaveValue("all");
  await expect(page.getByRole("button", { name: /Recent customer 0/ })).toBeVisible();
  expect(f.queries.at(-1)?.get("wabaNumberId")).toBe(numberId);
});

for (const dark of [false, true]) test(`activity controls stay labelled, focusable and inside ${dark ? "dark" : "light"} mobile`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await fixture(page, baseURL!, { calls: true, dark });
  const group = page.getByRole("group", { name: "Activity filters" });
  for (const button of await group.getByRole("button").all()) { expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44); await button.focus(); await expect(button).toBeFocused(); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await openInboxFilters(page);
  await page.getByRole("button", { name: "From ads", exact: true }).click();
  await expect(page.getByRole("button", { name: "From ads", exact: true })).toHaveAttribute("aria-pressed", "true");
  const select = page.getByRole("combobox", { name: "Bot status", exact: true });
  await select.selectOption("paused_until_resumed");
  const labelFits = await select.evaluate(element => {
    const field = element as HTMLSelectElement;
    const style = getComputedStyle(field);
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = style.font;
    const textWidth = context.measureText(field.selectedOptions[0].text).width;
    return field.clientWidth >= textWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 20;
  });
  expect(labelFits, "The selected bot status stays readable beside the clear action").toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("changing browser account hides old chats and rejects a pending search response", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { deferred: "Alpha" });
  const replacement = await holdReplacementAccount(page, baseURL!);
  await page.getByRole("searchbox", { name: "Search chats" }).fill("Alpha");
  await expect.poll(() => f.queries.some(q => q.get("search") === "Alpha")).toBe(true);
  await page.evaluate(token => { const before = localStorage.getItem("nx_access"); localStorage.setItem("nx_access", token); window.dispatchEvent(new StorageEvent("storage", { key: "nx_access", oldValue: before, newValue: token })); }, replacement.token);
  await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
  f.release(); await expect.poll(() => f.completedSearches.includes("Alpha")).toBe(true);
  await expect(page.getByRole("button", { name: /Alpha customer/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Recent customer/ })).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Search chats" })).toHaveCount(0);
  expect(replacement.state.resourceRequests).toEqual([]);
});
