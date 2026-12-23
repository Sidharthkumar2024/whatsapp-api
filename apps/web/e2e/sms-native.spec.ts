import { expect, test, type Page } from "@playwright/test";
const accountSid = `AC${"a".repeat(32)}`, authToken = "fixture-native-auth-token", from = "+15005550006";
async function fixture(page: Page, baseURL: string, provider = "GENERIC") {
  const origin = new URL(baseURL).origin;
  const state = { config: { provider, senderId: provider === "TWILIO_NATIVE" ? from : "BRAND", baseUrl: provider === "TWILIO_NATIVE" ? "https://api.twilio.com" : "https://proxy.example.test/sms", enabled: provider !== "GENERIC", hasApiKey: provider !== "GENERIC", hasApiSecret: provider !== "GENERIC" }, failSave: false };
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "sms-native-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS" };
    if (method === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, features: { campaigns: true }, products: {}, access: null });
    if (path === "/api/v1/sms/config" && method === "GET") return ok(state.config);
    if (["/api/v1/segments", "/api/v1/sms/messages", "/api/v1/sms/templates", "/api/v1/sms/schedules"].includes(path)) return ok([]);
    if (method !== "GET") writes.push({ path, body: request.postDataJSON() });
    if (path === "/api/v1/sms/config" && method === "PUT") {
      if (state.failSave) return route.fulfill({ headers, status: 400, json: { success: false, error: { message: "Saved Twilio setup could not be confirmed." } } });
      const body = request.postDataJSON(); const replacingProxy = body.provider === "TWILIO_NATIVE" && state.config.provider !== "TWILIO_NATIVE"; state.config = { provider: body.provider, senderId: body.senderId, baseUrl: body.provider === "TWILIO_NATIVE" ? "https://api.twilio.com" : body.baseUrl, enabled: body.enabled, hasApiKey: Boolean(body.apiKey || !replacingProxy && state.config.hasApiKey), hasApiSecret: Boolean(body.apiSecret || !replacingProxy && state.config.hasApiSecret) }; return ok(state.config);
    }
    if (path === "/api/v1/sms/send") return ok({ id: "saved-message", to: request.postDataJSON().to, body: request.postDataJSON().body, status: "SENT", segments: 1, error: null, createdAt: new Date().toISOString() });
    return ok(null);
  });
  return { state, writes };
}
async function settings(page: Page) {
  await page.getByRole("navigation", { name: "SMS sections", exact: true }).getByRole("button", { name: "Provider settings", exact: true }).click();
  return page.getByRole("region", { name: "Provider settings", exact: true });
}
async function nativeFields(page: Page) {
  const setup = await settings(page); await setup.getByRole("combobox").selectOption("TWILIO_NATIVE");
  await setup.getByLabel("Twilio From number", { exact: true }).fill(from);
  await setup.getByLabel("Twilio Account SID", { exact: true }).fill(accountSid);
  await setup.getByLabel("Twilio Auth Token", { exact: true }).fill(authToken);
  return setup;
}
test("new setup offers explicit native Twilio without unsupported native MSG91 or silent legacy conversion", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/sms"); const setup = await settings(page);
  await expect(setup.getByRole("combobox").getByRole("option")).toHaveCount(2);
  await setup.getByRole("combobox").selectOption("TWILIO_NATIVE");
  await expect(setup.getByLabel("SMS gateway URL", { exact: true })).toHaveCount(0); await expect(setup.getByRole("checkbox", { name: "Enabled", exact: true })).toBeDisabled();
  await setup.getByLabel("Twilio From number", { exact: true }).fill(from); await setup.getByLabel("Twilio Account SID", { exact: true }).fill(accountSid);
  await expect(setup.getByRole("checkbox", { name: "Enabled", exact: true })).toBeDisabled(); await setup.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  expect(f.writes).toEqual([{ path: "/api/v1/sms/config", body: { provider: "TWILIO_NATIVE", senderId: from, baseUrl: null, apiKey: accountSid, enabled: false } }]);
});
test("native setup saves credentials explicitly, keeps them blank after reload and requires an international recipient for a separate send", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/sms"); const setup = await nativeFields(page);
  await setup.getByRole("checkbox", { name: "Enabled", exact: true }).check(); await setup.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible(); await expect(setup.getByLabel("Twilio Auth Token", { exact: true })).toHaveValue(""); await expect(setup.getByLabel("Twilio Account SID", { exact: true })).toHaveValue("");
  expect(f.writes).toHaveLength(1); expect(f.writes[0].body).toMatchObject({ provider: "TWILIO_NATIVE", baseUrl: null, apiKey: accountSid, apiSecret: authToken, enabled: true });
  await page.getByRole("navigation", { name: "SMS sections", exact: true }).getByRole("button", { name: "Compose SMS", exact: true }).click();
  await page.getByLabel("SMS recipient", { exact: true }).fill("5005550009"); await page.getByLabel("Test message", { exact: true }).fill("Approved native text"); await expect(page.getByRole("button", { name: "Send SMS", exact: true })).toBeDisabled();
  await page.getByLabel("SMS recipient", { exact: true }).fill("+15005550009"); await page.getByRole("button", { name: "Send SMS", exact: true }).click();
  expect(f.writes).toHaveLength(2); expect(f.writes[1]).toMatchObject({ path: "/api/v1/sms/send", body: { to: "+15005550009", body: "Approved native text" } });
});
for (const provider of ["TWILIO", "MSG91"]) test(`saved ${provider} stays a JSON proxy and switching cannot reuse its hidden keys to enable native`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, provider); await page.goto("/sms"); const setup = await settings(page);
  await expect(setup.getByRole("combobox")).toHaveValue(provider); await expect(setup.getByLabel("SMS gateway URL", { exact: true })).toHaveValue("https://proxy.example.test/sms");
  await setup.getByRole("button", { name: "Save settings", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  expect(f.writes).toEqual([{ path: "/api/v1/sms/config", body: { provider, senderId: "BRAND", baseUrl: "https://proxy.example.test/sms", enabled: true } }]);
  await setup.getByRole("combobox").selectOption("TWILIO_NATIVE"); await expect(setup.getByRole("button", { name: "Save settings", exact: true })).toBeDisabled();
  await expect(setup.getByLabel("Twilio Account SID", { exact: true })).toHaveAttribute("placeholder", "AC followed by 32 hexadecimal characters"); expect(f.writes).toHaveLength(1);
});
test("failed native settings save preserves typed credentials and never issues a test send", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); f.state.failSave = true; await page.goto("/sms"); const setup = await nativeFields(page);
  await setup.getByRole("checkbox", { name: "Enabled", exact: true }).check(); await setup.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Saved Twilio setup could not be confirmed" })).toBeVisible(); await expect(setup.getByLabel("Twilio Account SID", { exact: true })).toHaveValue(accountSid); await expect(setup.getByLabel("Twilio Auth Token", { exact: true })).toHaveValue(authToken); expect(f.writes.map(write => write.path)).toEqual(["/api/v1/sms/config"]);
});
test("the SMS preview uses the same GSM escape accounting as the API", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/sms"); await page.getByLabel("Test message", { exact: true }).fill("a".repeat(159) + "€");
  await expect(page.getByText("160 chars · 2 segments", { exact: true })).toBeVisible(); await expect(page.getByText("GSM-7", { exact: true })).toBeVisible();
  await page.getByLabel("Test message", { exact: true }).fill("€".repeat(153)); await expect(page.getByText("153 chars · 3 segments", { exact: true })).toBeVisible(); expect(f.writes).toEqual([]);
});
