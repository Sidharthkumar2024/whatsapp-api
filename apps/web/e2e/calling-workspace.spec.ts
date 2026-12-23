import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";

test.setTimeout(60_000);
test.use({ timezoneId: "Asia/Kolkata" });

const record = (id: string, patch: Record<string, unknown> = {}) => ({
  id, direction: "OUTBOUND", status: "COMPLETED", fromNumber: "+14155550001", toNumber: "+919876543210",
  durationLabel: "1:25", aiSummary: "Saved call details", transcript: null, startedAt: "2026-11-27T12:00:00.000Z",
  provider: "TWILIO", providerCallId: `CA-${id}`, providerError: null, ...patch,
});

async function fixture(page: Page, baseURL: string | undefined, theme: "light" | "dark" = "light") {
  if (!baseURL) throw new Error("Calling fixture needs a base URL.");
  const origin = new URL(baseURL).origin;
  const state = {
    calls: [record("ringing", { status: "RINGING" }), record("completed", { toNumber: "+919999999999", aiSummary: "=SUM(1,2)" }), record("manual", { provider: null, providerCallId: null, status: "IN_PROGRESS", direction: "INBOUND" })],
    failCalls: false,
    requests: [] as { method: string; path: string; body: unknown }[],
  };
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "calling-fixture-access"); localStorage.setItem("nx-theme", theme); }, theme);
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const fail = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { message } } });
    state.requests.push({ method: request.method(), path, body: request.postData() ? request.postDataJSON() : null });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "calling-user", tenantId: "calling-tenant", role: "BUSINESS_ADMIN", name: "Calling owner", email: "owner@example.test" } });
    if (path === "/api/v1/channel-availability") return ok({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    if (path === "/api/v1/conversations/unread-count" || path === "/api/v1/notifications/unread-count") return ok({ count: 0 });
    if (path === "/api/v1/calling/calls" && request.method() === "GET") return state.failCalls ? fail("Call provider snapshot unavailable") : ok(state.calls);
    if (path === "/api/v1/calling/numbers") return ok([{ id: "voice-number", phoneNumber: "+14155550001", label: "Sales", capabilities: ["voice"], status: "ACTIVE", provider: "TWILIO", hasCredential: true }]);
    if (path === "/api/v1/calling/flows") return ok([{ id: "ivr-one", name: "Saved IVR", description: null, isActive: true, assistantId: null, nodeCount: 3 }]);
    if (path === "/api/v1/calling/text-back-config") return ok(request.method() === "PUT" ? request.postDataJSON() : { enabled: true, message: "Saved missed call reply", cooldownMinutes: 60 });
    if (path === "/api/v1/calling/calls/ringing/cancel") { state.calls = state.calls.map(call => call.id === "ringing" ? { ...call, status: "CANCELLED" } : call); return ok({ cancelled: true }); }
    if (path === "/api/v1/calling/calls/place") return ok(record("new-call", { status: "QUEUED" }));
    if (path === "/api/v1/calling/calls" && request.method() === "POST") return ok(record("manual-added", request.postDataJSON()));
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this calling fixture." } } });
  });
  return state;
}

test("live monitor uses only provider calls, refreshes its snapshot and cancels through the existing endpoint", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  await page.goto("/calling");
  const panel = page.getByRole("tabpanel", { name: "Live Monitor", exact: true });
  await expect(panel.getByRole("cell", { name: "RINGING", exact: true })).toBeVisible();
  await expect(panel.getByRole("cell", { name: "Manual log", exact: true })).toHaveCount(0);
  await expect(panel.getByText("Active calls", { exact: true }).locator("..")).toContainText("1");
  await expect(panel.getByText(/Automated dialling campaigns.*not available/)).toBeVisible();
  const initialGets = state.requests.filter(request => request.path === "/api/v1/calling/calls").length;
  await page.getByRole("button", { name: "Refresh calls", exact: true }).click();
  await expect.poll(() => state.requests.filter(request => request.path === "/api/v1/calling/calls").length).toBeGreaterThan(initialGets);
  expect(state.requests.filter(request => request.method !== "GET")).toEqual([]);
  await panel.getByRole("button", { name: "Cancel call to +919876543210", exact: true }).click();
  await expect(panel.getByText("No active Twilio calls in the latest snapshot.")).toBeVisible();
  expect(state.requests.filter(request => request.method === "POST").map(request => request.path)).toEqual(["/api/v1/calling/calls/ringing/cancel"]);
});

test("call logs combine local date, status, direction and text filters and export only those rows safely", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  state.calls.push(record("next-local-day", { toNumber: "+919999999999", startedAt: "2026-11-27T20:00:00.000Z" }));
  await page.goto("/calling");
  await page.getByRole("tab", { name: "Call Logs", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Call Logs", exact: true });
  await panel.getByLabel("Call status", { exact: true }).selectOption("COMPLETED");
  await panel.getByLabel("Call direction", { exact: true }).selectOption("OUTBOUND");
  await panel.getByLabel("From date", { exact: true }).fill("2026-11-27");
  await panel.getByLabel("To date", { exact: true }).fill("2026-11-27");
  await panel.getByLabel("Search calls", { exact: true }).fill("9999999999");
  await expect(panel.getByText("1 matching call · Page 1 of 1")).toBeVisible();
  await panel.getByText("View recorded details", { exact: true }).click();
  await expect(panel.getByText("=SUM(1,2)", { exact: true })).toBeVisible();
  await expect(panel.getByText(/they are not an AI analysis/)).toBeVisible();
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export filtered CSV", exact: true }).click();
  const path = await (await download).path();
  expect(path).toBeTruthy();
  const csv = await readFile(path!, "utf8");
  expect(csv).toContain('"\'=SUM(1,2)"');
  expect(csv).toContain("CA-completed");
  expect(csv).not.toContain("CA-ringing");
  await panel.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(panel.getByText("4 matching calls · Page 1 of 1")).toBeVisible();
  await panel.getByLabel("From date", { exact: true }).fill("2026-11-28");
  await panel.getByLabel("To date", { exact: true }).fill("2026-11-27");
  await expect(panel.getByRole("alert")).toHaveText("From date must be on or before To date.");
  await expect(panel.getByRole("button", { name: "Export filtered CSV" })).toBeDisabled();
});

test("refresh errors retain the last snapshot and never become a false empty result", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  state.failCalls = true;
  await page.goto("/calling");
  await expect(page.getByRole("alert").filter({ hasText: "Call provider snapshot unavailable" })).toBeVisible();
  await expect(page.getByText("No active Twilio calls in the latest snapshot.")).toHaveCount(0);
  await expect(page.getByText("Active calls", { exact: true }).locator("..")).toContainText("—");
  state.failCalls = false;
  await page.getByRole("button", { name: "Refresh calls", exact: true }).click();
  await expect(page.getByRole("cell", { name: "RINGING", exact: true })).toBeVisible();
  state.failCalls = true;
  await page.getByRole("button", { name: "Refresh calls", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The previous snapshot is still shown." })).toBeVisible();
  await expect(page.getByRole("cell", { name: "RINGING", exact: true })).toBeVisible();
});

test("saved provider settings, manual logging and explicit agent-first placement remain available", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  await page.goto("/calling");
  await expect(page.getByLabel("Calling number", { exact: true })).toBeVisible();
  await page.getByLabel("Calling number", { exact: true }).selectOption("voice-number");
  await page.getByLabel("Agent phone", { exact: true }).fill("+919111111111");
  await page.getByLabel("Customer phone", { exact: true }).fill("+919222222222");
  await page.getByRole("button", { name: "Call agent & bridge customer", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Twilio is ringing the agent" })).toBeVisible();
  expect(state.requests.find(request => request.path.endsWith("/calls/place"))?.body).toMatchObject({ numberId: "voice-number", agentNumber: "+919111111111", toNumber: "+919222222222", idempotencyKey: expect.any(String) });
  await page.getByRole("tab", { name: "Provider setup", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect Twilio Voice", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Saved missed call reply");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Updated saved reply");
  await page.getByRole("button", { name: "Refresh calls", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Updated saved reply");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.requests.find(request => request.path.endsWith("/text-back-config") && request.method === "PUT")?.body).toMatchObject({ enabled: true, message: "Updated saved reply", cooldownMinutes: 60 });
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveAttribute("href", "/calling/flows/ivr-one");
  await page.getByRole("tab", { name: "Call Logs", exact: true }).click();
  await page.getByText("Add a manual call record", { exact: true }).click();
  const manual = page.locator("details").filter({ has: page.getByText("Add a manual call record", { exact: true }) });
  await manual.getByLabel("From", { exact: true }).fill("+919111111111");
  await manual.getByLabel("To", { exact: true }).fill("+919333333333");
  await manual.getByRole("button", { name: "Log call", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Call logged." })).toBeVisible();
  expect(state.requests.find(request => request.method === "POST" && request.path === "/api/v1/calling/calls")?.body).toMatchObject({ fromNumber: "+919111111111", toNumber: "+919333333333", direction: "OUTBOUND", durationSeconds: 0 });
});

test("call log pagination remains within the API snapshot and filters reset the current page", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  state.calls = Array.from({ length: 25 }, (_, index) => record(`entry-${index}`, { toNumber: `+9190000000${String(index).padStart(2, "0")}`, status: index === 24 ? "VOICEMAIL" : "COMPLETED" }));
  await page.goto("/calling");
  await page.getByRole("tab", { name: "Call Logs", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Call Logs", exact: true });
  await expect(panel.getByText("25 matching calls · Page 1 of 2")).toBeVisible();
  await expect(panel.locator("tbody > tr")).toHaveCount(20);
  await panel.getByRole("button", { name: "Next", exact: true }).click();
  await expect(panel.locator("tbody > tr")).toHaveCount(5);
  await panel.getByLabel("Call status", { exact: true }).selectOption("VOICEMAIL");
  await expect(panel.getByText("1 matching call · Page 1 of 1")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Previous", exact: true })).toBeDisabled();
});

test("account changes invalidate the old call snapshot and its export and mutation controls", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  const replacement = await holdReplacementAccount(page, baseURL!);
  await page.goto("/calling");
  await expect(page.getByRole("cell", { name: "RINGING", exact: true })).toBeVisible();
  const reads = state.requests.filter(request => request.path.startsWith("/api/v1/calling/")).length;
  await page.evaluate(token => { localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, replacement.token);
  await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
  await expect(page.getByRole("tab", { name: "Call Logs", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh calls", exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "RINGING", exact: true })).toHaveCount(0);
  expect(state.requests.filter(request => request.path.startsWith("/api/v1/calling/")).length).toBe(reads);
  expect(state.requests.filter(request => request.method !== "GET")).toEqual([]);
  expect(replacement.state.resourceRequests).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`calling controls support keyboard tabs, mobile layout and readable hover in ${theme}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/calling");
    const tab = page.getByRole("tab", { name: "Live Monitor", exact: true });
    await tab.focus(); await tab.press("ArrowRight");
    const logs = page.getByRole("tab", { name: "Call Logs", exact: true });
    await expect(logs).toBeFocused(); await expect(logs).toHaveAttribute("aria-selected", "true");
    for (const button of [logs, page.getByRole("button", { name: "Refresh calls", exact: true })]) {
      await button.hover();
      const contrast = () => button.evaluate(element => {
        const style = getComputedStyle(element);
        const luminance = (color: string) => { const channels = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(value => { const n = value / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722; };
        const values = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => a - b);
        return (values[1] + .05) / (values[0] + .05);
      });
      await expect.poll(contrast).toBeGreaterThanOrEqual(4.5);
    }
    const status = page.getByLabel("Call status", { exact: true });
    const arrow = await status.evaluate(element => { const style = getComputedStyle(element); return { image: style.backgroundImage, repeat: style.backgroundRepeat, padding: parseFloat(style.paddingInlineEnd) }; });
    expect(arrow.image).not.toBe("none"); expect(arrow.repeat).toBe("no-repeat"); expect(arrow.padding).toBeGreaterThanOrEqual(32);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await logs.press("End"); await expect(page.getByRole("tab", { name: "Provider setup" })).toBeFocused();
    await page.screenshot({ path: `/private/tmp/nexa-calling-${theme}.png`, fullPage: false });
  });
}
