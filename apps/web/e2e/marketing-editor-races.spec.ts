import { expect, test, type Page, type Route } from "@playwright/test";

const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
async function fixture(page: Page, baseURL: string, intercept?: (route: Route, path: string, headers: Record<string, string>) => Promise<boolean>) {
  const origin = new URL(baseURL).origin;
  const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  const writes: Array<{ path: string; body: unknown }> = []; let configReads = 0; let messageReads = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "marketing-editor-race-owner"));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url()); const path = url.pathname; const method = route.request().method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "marketing-race-fixture", role: "BUSINESS_ADMIN", name: "Marketing owner", email: "owner@example.test" }, access: null, features: {}, products: {} });
    if (intercept && await intercept(route, path, headers)) return;
    if (path === "/api/v1/segments") return ok([{ id: "segment-a", name: "Returning customers", matchCount: 2 }]);
    if (path === "/api/v1/email-marketing/readiness") return ok({ configured: true, transport: "PLATFORM_SMTP", senderPolicy: "PLATFORM", reason: null, deliveryVerified: false });
    if (path === "/api/v1/email-marketing/templates") return ok([{ id: "template-a", name: "Saved offer", subject: "Saved template subject", updatedAt: "2026-12-03T00:00:00Z" }]);
    if (path === "/api/v1/email-marketing/campaigns") return ok([]);
    if (path === "/api/v1/sms/config") { configReads += 1; return ok({ provider: "GENERIC", senderId: "SAVED", baseUrl: "https://gateway.example.test/send", enabled: true, hasApiKey: true, hasApiSecret: true }); }
    if (path === "/api/v1/sms/messages") { messageReads += 1; return ok([]); }
    if (path === "/api/v1/sms/templates") return ok([{ id: "sms-template-a", name: "Reminder", body: "Saved SMS reminder", updatedAt: "2026-12-03T00:00:00Z" }]);
    if (path === "/api/v1/sms/schedules" && method === "GET") return ok([]);
    if (path === "/api/v1/sms/schedules" && method === "POST") { writes.push({ path, body: route.request().postDataJSON() }); return ok({ scheduled: 1, skipped: 0 }); }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside the isolated editor race fixture." } } });
  });
  return { writes, configReads: () => configReads, messageReads: () => messageReads };
}

test("a delayed template load asks before replacing text typed after the request started", async ({ page, baseURL }) => {
  const gate = deferred(); let started = false; let prompts = 0;
  const state = await fixture(page, baseURL!, async (route, path, headers) => {
    if (path !== "/api/v1/email-marketing/templates/template-a") return false;
    started = true; await gate.promise;
    await route.fulfill({ headers, json: { success: true, data: { id: "template-a", name: "Saved offer", subject: "Saved template subject", body: "Saved template text", updatedAt: "2026-12-03T00:00:00Z" } } }); return true;
  });
  await page.goto("/email-marketing");
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name: "Use Saved offer in campaign", exact: true }).click(); await expect.poll(() => started).toBe(true);
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Compose", exact: true }).click();
  const campaign = page.getByRole("region", { name: "Compose campaign", exact: true });
  await campaign.getByRole("textbox", { name: "Subject", exact: true }).fill("Fresh subject typed during template loading");
  await campaign.getByRole("textbox", { name: "Message", exact: true }).fill("Fresh message must stay here.");
  page.once("dialog", async dialog => { prompts += 1; await dialog.dismiss(); }); gate.resolve();
  await expect.poll(() => prompts).toBe(1);
  await expect(campaign.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue("Fresh subject typed during template loading");
  await expect(campaign.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Fresh message must stay here."); expect(state.writes).toHaveLength(0);
});

for (const surface of ["campaign", "template"] as const) {
  test(`deleting an uploading image releases ${surface} preview/save and late upload cannot recreate it`, async ({ page, baseURL }) => {
    const upload = deferred(); let started = false; let finished = false;
    await fixture(page, baseURL!, async (route, path, headers) => {
      if (path !== "/api/v1/media/email-upload") return false;
      started = true; await upload.promise;
      await route.fulfill({ headers, json: { success: true, data: { url: "https://cdn.example.test/late-image.png", mimeType: "image/png" } } }).catch(() => undefined); finished = true; return true;
    });
    await page.goto("/email-marketing");
    if (surface === "template") { await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click(); await page.getByRole("button", { name: "New email template", exact: true }).click(); }
    const editor = surface === "template" ? page.getByRole("dialog", { name: "New email template", exact: true }) : page.getByRole("region", { name: "Compose campaign", exact: true });
    if (surface === "template") { await editor.getByRole("textbox", { name: "Template name", exact: true }).fill("Keep this template"); await editor.getByRole("textbox", { name: "Template subject", exact: true }).fill("Keep this subject"); }
    else { await editor.getByRole("textbox", { name: "Subject", exact: true }).fill("Keep this subject"); await editor.getByRole("combobox", { name: "Segment", exact: true }).selectOption("segment-a"); }
    await editor.getByRole("combobox", { name: surface === "template" ? "Template format" : "Campaign format", exact: true }).selectOption("VISUAL");
    await editor.getByRole("textbox", { name: "Block text 1", exact: true }).fill("Keep this email body.");
    await editor.getByRole("button", { name: "Add Image Card", exact: true }).click();
    await editor.getByRole("textbox", { name: "Image description 2", exact: true }).fill("Temporary replacement image");
    await editor.locator('input[type="file"]').setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1ioAAAAASUVORK5CYII=", "base64") });
    await expect.poll(() => started).toBe(true);
    const save = editor.getByRole("button", { name: surface === "template" ? "Save template" : "Save campaign draft", exact: true });
    await expect(save).toBeDisabled(); await expect(editor.getByRole("button", { name: "Preview email", exact: true })).toBeDisabled();
    await editor.getByRole("button", { name: "Delete Image Card 2", exact: true }).click();
    await expect(save).toBeEnabled(); await expect(editor.getByRole("button", { name: "Preview email", exact: true })).toBeEnabled();
    upload.resolve(); await expect.poll(() => finished).toBe(true);
    await expect(editor.getByRole("textbox", { name: "Image URL 2", exact: true })).toHaveCount(0);
    await expect(editor.getByRole("textbox", { name: "Block text 1", exact: true })).toHaveValue("Keep this email body.");
    await editor.getByRole("button", { name: "Preview email", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Email preview", exact: true })).toBeVisible();
    await expect(page.frameLocator('iframe[title="Rendered email preview"]').getByText("Keep this email body.", { exact: true })).toBeVisible();
  });
}

test("a pending test SMS locks drafts, configuration and template insertion without losing other unsent content", async ({ page, baseURL }) => {
  const gate = deferred(); let started = false;
  await fixture(page, baseURL!, async (route, path, headers) => {
    if (path !== "/api/v1/sms/send") return false;
    started = true; await gate.promise;
    await route.fulfill({ headers, json: { success: true, data: { id: "sms-a", to: "+919900000001", body: "Submitted test text", status: "SENT", segments: 1, error: null, createdAt: new Date().toISOString() } } }); return true;
  });
  await page.goto("/sms");
  await page.getByRole("button", { name: "Provider settings", exact: true }).click();
  const sender = page.getByPlaceholder("Sender ID (e.g. MYBRAND)"); await expect(sender).toHaveValue("SAVED"); await sender.fill("UNSAVED-CONFIG");
  await page.getByRole("button", { name: "Compose SMS", exact: true }).click();
  await page.getByPlaceholder("Recipient (e.g. +919876543210)").fill("+919900000001");
  const draft = page.getByRole("textbox", { name: "Test message", exact: true }); await draft.fill("Submitted test text");
  const other = page.getByRole("textbox", { name: "Broadcast message", exact: true }); await other.fill("Keep the other unsent broadcast draft.");
  await page.getByRole("button", { name: "Send SMS", exact: true }).click(); await expect.poll(() => started).toBe(true);
  for (const control of [draft, other, sender, page.getByPlaceholder("Recipient (e.g. +919876543210)"), page.getByRole("button", { name: "Use Reminder in test SMS", exact: true, includeHidden: true }), page.getByRole("button", { name: "Use Reminder in broadcast", exact: true, includeHidden: true })]) await expect(control).toBeDisabled();
  gate.resolve(); await expect(page.getByRole("status").filter({ hasText: "SMS accepted by the gateway." })).toBeVisible();
  await expect(draft).toHaveValue(""); await expect(other).toHaveValue("Keep the other unsent broadcast draft."); await expect(sender).toHaveValue("UNSAVED-CONFIG");
});

test("scheduling SMS refreshes recorded sends without overwriting unsaved gateway configuration or another draft", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/sms");
  await page.getByRole("button", { name: "Provider settings", exact: true }).click();
  const sender = page.getByPlaceholder("Sender ID (e.g. MYBRAND)"); await expect(sender).toHaveValue("SAVED"); await sender.fill("UNSAVED-CONFIG");
  await page.getByRole("button", { name: "Compose SMS", exact: true }).click();
  await page.getByRole("textbox", { name: "Test message", exact: true }).fill("Keep this separate test draft.");
  await page.getByRole("button", { name: "Templates & schedule", exact: true }).click();
  const schedule = page.getByRole("region", { name: "Schedule SMS", exact: true });
  await schedule.getByRole("textbox", { name: "Scheduled recipient", exact: true }).fill("+919900000001");
  await schedule.getByRole("textbox", { name: "Scheduled message", exact: true }).fill("Future scheduled text");
  await schedule.getByLabel("Send at (local time)", { exact: true }).fill("2099-12-25T10:30");
  const initialConfigReads = state.configReads(); const initialMessageReads = state.messageReads();
  await schedule.getByRole("button", { name: "Schedule SMS", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 SMS scheduled" })).toBeVisible();
  await expect.poll(() => state.messageReads()).toBeGreaterThan(initialMessageReads);
  await expect(sender).toHaveValue("UNSAVED-CONFIG");
  await page.getByRole("button", { name: "Compose SMS", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Test message", exact: true })).toHaveValue("Keep this separate test draft.");
  expect(state.configReads()).toBe(initialConfigReads); expect(state.writes).toHaveLength(1); expect(state.writes[0].body).toMatchObject({ body: "Future scheduled text", to: "+919900000001", clientRequestId: expect.any(String) });
});
