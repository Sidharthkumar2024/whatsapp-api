import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, role = "OWNER") {
  const state = { failReport: false, reads: [] as string[], writes: [] as Array<{ path: string; body: Record<string, unknown> }> };
  const settings = {
    webUrl: "https://workspace.example.test", apiUrl: "https://api.example.test", metaAppId: "sample-app", metaConfigId: "sample-config",
    hasMetaWebhookVerifyToken: true, hasMetaAppSecret: true,
    reviewRequest: { enabled: true, wabaId: "legacy-waba", phoneNumberId: "legacy-phone", hasAccessToken: true, templateIds: ["legacy-template"] },
    whatsappNotifications: { enabled: true, loginAlertTemplateId: "login-notice", inboundReplyTemplateId: null, reportReadyTemplateId: null, newCustomerTemplateId: null, appointmentBookedTemplateId: null, appointmentReminderTemplateId: null, shopifyOrderTemplateId: null, wooCommerceOrderTemplateId: null, shiprocketShipmentTemplateId: null },
    effective: { webUrl: "https://workspace.example.test", apiUrl: "https://api.example.test" },
  };
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => { localStorage.setItem("nx_access", "review-delivery-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "GET") state.reads.push(path);
    else state.writes.push({ path, body: request.postDataJSON() });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "review-operator", tenantId: "platform", name: "Review operator", email: "operator@example.test", role: "SUPER_ADMIN", platformRole: role } });
    if (path === "/api/v1/admin/review-requests") return state.failReport ? route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Delivery report unavailable" } } }) : ok({
      totals: { batches: 2, recipients: 12, sent: 10, delivered: 8, read: 5, failed: 2, refundedCredits: 700, scheduled: 0 }, costPerMessage: 40,
      tenants: [{ tenantId: "sample-shop", tenantName: "Sample shop", ownership: "PLATFORM_MANAGED", batches: 2, sent: 10, delivered: 8, read: 5, failed: 2, refundedCredits: 700 }],
    });
    if (path === "/api/v1/admin/platform-settings") return ok(settings);
    if (path === "/api/v1/templates") return ok([{ id: "login-notice", name: "login_notice", language: "en_US", status: "APPROVED", category: "UTILITY", bodyText: "Hi {{1}}, signed in at {{2}} from {{3}}." }]);
    if (path === "/api/v1/admin/platform-settings/whatsapp-overview") return ok({
      readiness: { status: "READY", missing: [], appIdConfigured: true, appSecretConfigured: true, embeddedSignupConfigured: true, webhookVerifyTokenConfigured: true, webhookHttpsReady: true },
      endpoints: { graphApiBase: "https://graph.example.test", webhookCallbackUrl: "https://api.example.test/webhook", customerSetupUrl: "https://workspace.example.test/whatsapp-settings" },
      permissions: [], workspaces: { total: 2, connected: 2, pending: 0, needsAttention: 0, tokenExpiring: 0, qualityAtRisk: 0 }, routing: { configured: 0, active: 0, openIncidents: 0 },
    });
    if (path === "/api/v1/admin/channel-availability") return ok({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true }, updatedAt: null });
    if (path === "/api/v1/admin/platform-settings/meta-credit-line") return ok({ businessPortfolioId: null, creditLineId: null });
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside review UI fixture." } } });
  });
  return { state, settings };
}

test("Admin review delivery shows retained totals and customer-owned Meta setup without sender or credit controls", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  const { state } = await fixture(page, baseURL!, "AUDITOR");
  await page.goto("/admin-review-requests", { waitUntil: "domcontentloaded" });
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Customer-owned Meta setup", exact: true })).toBeVisible();
  await expect(main.getByText(/pay WhatsApp message charges directly in Meta/)).toBeVisible();
  const table = main.getByRole("table", { name: "Review request delivery by customer", exact: true });
  await expect(table.getByRole("row", { name: "Sample shop 2 10 8 5 2", exact: true })).toBeVisible();
  await expect(main).not.toContainText(/credits|wallet|centrally controlled|platform managed/i);
  await expect(main.getByRole("link", { name: /Configure/ })).toHaveCount(0);
  const scroll = main.getByRole("region", { name: "Customer review delivery table", exact: true });
  await scroll.focus(); await page.keyboard.press("ArrowRight");
  await expect.poll(() => scroll.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await main.getByRole("button", { name: "Refresh review delivery", exact: true }).click();
  await expect.poll(() => state.reads.filter(path => path === "/api/v1/admin/review-requests").length).toBe(2);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await testInfo.attach("customer-review-delivery", { body: await page.screenshot({ fullPage: true, path: testInfo.outputPath("customer-review-delivery.png") }), contentType: "image/png" });
  expect(state.writes).toEqual([]);
});

test("Admin review report retries failed reads without pretending that missing data is zero", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!);
  state.failReport = true;
  await page.goto("/admin-review-requests", { waitUntil: "domcontentloaded" });
  const main = page.getByRole("main");
  await expect(main.getByRole("alert")).toContainText("Delivery report unavailable");
  await expect(main.getByText("—", { exact: true })).toHaveCount(6);
  state.failReport = false;
  await main.getByRole("button", { name: "Retry delivery report", exact: true }).click();
  await expect(main.getByRole("rowheader", { name: "Sample shop", exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("Platform settings keep app and notification settings while omitting legacy review fields and action", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!);
  await page.goto("/platform-settings", { waitUntil: "domcontentloaded" });
  const main = page.getByRole("main");
  const webUrl = main.getByRole("textbox", { name: "Web URL (frontend)", exact: true });
  await expect(webUrl).toHaveValue("https://workspace.example.test");
  await expect(main.getByText("Ask for Reviews — platform sender", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("textbox", { name: /WABA ID|Permanent access token|Phone number ID/ })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Test Meta connection", exact: true })).toHaveCount(0);
  await main.getByText("Optional platform messaging", { exact: true }).click();
  const notifications = main.locator("section").filter({ has: page.getByRole("heading", { name: "Paid customer notifications", exact: true }) });
  await expect(notifications.getByRole("checkbox", { name: "Enabled", exact: true })).toBeChecked();
  await expect(notifications.getByRole("combobox", { name: /^Successful login/ })).toHaveValue("login-notice");
  await webUrl.fill("https://updated.example.test");
  await main.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect(main.getByText("WhatsApp API settings saved.", { exact: true })).toBeVisible();
  expect(state.writes).toHaveLength(1);
  const saved = state.writes[0];
  expect(saved.path).toBe("/api/v1/admin/platform-settings");
  expect(Object.keys(saved.body).some(key => key.startsWith("review"))).toBe(false);
  expect(saved.body).toMatchObject({ webUrl: "https://updated.example.test", apiUrl: "https://api.example.test", metaAppId: "sample-app", metaConfigId: "sample-config", whatsappNotificationsEnabled: true, loginAlertTemplateId: "login-notice", inboundReplyTemplateId: null, reportReadyTemplateId: null });
  expect(state.writes.some(write => write.path.includes("review-request/test"))).toBe(false);
});
