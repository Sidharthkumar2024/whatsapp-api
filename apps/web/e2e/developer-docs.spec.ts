import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { buildPublicOpenApiSpec } from "../../api/src/services/openApi.service";

async function fixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const spec = buildPublicOpenApiSpec({ serverUrl: "https://api.example.test" });
  const openApiTokens: Array<string | undefined> = [];
  const revokedKeys: string[] = [];
  const keyCreates: Array<{ name: string; rateLimit: number; wabaNumberId: string; expiresAt: string }> = [];
  const sampleSecret = "fixture-single-display-key";
  const createdAt = "2025-01-02T00:00:00.000Z";
  const baseKey = { rateLimit: 120, lastUsedAt: null, createdAt };
  const keys = [
    { ...baseKey, id: "orders", name: "Order integration", expiresAt: null, wabaNumberId: "orders-number" },
    { ...baseKey, id: "expired", name: "Old key", expiresAt: "2025-02-01T00:00:00.000Z" },
  ];
  await page.addInitScript(() => localStorage.setItem("nx_access", "local-developer-test"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", tenantId: "fixture", role: "BUSINESS_ADMIN", name: "Test Owner", email: "owner@example.test" } });
      case "/api/v1/api-keys": {
        if (request.method() === "POST") {
          const body = request.postDataJSON() as (typeof keyCreates)[number];
          keyCreates.push(body);
          const key = { ...baseKey, ...body, id: "created" };
          keys.push(key);
          return success({ ...key, secret: sampleSecret });
        }
        return success(keys.filter((key) => !revokedKeys.includes(key.id)));
      }
      case "/api/v1/api-keys/numbers":
        return success([{ id: "orders-number", label: "Orders phone", displayPhoneNumber: "+12025550123", isPrimary: true }]);
      case "/api/v1/api-keys/orders":
        if (request.method() !== "DELETE") break;
        revokedKeys.push("orders");
        return success(null);
      case "/api/v1/api-keys/orders/logs":
        return success([
          { id: "success", method: "GET", path: "/api/public/v1/contacts?search=fixture-secret", statusCode: 200, durationMs: 19, ipAddress: null, createdAt },
          { id: "failed", method: "POST", path: "/api/public/v1/messages/text", statusCode: 409, durationMs: 12, ipAddress: null, createdAt },
        ]);
      case "/api/v1/webhooks":
        return success([]);
      case "/api/v1/api-keys/usage-summary":
        return success({ totalLast7Days: 0, byDay: [] });
      case "/api/v1/api-keys/openapi.json":
        openApiTokens.push(request.headers().authorization);
        return route.fulfill({ headers, json: spec });
      case "/api/v1/chat-widgets":
        return success([{ id: "local-widget", name: "Support widget", phoneNumber: "12025550123", enabled: true }]);
      case "/api/v1/qr-codes":
        return success([{
          id: "local-qr", name: "Store QR", phoneNumber: "+12025550123", prefilledMessage: "Need help",
          scanCount: 0, waUrl: "https://wa.me/12025550123?text=Need%20help", svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        }]);
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside local fixture." } } });
  });
  return { openApiTokens, revokedKeys, keyCreates, sampleSecret };
}

test("Developer links to the API reference and downloads the authenticated OpenAPI spec", async ({ page, baseURL }) => {
  const data = await fixture(page, baseURL!);
  await page.goto("/developer");
  const links = page.getByRole("navigation", { name: "Developer resources" });
  await expect(links.getByRole("link", { name: /Integration quickstart/ })).toHaveAttribute("href", "/docs#api");
  await expect(links.getByRole("link", { name: /Outgoing webhooks/ })).toHaveAttribute("href", "/webhooks");

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "OpenAPI JSON" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("nexaflow-openapi.json");
  const downloadedSpec = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(downloadedSpec.openapi).toBe("3.0.3");
  expect(downloadedSpec.paths["/api/public/v1/flows/trigger"].post.responses["201"]).toBeDefined();
  expect(downloadedSpec.paths["/api/public/v1/flows/webhook"].post).toBeDefined();
  expect(data.openApiTokens).toEqual(["Bearer local-developer-test"]);

  await links.getByRole("link", { name: /API reference/ }).click();
  await expect(page.getByRole("heading", { name: "API reference", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "API reference sections" }).getByRole("link", { name: "Messaging & Flows" }).click();
  await expect(page).toHaveURL(/\/api-docs#messaging-and-flows$/);
  const messaging = page.getByRole("region", { name: "Messaging & Flows" });
  await expect(messaging.getByText("/messages/template", { exact: true })).toBeVisible();
  await expect(messaging.getByText("/flows/webhook", { exact: true })).toBeVisible();
  const outbound = page.getByRole("region", { name: "Outgoing webhooks" });
  await expect(outbound.getByText("X-NexaFlow-Signature")).toBeVisible();
  await expect(outbound.getByRole("link", { name: "Manage outgoing webhooks and delivery logs" })).toHaveAttribute("href", "/webhooks");
});

test("Developer explores real API operations, copies a placeholder example and manages key activity", async ({ page, context, baseURL }) => {
  const data = await fixture(page, baseURL!);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await page.goto("/developer");
  const explorer = page.getByRole("region", { name: "API explorer", exact: true });
  await explorer.getByLabel("Method").selectOption("post");
  await explorer.getByLabel("Group").selectOption("Automation");
  await explorer.getByRole("searchbox", { name: "Search endpoints" }).fill("incoming webhook");
  const operations = explorer.getByRole("region", { name: "Public API endpoints" });
  await operations.getByText("/api/public/v1/flows/webhook", { exact: true }).click();
  await expect(operations.getByRole("list", { name: "Documented responses" }).getByText("202", { exact: true })).toBeVisible();
  await expect(operations.getByText("/api/public/v1/contacts", { exact: true })).toHaveCount(0);
  await explorer.getByRole("button", { name: "View spec" }).click();
  await expect(explorer.getByRole("region", { name: "OpenAPI preview" })).toContainText('"openapi": "3.0.3"');
  await explorer.getByRole("button", { name: "Hide spec" }).click();

  const keyCheck = page.getByRole("region", { name: "Check an API key" });
  await keyCheck.getByRole("button", { name: "Python" }).click();
  await keyCheck.getByRole("button", { name: "Copy example" }).click();
  await expect(keyCheck.getByRole("status")).toHaveText("Copied.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('/api/public/v1/status');
  expect(copied).toContain('os.environ["NEXAFLOW_API_KEY"]');
  expect(copied).not.toContain("local-developer-test");
  expect(data.openApiTokens).toEqual(["Bearer local-developer-test"]);

  await expect(page.getByText("1 active key", { exact: true })).toBeVisible();
  const key = page.getByRole("row", { name: /Order integration/ });
  await expect(key).toContainText("Orders phone (main)");
  await expect(page.getByRole("row", { name: /Old key/ })).toContainText("Expired");
  await key.getByRole("button", { name: "Logs" }).click();
  await expect(page.getByText("/api/public/v1/contacts", { exact: true })).toBeVisible();
  await expect(page.getByText("fixture-secret")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Filter API calls" }).selectOption("errors");
  await expect(page.getByRole("cell", { name: "409" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "200", exact: true })).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await key.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("Revoked Order integration.")).toBeVisible();
  await expect(key).toHaveCount(0);
  await expect(page.getByText("No API key selected.")).toBeVisible();
  expect(data.revokedKeys).toEqual(["orders"]);
});

test("API reference copies a read-only key-check command", async ({ page, context, baseURL }) => {
  await fixture(page, baseURL!);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/api-docs");
  const resources = page.getByRole("navigation", { name: "API reference resources" });
  await expect(resources.getByRole("link", { name: "Manage API keys and download OpenAPI" })).toHaveAttribute("href", "/developer");
  await expect(resources.getByRole("link", { name: "Integration quickstart" })).toHaveAttribute("href", "/docs#api");
  await expect(resources.getByRole("link", { name: "Incoming webhook guide" })).toHaveAttribute("href", "/docs#incoming-webhook");
  const sections = page.getByRole("navigation", { name: "API reference sections" });
  for (const link of [...await resources.getByRole("link").all(), ...await sections.getByRole("link").all()]) {
    const bounds = (await link.boundingBox())!;
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  }
  const status = sections.getByRole("link", { name: "Status", exact: true });
  await sections.getByRole("link", { name: "Authentication", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(status).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/api-docs#status$/);
  const keyCheck = page.locator("article").filter({ hasText: "Check API key" });
  const copy = keyCheck.getByRole("button", { name: "Copy", exact: true }).first();
  expect((await copy.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for (const language of await keyCheck.getByRole("group", { name: "Example language" }).getByRole("button").all()) {
    expect((await language.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await copy.click();
  await expect(keyCheck.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("/api/public/v1/status");
  expect(copied).toContain("Authorization: Bearer $NEXAFLOW_API_KEY");
});

test("Create API key validates expiry and keeps the one-time secret out of the saved list on mobile", async ({ page, context, baseURL }) => {
  const data = await fixture(page, baseURL!);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/developer");
  const form = page.getByRole("form", { name: "Create key" });
  await form.getByLabel("Key name").fill("  Shopify sync  ");
  await form.getByLabel("Rate limit / minute").fill("200");
  await form.getByLabel("WhatsApp number scope").selectOption("orders-number");
  await expect(form.getByText(/Can send messages and read chats for Orders phone/)).toBeVisible();
  const expiry = form.getByLabel("Expiry (optional)");
  await expiry.fill("2025-02-01T12:00");
  await form.getByRole("button", { name: "Create API key" }).click();
  await expect(form.getByRole("alert")).toHaveText("Choose an expiry date and time in the future.");
  expect(data.keyCreates).toHaveLength(0);
  await expiry.fill("2090-02-01T12:00");
  await form.getByRole("button", { name: "Create API key" }).click();
  await expect(form.getByText("New key created: Shopify sync")).toBeVisible();
  expect(data.keyCreates).toEqual([expect.objectContaining({ name: "Shopify sync", wabaNumberId: "orders-number", rateLimit: 200, expiresAt: expect.stringMatching(/^2090-02-01T/) })]);
  await form.getByRole("button", { name: "Copy new key" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(data.sampleSecret);
  await form.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText(data.sampleSecret, { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("row", { name: /Shopify sync/ })).toBeVisible();
  await expect(page.getByText(data.sampleSecret, { exact: true })).toHaveCount(0);
  const bounds = (await form.boundingBox())!;
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
});

test("Growth tools expose widget preview and embed and a direct QR link with SVG download", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.goto("/chat-widgets");
  await expect(page.getByText(/local-widget\/widget\.js/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Customise", exact: true })).toBeVisible();
  await page.getByPlaceholder("Button label").fill("Chat with Support");
  await page.getByLabel("Position").selectOption("left");
  await expect(page.getByText("Chat with Support", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.goto("/qr-codes");
  await expect(page.getByRole("link", { name: "Open link" })).toHaveAttribute("href", "https://wa.me/12025550123?text=Need%20help");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download SVG", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("store-qr.svg");
  expect(await readFile((await download.path())!, "utf8")).toContain("<svg");
});
