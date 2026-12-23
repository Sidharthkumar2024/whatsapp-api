import { expect, test, type Locator, type Page } from "@playwright/test";
import type { CallingPolicyConfig, CallingPolicyView } from "@nexaflow/shared";

test.setTimeout(60_000);

async function fixture(page: Page, baseURL: string | undefined, options: { theme?: "light" | "dark"; restricted?: boolean; policyFailure?: boolean; browserEnabled?: boolean } = {}) {
  const origin = new URL(baseURL!).origin;
  const state = { calls: [] as Record<string, unknown>[], reads: [] as string[], writes: [] as { path: string; body: unknown }[], metaEnabled: false, policyFailure: options.policyFailure ?? false };
  const config: CallingPolicyConfig = { mode: "ANYTIME", timezone: "UTC", weekly: [], closedDates: [], iconVisible: true, routing: "EVERYONE", teamId: null, agentIds: [], unattended: "RING" };
  const policy: CallingPolicyView = { version: 0, config, activeConfig: null, syncState: "DRAFT", meta: null, metaCheckedAt: null, ringMyPanel: true, teams: [], members: [], businessHours: { enabled: false, timezone: "UTC", supported: false, reason: "No business hours configured", weekly: [], closedDates: [] } };
  await page.addInitScript(theme => {
    localStorage.setItem("nx_access", `head.${btoa(JSON.stringify({ userId: "owner", tenantId: "business", role: "BUSINESS_ADMIN", exp: Math.floor(Date.now() / 1000) + 3600 }))}.fixture`);
    localStorage.setItem("nx-theme", theme);
  }, options.theme ?? "light");
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const send = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const fail = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { message } } });
    if (request.method() === "GET") state.reads.push(path);
    if (request.method() !== "GET") state.writes.push({ path, body: request.postData() ? request.postDataJSON() : null });
    if (path === "/api/v1/auth/me") return send({ user: { id: "owner", tenantId: "business", role: "BUSINESS_ADMIN", name: "Workspace Owner", email: "owner@example.test" }, features: { channelWhatsApp: true }, ...(options.restricted ? { access: { permissions: ["conversation:read", "conversation:reply", "whatsapp_call:answer"] } } : {}) });
    if (path === "/api/v1/channel-availability") return send({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false } });
    if (path === "/api/v1/whatsapp/numbers/n1/overview") return send({ number: { id: "n1", tenantId: "business", wabaId: "123", phoneNumberId: "456", label: "Sales", displayPhoneNumber: "+919876543210", status: "ACTIVE", isPrimary: true }, health: { status: "unavailable" }, events: [], last30Days: { sent: 0, failed: 0, openChats: 0 } });
    if (path.endsWith("/read-receipts")) return send({ readReceiptsOnOpen: false, readReceiptsOnArrival: false, typingIndicatorEnabled: false });
    if (path === "/api/v1/whatsapp-calls/discovery") return send({ enabled: options.browserEnabled !== false, iceServers: [] });
    if (path === "/api/v1/whatsapp-calls") return send({ numbers: [{ id: "n1", label: "Sales", phone: "+919876543210", ringEnabled: true }], calls: state.calls });
    if (path.endsWith("/panel-presence")) return send({ known: true });
    if (path === "/api/v1/whatsapp-calls/numbers/n1/policy") {
      if (state.policyFailure) { state.policyFailure = false; return fail("Saved calling policy unavailable"); }
      return send(policy);
    }
    if (path === "/api/v1/whatsapp/numbers/n1/calling") {
      if (request.method() === "PUT") state.metaEnabled = request.postDataJSON().enabled;
      return send({ enabled: state.metaEnabled });
    }
    if (path.endsWith("/unread-count")) return send({ count: 0 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this calling presentation fixture." } } });
  });
  await page.goto("/whatsapp-numbers/n1?tab=calling");
  await expect(page.getByRole("heading", { name: "WhatsApp Calling · Beta", exact: true })).toBeVisible();
  if (options.browserEnabled !== false) await expect(page.getByRole("button", { name: "Open WhatsApp calls", exact: true })).toBeVisible();
  return state;
}

const incoming = { id: "incoming", numberId: "n1", caller: "Local caller", status: "RINGING", claimedByMe: false, answerAvailable: true, ringForMe: true, createdAt: "2026-11-28T10:00:00Z", connectedAt: null, endedAt: null, durationSeconds: null, expiresAt: "2099-01-01T00:00:00Z", endReason: null };

test("custom-role members retain call history but cannot open admin policy or Meta configuration", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, { restricted: true });
  await expect(page.getByText(/Changing calling settings requires WhatsApp configuration/)).toBeVisible();
  const card = page.getByRole("region", { name: "WhatsApp Calling · Beta", exact: true });
  await expect(card.getByRole("button", { name: "Check calling status", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Open WhatsApp calls", exact: true }).click();
  const panel = page.getByRole("region", { name: "WhatsApp calls", exact: true });
  await expect(panel.getByRole("checkbox", { name: "Ring my panel for Sales", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Calling settings", exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("nexaflow:open-calling-settings", { detail: { numberId: "n1" } })));
  await expect(page.getByRole("dialog", { name: "Calling settings", exact: true })).toHaveCount(0);
  expect(state.reads.filter(path => path.endsWith("/policy") || path.endsWith("/n1/calling"))).toEqual([]);
});

test("settings load failures offer read-only retry instead of an indefinite loading state", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, { policyFailure: true });
  await page.getByRole("button", { name: "Open WhatsApp calls", exact: true }).click();
  await page.getByRole("button", { name: "Calling settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Calling settings", exact: true });
  await expect(dialog.getByRole("alert")).toHaveText("Saved calling policy unavailable");
  await expect(dialog.getByText("Loading calling settings…", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Retry loading settings", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Number readiness", exact: true })).toBeVisible();
  await expect(dialog.getByText("Draft policy", { exact: true })).toBeVisible();
  expect(state.reads.filter(path => path.endsWith("/policy"))).toHaveLength(2);
  expect(state.writes.filter(write => !write.path.endsWith("/panel-presence"))).toEqual([]);
});

test("number readiness keeps Meta enablement separate from browser activation and changes it only on explicit click", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, { browserEnabled: false });
  const card = page.getByRole("region", { name: "WhatsApp Calling · Beta", exact: true });
  await expect(card.getByText("Not activated for this session", { exact: true })).toBeVisible();
  await expect(card.getByText("Not checked", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Enable calling", exact: true })).toHaveCount(0);
  await card.getByRole("button", { name: "Check calling status", exact: true }).click();
  await expect(card.getByText("Disabled", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
  await card.getByRole("button", { name: "Enable calling", exact: true }).click();
  await expect(card.getByText("Enabled", { exact: true })).toBeVisible();
  await expect(card.getByText("Not activated for this session", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: "/api/v1/whatsapp/numbers/n1/calling", body: { enabled: true } }]);
  await expect(page.getByRole("button", { name: "Open WhatsApp calls", exact: true })).toHaveCount(0);
});

test("call history exposes pending states and a truthful filtered empty result", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL);
  state.calls = [{ ...incoming, id: "pending", status: "ENDING", answerAvailable: false, claimedByMe: true }, { ...incoming, id: "claimed", status: "PRE_ACCEPTED", answerAvailable: false }];
  await page.getByRole("button", { name: "Open WhatsApp calls", exact: true }).click();
  const panel = page.getByRole("region", { name: "WhatsApp calls", exact: true });
  await panel.getByRole("button", { name: "Refresh WhatsApp calls", exact: true }).click();
  await panel.getByLabel("Call status", { exact: true }).selectOption("ENDING");
  await expect(panel.locator("article").getByText("End confirmation pending", { exact: true })).toBeVisible();
  await expect(panel.getByText("1 call in this view", { exact: true })).toBeVisible();
  await panel.getByLabel("Call status", { exact: true }).selectOption("FAILED");
  await expect(panel.getByText("No calls match these filters.", { exact: true })).toBeVisible();
  await expect(panel.getByText("No incoming calls yet.", { exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "Clear call filters", exact: true }).click();
  await expect(panel.getByText("2 calls in this view", { exact: true })).toBeVisible();
});

async function foreground(control: Locator) {
  return control.evaluate(element => { const style = getComputedStyle(element); return (style.color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number); });
}

for (const theme of ["light", "dark"] as const) {
  test(`call panel close and Escape preserve incoming call controls with semantic colors in ${theme}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = await fixture(page, baseURL, { theme });
    state.calls = [incoming];
    await page.getByRole("button", { name: "Open WhatsApp calls", exact: true }).click();
    const panel = page.getByRole("region", { name: "WhatsApp calls", exact: true });
    await expect(panel.getByRole("heading", { name: "WhatsApp calls", exact: true })).toBeFocused();
    await panel.getByRole("button", { name: "Refresh WhatsApp calls", exact: true }).click();
    const decline = panel.getByRole("button", { name: "Decline", exact: true });
    await expect(decline).toBeVisible();
    const [red, green] = await foreground(decline); expect(red).toBeGreaterThan(green * 1.3);
    const close = panel.getByRole("button", { name: "Close calls panel", exact: true });
    const [closeRed, closeGreen] = await foreground(close); expect(closeRed).toBeLessThanOrEqual(closeGreen * 1.3);
    await close.click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open WhatsApp calls", exact: true })).toBeFocused();
    await page.waitForTimeout(1200); // A pending incoming call must not undo explicit dismissal on the one-second clock.
    await expect(panel).toHaveCount(0);
    await page.getByRole("button", { name: "Open WhatsApp calls", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Answer", exact: true })).toBeVisible();
    await panel.getByRole("heading", { name: "WhatsApp calls", exact: true }).press("Escape");
    await expect(panel).toHaveCount(0);
    expect(state.writes.filter(write => /\/(claim|accept|pre-accept|end)$/.test(write.path))).toEqual([]);
    await page.getByRole("button", { name: "Open WhatsApp calls", exact: true }).click();
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await panel.screenshot({ path: test.info().outputPath(`whatsapp-call-panel-${theme}.png`), animations: "disabled" });
  });
}
