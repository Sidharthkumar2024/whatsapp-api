import { expect, test, type Page } from "@playwright/test";

async function integrationsFixture(page: Page, baseURL: string, theme = "light") {
  const state = {
    reads: [] as string[], writes: [] as string[],
    gate: null as Promise<void> | null, failHistory: false,
    runs: [] as Array<{ id: string; direction: string; status: string; startedAt: string }>,
  };
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(theme => {
    localStorage.setItem("nx_access", "integration-feedback-fixture");
    localStorage.setItem("nx-theme", theme);
    const fixture = window as unknown as { denyClipboard: boolean; copiedUrls: string[] };
    fixture.denyClipboard = false; fixture.copiedUrls = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (value: string) => {
        if (fixture.denyClipboard) throw new Error("Clipboard permission denied");
        fixture.copiedUrls.push(value);
      },
    } });
  }, theme);
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") state.writes.push(`${request.method()} ${path}`);
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Connector reviewer", email: "reviewer@example.test" }, features: { integrations: true } });
    if (path === "/api/v1/integrations/catalog") return success([{ provider: "WOOCOMMERCE", name: "WooCommerce", category: "ecommerce", authType: "apikey", description: "Signed order events", supportedDirections: ["IMPORT"], codeComplete: true }]);
    if (path === "/api/v1/integrations/oauth/readiness") return success({});
    if (path === "/api/v1/integrations") return success(["store-a", "store-b"].map((id, index) => ({ id, provider: "WOOCOMMERCE", label: `Sample store ${index + 1}`, config: {}, hasCredential: true, externalAccountLabel: null, status: "CONNECTED", lastSyncedAt: null, error: null, authMethod: "APIKEY", syncMode: "IMPORT", tokenExpiresAt: null, lastAuthenticatedAt: null, nextSyncAt: null, consecutiveFailures: 0, createdAt: "2026-11-28T00:00:00Z", updatedAt: "2026-11-28T00:00:00Z" })));
    if (path.endsWith("/sync-runs")) {
      state.reads.push(path);
      if (state.gate) await state.gate;
      if (state.failHistory) return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "History temporarily unavailable" } } });
      return success(state.runs);
    }
    if (path.endsWith("unread-count")) return success({ count: 0 });
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside integration feedback fixture" } } });
  });
  return state;
}

for (const theme of ["light", "dark"]) {
  test(`Integration history reports loading, empty, retained results and retry in ${theme}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: theme === "dark" ? 390 : 1440, height: 900 });
    const state = await integrationsFixture(page, baseURL!, theme);
    await page.goto("/integrations", { waitUntil: "domcontentloaded" });
    const trigger = page.getByRole("button", { name: "View sync history for Sample store 1", exact: true });
    const history = page.getByRole("region", { name: "Sync history for Sample store 1", exact: true });
    let release = () => {};
    state.gate = new Promise<void>(resolve => { release = resolve; });
    await trigger.click();
    await expect(trigger).toBeDisabled();
    await expect(history).toHaveAttribute("aria-busy", "true");
    await expect(history.getByRole("status")).toHaveText("Loading sync history…");
    await expect(page.getByRole("region", { name: "Sync history for Sample store 2", exact: true })).toHaveCount(0);
    release(); state.gate = null;
    await expect(history.getByText("No sync runs recorded for this connection.", { exact: true })).toBeVisible();
    await expect(trigger).toHaveText("Refresh history");
    state.runs = [{ id: "run-a", direction: "IMPORT", status: "SUCCEEDED", startedAt: "2026-11-28T10:00:00Z" }];
    await trigger.click();
    await expect(history.getByText("succeeded", { exact: true })).toBeVisible();
    state.failHistory = true;
    await trigger.click();
    await expect(history.getByRole("alert")).toHaveText("History temporarily unavailable");
    await expect(history.getByText("Previously loaded history is shown below.", { exact: true })).toBeVisible();
    await expect(history.getByText("succeeded", { exact: true })).toBeVisible();
    state.failHistory = false;
    await history.getByRole("button", { name: "Retry history", exact: true }).click();
    await expect(history.getByRole("alert")).toHaveCount(0);
    await expect(history).toHaveAttribute("aria-busy", "false");
    expect(state.reads).toEqual(Array(4).fill("/api/v1/integrations/store-a/sync-runs"));
    expect(state.writes).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Webhook copy announces permission failure, supports manual selection and retries without provider writes", async ({ page, baseURL }) => {
  const state = await integrationsFixture(page, baseURL!);
  await page.goto("/integrations", { waitUntil: "domcontentloaded" });
  const input = page.getByRole("textbox", { name: "Signed webhook URL for Sample store 1", exact: true });
  const connection = input.locator("xpath=..");
  const copy = page.getByRole("button", { name: "Copy webhook URL for Sample store 1", exact: true });
  await expect(input).toHaveAttribute("readonly", "");
  const url = await input.inputValue();
  expect(url).toContain("/webhooks/integrations/woocommerce/store-a");
  await page.evaluate(() => { (window as unknown as { denyClipboard: boolean }).denyClipboard = true; });
  await copy.click();
  await expect(connection.getByRole("alert")).toContainText("Could not copy. Select the webhook URL above");
  await input.focus();
  expect(await input.evaluate(element => ({ start: (element as HTMLInputElement).selectionStart, end: (element as HTMLInputElement).selectionEnd }))).toEqual({ start: 0, end: url.length });
  await page.evaluate(() => { (window as unknown as { denyClipboard: boolean }).denyClipboard = false; });
  await copy.click();
  await expect(connection.getByRole("alert")).toHaveCount(0);
  await expect(connection.getByRole("status")).toHaveText("Webhook URL copied.");
  expect(await page.evaluate(() => (window as unknown as { copiedUrls: string[] }).copiedUrls)).toEqual([url]);
  expect(state.reads).toEqual([]);
  expect(state.writes).toEqual([]);
});
