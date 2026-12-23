import { expect, test, type Page } from "@playwright/test";
type Area = "queue" | "leads";
const apiPath = { queue: "/api/v1/conversations", leads: "/api/v1/leads" };
const uiPath = { queue: "/agent/home", leads: "/agent/leads" };
async function fixture(page: Page, origin: string, area: Area, initial: { hold?: boolean; failed?: boolean; empty?: boolean; channel?: string; cappedClosed?: boolean } = {}) {
  let actor = "first-agent", version = 1, held = false, release = () => {}, holdPatch = false;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const state = { failed: !!initial.failed, empty: !!initial.empty, reads: 0, writes: [] as unknown[], patchArrived: false, holdPatch: () => { holdPatch = true; }, release: () => release() };
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: actor, tenantId: "workspace", role: "AGENT", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token());
  const data = (id: string) => area === "queue" ? Array.from({ length: initial.cappedClosed ? 100 : 1 }, (_, index) => ({ id: index ? `chat-${index}` : "chat", channel: initial.channel ?? "WHATSAPP", isActive: !initial.cappedClosed, lastMessageAt: null, lastInboundAt: null, lastOutboundAt: null, slaBreachedAt: null, contact: { id: "contact", name: id === "first-agent" ? "Earlier customer" : "Current customer", phoneNumber: "+12025550101" }, messages: [] }))
    : { NEW: [{ id: "lead", title: id === "first-agent" ? "Earlier lead" : "Current lead", description: null, status: "NEW", value: 100, probability: null, updatedAt: "2026-12-04T10:00:00Z", contact: { name: "Customer", phoneNumber: "+12025550101" } }] };
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS" };
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (value: unknown) => route.fulfill({ headers, json: { success: true, data: value } }).catch(() => undefined);
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: actor, tenantId: "workspace", role: "AGENT", name: actor, email: "agent@example.test" }, features: { channelTelegram: initial.channel === "TELEGRAM" } });
    if (url.pathname === "/api/v1/workforce/me/heartbeat") return ok({ config: { availability: "AVAILABLE", livePresenceEnabled: false }, liveOnline: false });
    if (url.pathname === "/api/v1/conversations/channels") return ok({ history: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: true }, sending: {}, discovery: { calls: false } });
    if (url.pathname === "/api/v1/conversations/counts") return ok({ all: 1, mine: 1, unassigned: 0, assigned: 1, unread: 0 });
    if (url.pathname === "/api/v1/conversations/chat") return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Fixture thread is unavailable." } } });
    if (url.pathname === apiPath[area]) {
      state.reads++; const captured = actor; if (initial.hold && !held) { held = true; await wait; }
      if (state.failed) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Workload data temporarily unavailable." } } });
      return ok(state.empty ? area === "queue" ? [] : {} : data(captured));
    }
    if (url.pathname === "/api/v1/leads/lead" && request.method() === "PATCH") {
      state.writes.push(request.postDataJSON()); state.patchArrived = true; if (holdPatch) await wait;
      return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Move failed. Retry explicitly." } } });
    }
    return ok(null);
  });
  return { state, switchActor: async () => { actor = "next-agent"; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
for (const area of ["queue", "leads"] as const) {
  test(`${area} distinguishes loading from a verified empty workload`, async ({ page, baseURL }) => {
    const f = await fixture(page, new URL(baseURL!).origin, area, { hold: true, empty: true }); await page.goto(uiPath[area]);
    await expect(page.getByRole("status").filter({ hasText: area === "queue" ? "Loading your queue" : "Loading your leads" })).toBeVisible();
    await expect(page.getByText(area === "queue" ? "No open chats in the loaded queue." : "No leads", { exact: true })).toHaveCount(0);
    if (area === "queue") await expect(page.getByRole("region", { name: "Recent queue counts" })).toContainText("—");
    f.state.release(); await expect(page.getByText(area === "queue" ? "No open chats in the loaded queue." : "No leads", { exact: true }).first()).toBeVisible(); expect(f.state.writes).toEqual([]);
  });
  test(`${area} exposes failed reads and recovers with its own Retry control`, async ({ page, baseURL }) => {
    const f = await fixture(page, new URL(baseURL!).origin, area, { failed: true }); await page.goto(uiPath[area]);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Workload data temporarily unavailable.");
    await expect(page.getByText(area === "queue" ? "No open chats in the loaded queue." : "No leads", { exact: true })).toHaveCount(0);
    f.state.failed = false; await page.getByRole("button", { name: area === "queue" ? "Retry queue" : "Retry leads", exact: true }).click();
    await expect(page.getByText(area === "queue" ? "Earlier customer" : "Earlier lead", { exact: true })).toBeVisible(); await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0); expect(f.state.reads).toBe(2); expect(f.state.writes).toEqual([]);
  });
  test(`${area} cannot restore a previous agent's pending read after replacement`, async ({ page, baseURL }) => {
    const f = await fixture(page, new URL(baseURL!).origin, area, { hold: true }); await page.goto(uiPath[area]); await expect.poll(() => f.state.reads).toBe(1);
    await f.switchActor(); await expect(page.getByText(area === "queue" ? "Current customer" : "Current lead", { exact: true })).toBeVisible(); f.state.release();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByText(area === "queue" ? "Earlier customer" : "Earlier lead", { exact: true })).toHaveCount(0); expect(f.state.writes).toEqual([]);
  });
}
for (const channel of ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"]) test(`Queue opens the selected ${channel} conversation in the Agent Inbox`, async ({ page, baseURL }) => {
  const f = await fixture(page, new URL(baseURL!).origin, "queue", { channel }); await page.goto("/agent/home");
  const row = page.getByRole("link").filter({ has: page.getByText("Earlier customer", { exact: true }) });
  await expect(row).toHaveAttribute("href", `/agent/inbox?conversation=chat&channel=${channel}`);
  if (channel === "TELEGRAM") await expect(row).toContainText("Telegram");
  const request = page.waitForRequest(value => new URL(value.url()).pathname === "/api/v1/conversations/chat");
  await row.click(); await request; await expect(page).toHaveURL(new RegExp(`/agent/inbox\\?conversation=chat&channel=${channel}$`)); expect(f.state.writes).toEqual([]);
});
test("a capped Queue describes only its loaded sample and never promises a globally clear Inbox", async ({ page, baseURL }) => {
  const f = await fixture(page, new URL(baseURL!).origin, "queue", { cappedClosed: true }); await page.goto("/agent/home");
  await expect(page.getByRole("note")).toContainText("Showing the 100 most recent assigned chats. More chats may be available in Inbox.");
  await expect(page.getByText("No open chats in the loaded queue.", { exact: true })).toBeVisible(); await expect(page.getByText(/all caught up/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Recent queue counts" })).toContainText("0"); expect(f.state.writes).toEqual([]);
});
function contrast(a: number[], b: number[]) {
  const l = (c: number[]) => c.slice(0, 3).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  return (Math.max(l(a), l(b)) + .05) / (Math.min(l(a), l(b)) + .05);
}
for (const theme of ["light", "dark"] as const) test(`empty lead columns remain readable on a ${theme} mobile screen`, async ({ page, baseURL }) => {
  await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme); await page.emulateMedia({ colorScheme: theme }); await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, new URL(baseURL!).origin, "leads", { empty: true }); await page.goto("/agent/leads"); await expect(page.getByText("No leads", { exact: true })).toHaveCount(7);
  for (const element of [page.getByRole("heading", { name: "New", exact: true }), page.getByText("No leads", { exact: true }).first()]) {
    const colors = await element.evaluate(node => {
      const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number); let composite = [0, 0, 0, 0];
      for (let current: Element | null = node; current && composite[3] < 1; current = current.parentElement) {
        const c = rgb(getComputedStyle(current).backgroundColor), alpha = c[3] ?? 1, next = composite[3] + alpha * (1 - composite[3]);
        if (next) composite = [...composite.slice(0, 3).map((v, i) => (v * composite[3] + c[i] * alpha * (1 - composite[3])) / next), next];
      }
      return { fg: rgb(getComputedStyle(node).color), bg: composite.slice(0, 3) };
    });
    expect(contrast(colors.fg, colors.bg)).toBeGreaterThanOrEqual(4.5);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test("failed lead moves restore selection and block overlapping moves", async ({ page, baseURL }) => {
  const f = await fixture(page, new URL(baseURL!).origin, "leads"); await page.goto("/agent/leads"); const move = page.getByRole("combobox", { name: "Move Earlier lead", exact: true });
  await expect(move).toHaveValue("NEW"); f.state.holdPatch(); await move.selectOption("QUALIFIED"); await expect.poll(() => f.state.patchArrived).toBe(true);
  await expect(move).toBeDisabled(); expect(f.state.writes).toEqual([{ status: "QUALIFIED" }]); f.state.release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Move failed. Retry explicitly."); await expect(move).toHaveValue("NEW"); await expect(move).toBeEnabled();
});
