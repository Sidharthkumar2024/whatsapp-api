import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { buildPublicOpenApiSpec } from "../../api/src/services/openApi.service";

async function fixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const spec = buildPublicOpenApiSpec({ serverUrl: "https://api.example.test" });
  const openApiTokens: Array<string | undefined> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "local-developer-test"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", tenantId: "fixture", role: "BUSINESS_ADMIN", name: "Test Owner", email: "owner@example.test" } });
      case "/api/v1/api-keys":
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
      default:
        return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside local fixture." } } });
    }
  });
  return { openApiTokens };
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

test("API reference copies a read-only key-check command", async ({ page, context, baseURL }) => {
  await fixture(page, baseURL!);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await page.goto("/api-docs");
  const keyCheck = page.locator("article").filter({ hasText: "Check API key" });
  await keyCheck.getByRole("button", { name: "Copy", exact: true }).first().click();
  await expect(keyCheck.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("/api/public/v1/status");
  expect(copied).toContain("Authorization: Bearer $NEXAFLOW_API_KEY");
});

test("Growth tools expose widget preview and embed and a direct QR link with SVG download", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.goto("/chat-widgets");
  await expect(page.getByText(/local-widget\/widget\.js/)).toBeVisible();
  await page.getByRole("button", { name: "New widget", exact: true }).click();
  await page.getByPlaceholder("Button label").fill("Chat with Support");
  await page.getByLabel("Position").selectOption("left");
  await expect(page.getByText("Chat with Support", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.goto("/qr-codes");
  await expect(page.getByRole("link", { name: "Open link" })).toHaveAttribute("href", "https://wa.me/12025550123?text=Need%20help");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("store-qr.svg");
  expect(await readFile((await download.path())!, "utf8")).toContain("<svg");
});
