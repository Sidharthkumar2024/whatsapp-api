import { expect, test, type Page } from "@playwright/test";
import type { WhatsAppAdSetup, WhatsAppAdsOptions } from "../src/lib/whatsappAds";

const primary = { id: "number-a", phoneNumberId: "100000000000001", label: "Sales line", displayPhoneNumber: "+1 415 555 0123", isPrimary: true, status: "ACTIVE", available: true, reason: null, senderRevision: "a".repeat(64), testPhoneNumber: "14155550123" };
const extra = { ...primary, id: "number-b", phoneNumberId: "100000000000002", label: "Support line", isPrimary: false, senderRevision: "b".repeat(64), testPhoneNumber: "14155550124" };
const history = { ...primary, id: "number-old", phoneNumberId: "100000000000003", label: "Former line", isPrimary: false, status: "DISABLED", available: false, reason: "This number is disabled.", senderRevision: null, testPhoneNumber: null };
const initial: WhatsAppAdSetup = { id: "setup-a", phoneNumberId: primary.phoneNumberId, adName: "Spring enquiries", businessName: "Demo Studio", prefill: "Please tell me about the appointment options.", flowId: "published-flow", revision: 1, clientRequestKey: "11111111-1111-4111-8111-111111111111", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", numberAvailable: true, flowAvailable: true, warnings: [] };

async function fixture(page: Page, baseURL: string, overrides: Partial<WhatsAppAdsOptions> = {}, theme = "light") {
  const origin = new URL(baseURL).origin;
  const options: WhatsAppAdsOptions = { canManage: true, canCreateFlow: true, canExport: true, numbers: [primary, extra, history], flows: [{ id: "published-flow", name: "Published appointment chatbot" }], capabilities: { followUp: false, platformBreakdown: false, spend: false, attribution: "CONVERSATION_FIRST_SNAPSHOT" }, ...overrides };
  const replacementNumber = { ...primary, id: "replacement-number", phoneNumberId: "200000000000001", label: "Replacement line", senderRevision: "c".repeat(64) };
  const replacementOptions: WhatsAppAdsOptions = { ...options, numbers: [replacementNumber], flows: [] };
  const state = { options, rows: [{ ...initial }], writes: [] as Array<{ path: string; body: Record<string, unknown>; authorization: string | undefined }>, reportQueries: [] as URLSearchParams[], csvQueries: [] as URLSearchParams[], failSave: false, conflict: false, failDetail: false,
    delaySave: false, saveStarted: false, saveFinished: false, releaseSave: () => undefined as void, delayReport: false, reportStarted: false, reportFinished: false, releaseReport: () => undefined as void,
    delayList: false, listStarted: false, listFinished: false, releaseList: () => undefined as void,
    delayReplacementAuth: false, replacementAuthStarted: false, releaseReplacementAuth: () => undefined as void,
    delayReplacementOptions: false, replacementOptionsStarted: false, releaseReplacementOptions: () => undefined as void,
    oldIdRequestsAfterSwitch: [] as string[], replacementNumber };
  const saveGate = new Promise<void>(resolve => { state.releaseSave = resolve; }); const reportGate = new Promise<void>(resolve => { state.releaseReport = resolve; });
  const listGate = new Promise<void>(resolve => { state.releaseList = resolve; });
  const authGate = new Promise<void>(resolve => { state.releaseReplacementAuth = resolve; });
  const optionsGate = new Promise<void>(resolve => { state.releaseReplacementOptions = resolve; });
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "whatsapp-ads-owner-a"); localStorage.setItem("nx-theme", theme); }, theme);
  await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const b = request.headers().authorization === "Bearer whatsapp-ads-owner-b";
    const ok = (data: unknown, status = 200) => route.fulfill({ status, headers, json: { success: true, data } });
    const failure = (status: number, message: string) => route.fulfill({ status, headers, json: { success: false, error: { code: "FIXTURE_FAILURE", message } } });
    if (path === "/api/v1/auth/me") {
      if (b) { state.replacementAuthStarted = true; if (state.delayReplacementAuth) await authGate; }
      return ok({ user: { id: b ? "owner-b" : "owner-a", tenantId: b ? "workspace-b" : "workspace-a", role: "BUSINESS_ADMIN", name: b ? "Owner B" : "Owner A", email: b ? "b@example.test" : "a@example.test" }, access: null, features: { adsIntegration: true }, products: {} });
    }
    if (path === "/api/v1/whatsapp-ads/options") {
      if (b) { state.replacementOptionsStarted = true; if (state.delayReplacementOptions) await optionsGate; }
      return ok(b ? replacementOptions : options);
    }
    if (path === "/api/v1/whatsapp-ads/setups" && request.method() === "GET") {
      const snapshot = b ? [] : state.rows.map(row => ({ ...row }));
      if (state.delayList) { state.listStarted = true; await listGate; }
      return ok({ items: snapshot, nextCursor: null }).catch(() => undefined).finally(() => { state.listFinished = true; });
    }
    if (path.startsWith("/api/v1/whatsapp-ads/setups/") && request.method() === "GET") {
      if (b) { state.oldIdRequestsAfterSwitch.push(path); return failure(404, "This setup belongs to a different workspace."); }
      if (state.failDetail) { state.failDetail = false; return failure(503, "Saved setup read failed. Your draft is unchanged."); }
      return ok(state.rows.find(row => row.id === decodeURIComponent(path.split("/").at(-1)!)));
    }
    if ((path === "/api/v1/whatsapp-ads/setups" || path.startsWith("/api/v1/whatsapp-ads/setups/")) && request.method() !== "GET") {
      const body = request.postDataJSON() as Record<string, unknown>; state.writes.push({ path, body, authorization: request.headers().authorization });
      if (state.delaySave) { state.saveStarted = true; await saveGate; }
      if (state.failSave) { state.failSave = false; return failure(503, "Setup save failed. Your draft is unchanged."); }
      if (state.conflict) { state.conflict = false; return failure(409, "Another editor saved this setup. Reload before replacing it."); }
      const row = { ...initial, ...body, id: request.method() === "POST" ? "setup-created" : "setup-a", revision: request.method() === "POST" ? 1 : Number(body.expectedRevision) + 1, warnings: [], numberAvailable: true, flowAvailable: true, updatedAt: "2026-12-04T00:00:00.000Z" } as WhatsAppAdSetup;
      state.rows = [row, ...state.rows.filter(old => old.id !== row.id)]; return ok(row, request.method() === "POST" ? 201 : 200).catch(() => undefined).finally(() => { state.saveFinished = true; });
    }
    if (path === "/api/v1/whatsapp-ads/results") {
      const query = new URLSearchParams(url.search); state.reportQueries.push(query);
      if (state.delayReport && query.get("groupBy") === "DAY") { state.reportStarted = true; await reportGate; }
      const group = query.get("groupBy") ?? "AD";
      return ok({ from: query.get("from"), to: query.get("to"), timeZone: query.get("timeZone"), groupBy: group, attribution: "CONVERSATION_FIRST_SNAPSHOT", totalConversations: 4, totalUniqueContacts: 3,
        rows: [{ key: "report-row", label: group === "PLATFORM" ? "Unknown" : group === "DAY" ? "2026-11-01" : "Recorded spring ad", adSourceId: "ad-123", adHeadline: null, adSourceType: "ad", adSourceUrl: "https://www.facebook.com/ad/123", conversations: 4, uniqueContacts: 3, businessReplied: 2, latestCustomerResponse: 1, wonContacts: null, cost: null, firstSeen: "2026-11-01T00:00:00.000Z", lastSeen: "2026-11-01T01:00:00.000Z" }], capabilities: { platformBreakdown: false, spend: false, wonContacts: false }, note: "First-recorded conversation attribution only." }).catch(() => undefined).finally(() => { if (group === "DAY") state.reportFinished = true; });
    }
    if (path === "/api/v1/whatsapp-ads/results.csv") { state.csvQueries.push(new URLSearchParams(url.search)); return route.fulfill({ headers: { ...headers, "Content-Type": "text/csv" }, body: "Ad,Conversations\nRecorded spring ad,4\n" }); }
    if (request.method() !== "GET") state.writes.push({ path, body: {}, authorization: request.headers().authorization });
    return failure(404, "Outside the isolated WhatsApp ad fixture.");
  });
  return state;
}
const setupTab = (page: Page) => page.getByRole("tab", { name: "Setup", exact: true });
const setupRegion = (page: Page) => page.getByRole("region", { name: "WhatsApp ad setup", exact: true });

test("setup keeps failed-save content and reuses its request identity without a provider or chatbot write", async ({ page, baseURL, context }) => {
  const state = await fixture(page, baseURL!); state.failSave = true;
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await page.goto("/whatsapp-ads"); await setupTab(page).click(); const form = setupRegion(page);
  await form.getByLabel("Ad name (optional)", { exact: true }).fill("My original campaign setup");
  await form.getByLabel("Prefilled WhatsApp message", { exact: true }).fill("Hello & please send the details.");
  await form.getByRole("combobox", { name: "Chatbot choice", exact: true }).selectOption("published-flow"); expect(state.writes).toEqual([]);
  await page.getByRole("tab", { name: "How it works", exact: true }).click(); await setupTab(page).click();
  await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue("Hello & please send the details.");
  await form.getByRole("button", { name: "Save ad setup", exact: true }).click(); await expect(form.getByRole("alert")).toContainText("Setup save failed");
  await expect(form.getByLabel("Ad name (optional)", { exact: true })).toHaveValue("My original campaign setup");
  await form.getByRole("button", { name: "Save ad setup", exact: true }).click(); await expect(form.getByRole("status").filter({ hasText: "Ad setup saved" })).toBeVisible();
  expect(state.writes).toHaveLength(2); expect(state.writes[1].body).toEqual(state.writes[0].body);
  expect(state.writes[0].body).toMatchObject({ phoneNumberId: primary.phoneNumberId, senderRevision: primary.senderRevision, flowId: "published-flow", clientRequestKey: expect.stringMatching(/^[a-f0-9-]{36}$/) });
  await form.getByRole("button", { name: "Copy prefilled message", exact: true }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Hello & please send the details.");
  await expect(form.getByRole("link", { name: "Test on WhatsApp", exact: true })).toHaveAttribute("href", "https://wa.me/14155550123?text=Hello%20%26%20please%20send%20the%20details.");
  await expect(form.getByRole("link", { name: "Open Meta Ads Manager", exact: true })).toHaveAttribute("href", "https://adsmanager.facebook.com/adsmanager/");
  expect(state.writes.every(write => write.path.startsWith("/api/v1/whatsapp-ads/setups"))).toBe(true);
});

test("saved setup reloads, conflicts retain edits, and confirmed refresh replaces only after consent", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/whatsapp-ads#setup"); const form = setupRegion(page);
  await form.getByRole("combobox", { name: "Saved ad setup", exact: true }).selectOption("setup-a");
  await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue(initial.prefill);
  await form.getByLabel("Prefilled WhatsApp message", { exact: true }).fill("Keep this unsaved edit."); state.conflict = true;
  await form.getByRole("button", { name: "Save ad setup", exact: true }).click(); await expect(form.getByRole("alert")).toContainText("Another editor");
  expect(state.writes[0].body.expectedRevision).toBe(1); await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue("Keep this unsaved edit.");
  page.once("dialog", dialog => dialog.dismiss()); await form.getByRole("button", { name: "Reload saved setup", exact: true }).click();
  await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue("Keep this unsaved edit.");
  state.rows[0] = { ...initial, prefill: "Other editor saved this.", revision: 2 };
  page.once("dialog", dialog => dialog.accept()); await form.getByRole("button", { name: "Reload saved setup", exact: true }).click();
  await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue("Other editor saved this.");
});

test("an older saved-list response cannot remove a newly saved setup from the picker", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.delayList = true;
  await page.goto("/whatsapp-ads#setup"); const form = setupRegion(page); await expect.poll(() => state.listStarted).toBe(true);
  await form.getByLabel("Ad name (optional)", { exact: true }).fill("New setup wins"); await form.getByLabel("Prefilled WhatsApp message", { exact: true }).fill("Please keep this newly saved setup.");
  await form.getByRole("button", { name: "Save ad setup", exact: true }).click(); await expect(form.getByRole("status").filter({ hasText: "Ad setup saved" })).toBeVisible();
  state.releaseList(); await expect.poll(() => state.listFinished).toBe(true);
  await expect(form.getByRole("combobox", { name: "Saved ad setup", exact: true })).toHaveValue("setup-created"); await expect(form.getByRole("combobox", { name: "Saved ad setup", exact: true }).getByRole("option", { name: "New setup wins", exact: true })).toHaveCount(1);
});

test("unavailable saved choices require explicit removal and new chatbot is only a draft-workflow link", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.rows[0] = { ...initial, phoneNumberId: "unavailable-original-number", flowId: "deleted-flow", numberAvailable: false, flowAvailable: false, warnings: ["The saved WhatsApp number is no longer available."] };
  await page.goto("/whatsapp-ads#setup"); const form = setupRegion(page); await form.getByRole("combobox", { name: "Saved ad setup", exact: true }).selectOption("setup-a");
  await expect(form.getByText("The saved WhatsApp number is no longer available.", { exact: true })).toBeVisible(); await expect(form.getByRole("button", { name: "Save ad setup", exact: true })).toBeDisabled();
  await form.getByRole("combobox", { name: "WhatsApp number", exact: true }).selectOption(extra.phoneNumberId); await form.getByRole("combobox", { name: "Chatbot choice", exact: true }).selectOption("__new-draft");
  await expect(form.getByRole("link", { name: "Create a chatbot draft", exact: true })).toHaveAttribute("href", "/chatbot");
  await expect(form.getByRole("button", { name: "Save ad setup", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
  await form.getByRole("combobox", { name: "Chatbot choice", exact: true }).selectOption(""); await form.getByRole("button", { name: "Save ad setup", exact: true }).click();
  expect(state.writes[0].body).toMatchObject({ phoneNumberId: extra.phoneNumberId, senderRevision: extra.senderRevision, flowId: null });
});

test("saved detail failure and clipboard denial preserve the handoff draft", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("Clipboard denied"); } } }));
  await page.goto("/whatsapp-ads#setup"); const form = setupRegion(page); await form.getByLabel("Prefilled WhatsApp message", { exact: true }).fill("Do not replace my draft."); state.failDetail = true;
  page.once("dialog", dialog => dialog.accept()); await form.getByRole("combobox", { name: "Saved ad setup", exact: true }).selectOption("setup-a");
  await expect(form.getByRole("alert")).toContainText("Saved setup read failed"); await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue("Do not replace my draft.");
  await form.getByRole("button", { name: "Copy prefilled message", exact: true }).click(); await expect(form.getByRole("alert")).toContainText("Clipboard access is unavailable"); expect(state.writes).toEqual([]);
});

test("results apply exact date and number filters, export the displayed query and never guess placement or spend", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/whatsapp-ads#results"); const results = page.getByRole("region", { name: "WhatsApp ad results", exact: true });
  await expect(results.getByRole("table")).toContainText("Recorded spring ad");
  await results.getByLabel("From date", { exact: true }).fill("2026-11-01"); await results.getByLabel("Through date", { exact: true }).fill("2026-11-02");
  await results.getByRole("combobox", { name: "Report WhatsApp number", exact: true }).selectOption(history.id); await results.getByRole("combobox", { name: "Group results by", exact: true }).selectOption("PLATFORM");
  await expect(results.getByRole("button", { name: "Export displayed CSV", exact: true })).toBeDisabled(); await results.getByRole("button", { name: "Run report", exact: true }).click();
  await expect(results.getByRole("cell", { name: "Unknown", exact: true })).toBeVisible();
  const expected = await page.evaluate(() => ({ from: new Date("2026-11-01T00:00:00").toISOString(), to: new Date("2026-11-03T00:00:00").toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const query = state.reportQueries.at(-1)!; expect(Object.fromEntries(query)).toMatchObject({ ...expected, groupBy: "PLATFORM", wabaNumberId: history.id });
  const download = page.waitForEvent("download"); await results.getByRole("button", { name: "Export displayed CSV", exact: true }).click(); await download;
  expect(state.csvQueries.at(-1)!.toString()).toBe(query.toString()); await expect(results.getByRole("table").getByRole("row").nth(1)).toContainText("—"); expect(state.writes).toEqual([]);
});

test("read-only and masked options preserve history without publishing or revealing a telephone test", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { canManage: false, canCreateFlow: false, canExport: false, numbers: [{ ...primary, displayPhoneNumber: null, testPhoneNumber: null }, history] });
  await page.goto("/whatsapp-ads#setup"); const form = setupRegion(page); await form.getByRole("combobox", { name: "Saved ad setup", exact: true }).selectOption("setup-a");
  await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toBeDisabled(); await expect(form.getByRole("button", { name: "Save ad setup", exact: true })).toHaveCount(0);
  await expect(form.getByRole("link", { name: "Test on WhatsApp", exact: true })).toHaveCount(0); await expect(form.getByRole("button", { name: "Test on WhatsApp", exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Ad results", exact: true }).click(); const results = page.getByRole("region", { name: "WhatsApp ad results", exact: true });
  await expect(results.getByRole("table")).toBeVisible(); await expect(results.getByRole("button", { name: "Export displayed CSV", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
});

test("delayed old reports cannot replace a newer grouping", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/whatsapp-ads#results"); const results = page.getByRole("region", { name: "WhatsApp ad results", exact: true }); await expect(results.getByRole("table")).toBeVisible(); state.delayReport = true;
  await results.getByRole("combobox", { name: "Group results by", exact: true }).selectOption("DAY"); await results.getByRole("button", { name: "Run report", exact: true }).click(); await expect.poll(() => state.reportStarted).toBe(true);
  await results.getByRole("combobox", { name: "Group results by", exact: true }).selectOption("PLATFORM"); await results.getByRole("button", { name: "Run report", exact: true }).click(); await expect(results.getByRole("cell", { name: "Unknown", exact: true })).toBeVisible();
  state.releaseReport(); await expect.poll(() => state.reportFinished).toBe(true); await expect(results.getByRole("cell", { name: "2026-11-01", exact: true })).toHaveCount(0);
});

test("a pending setup response cannot apply accountA's saved data in accountB", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.delaySave = true; state.delayReplacementAuth = true; state.delayReplacementOptions = true;
  await page.goto("/whatsapp-ads#setup"); const form = setupRegion(page); await form.getByLabel("Ad name (optional)", { exact: true }).fill("Private old account draft"); await form.getByLabel("Prefilled WhatsApp message", { exact: true }).fill("Old account message");
  await form.getByRole("button", { name: "Save ad setup", exact: true }).click(); await expect.poll(() => state.saveStarted).toBe(true); await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toBeDisabled();
  await page.evaluate(() => { localStorage.setItem("nx_access", "whatsapp-ads-owner-b"); window.dispatchEvent(new StorageEvent("storage", { key: "nx_access", oldValue: "whatsapp-ads-owner-a", newValue: "whatsapp-ads-owner-b" })); });
  await expect.poll(() => state.replacementAuthStarted).toBe(true);
  await expect(form).toHaveCount(0); await expect(page.getByRole("button", { name: "Save ad setup", exact: true })).toHaveCount(0);
  state.releaseSave(); await expect.poll(() => state.saveFinished).toBe(true);
  await expect(form).toHaveCount(0); expect(state.oldIdRequestsAfterSwitch).toEqual([]);
  state.releaseReplacementAuth(); await expect.poll(() => state.replacementOptionsStarted).toBe(true);
  await expect(form).toHaveCount(0); expect(state.writes).toHaveLength(1);
  state.releaseReplacementOptions();
  await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).toHaveValue(""); await expect(form.getByLabel("Ad name (optional)", { exact: true })).toHaveValue("");
  await expect(form.getByRole("combobox", { name: "WhatsApp number", exact: true })).toHaveValue(state.replacementNumber.phoneNumberId);
  await expect(form.getByRole("combobox", { name: "WhatsApp number", exact: true }).getByRole("option", { name: /^Sales line/ })).toHaveCount(0);
  await expect(form.getByRole("combobox", { name: "Saved ad setup", exact: true }).getByRole("option")).toHaveText(["New setup"]);
  await expect(form.getByRole("button", { name: "Save ad setup", exact: true })).toBeDisabled();
  expect(state.oldIdRequestsAfterSwitch).toEqual([]);
  expect(state.writes).toHaveLength(1); expect(state.writes[0].authorization).toBe("Bearer whatsapp-ads-owner-a");
});

for (const theme of ["light", "dark"] as const) {
  test(`tabs, handoff form and results fit mobile with readable controls in ${theme}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, {}, theme); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/whatsapp-ads");
    const tabs = page.getByRole("tablist", { name: "WhatsApp ad tools", exact: true }); await tabs.getByRole("tab", { name: "How it works", exact: true }).focus(); await page.keyboard.press("ArrowRight"); await expect(setupTab(page)).toBeFocused(); await expect(setupTab(page)).toHaveAttribute("aria-selected", "true");
    const form = setupRegion(page); await form.getByRole("button", { name: /^Suggestion 1:/ }).click(); await expect(form.getByLabel("Prefilled WhatsApp message", { exact: true })).not.toHaveValue("");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("tab", { name: "Ad results", exact: true }).click(); const results = page.getByRole("region", { name: "WhatsApp ad results", exact: true }); await expect(results.getByRole("table")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const contrast = await results.getByRole("button", { name: "Run report", exact: true }).evaluate(element => {
      const ctx = document.createElement("canvas").getContext("2d")!; const rgb = (color: string) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (channels: number[]) => { const [r, g, b] = channels.map(value => { const v = value / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }; const style = getComputedStyle(element); const [a, b] = [lum(rgb(style.color)), lum(rgb(style.backgroundColor))].sort((a, b) => a - b); return (b + .05) / (a + .05);
    }); expect(contrast).toBeGreaterThanOrEqual(4.5);
    await page.getByRole("tab", { name: "Lead follow-up", exact: true }).click(); await expect(page.getByRole("heading", { name: "Lead follow-up is not enabled here", exact: true })).toBeVisible(); await expect(page.getByRole("checkbox")).toHaveCount(0);
  });
}
