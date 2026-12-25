import { expect, test, type Page, type Request, type Route } from "@playwright/test";


type Role = "SUPER_ADMIN";
type Fixture = (request: Request, url: URL, reply: (data: unknown, status?: number) => Promise<void>) => Promise<void> | undefined;

async function workspaceFixture(page: Page, baseURL: string | undefined, role: Role, fixture: Fixture, platformRole?: "OWNER" | "AUDITOR") {
  if (!baseURL) throw new Error("The workspace test requires a base URL.");
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "fixture-workspace-access"));
  await page.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      return url.origin === origin ? route.continue() : route.abort();
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (data: unknown, status = 200) => route.fulfill({
      headers, status,
      json: status >= 400 ? { success: false, error: { message: data } } : { success: true, data },
    });
    if (url.pathname === "/api/v1/auth/me") {
      return reply({ user: { id: "fixture-user", tenantId: "fixture-tenant", name: "Fixture user", email: "user@example.test", role, platformRole } });
    }
    const result = fixture(request, url, reply);
    if (result) return result;
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
}

const app = (saved: boolean) => ({
  id: "hubspot", label: "HubSpot", group: "Integrations", unlocks: "HubSpot CRM", consoleUrl: "https://developers.hubspot.com",
  source: saved ? "panel" : "none", callbackUrls: ["https://api.example.test/api/v1/integrations/oauth/hubspot/callback"],
  fields: [
    { name: "HUBSPOT_CLIENT_ID", label: "Client ID", secret: false, saved, last4: null, value: saved ? "client-1" : null },
    { name: "HUBSPOT_CLIENT_SECRET", label: "Client secret", secret: true, saved, last4: saved ? "abcd" : null, value: null },
  ],
});

for (const width of [1440, 390]) test(`The owner saves app keys at ${width}px and the secret is not shown again`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 900 });
  let sent: unknown;
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/admin/app-keys") return reply([app(false)]);
    if (pathname === "/api/v1/admin/app-keys/hubspot") { sent = request.postDataJSON(); return reply([app(true)]); }
    return undefined;
  }, "OWNER");
  await page.goto("/app-keys");
  const card = page.getByRole("article", { name: "HubSpot" });
  await card.getByRole("button", { name: /HubSpot/ }).click();
  await expect(card.getByText("/api/v1/integrations/oauth/hubspot/callback")).toBeVisible();
  await expect(card.getByRole("button", { name: "Save keys" })).toBeDisabled();
  await card.getByLabel("Client ID").fill("client-1");
  await card.getByLabel("Client secret").fill("secret-abcd");
  await card.getByRole("button", { name: "Save keys" }).click();
  await expect(card.getByText("Ready")).toBeVisible();
  expect(sent).toEqual({ values: { HUBSPOT_CLIENT_ID: "client-1", HUBSPOT_CLIENT_SECRET: "secret-abcd" } });
  await expect(card.getByLabel(/Client secret/)).toHaveValue("");
  await expect(card.getByRole("button", { name: "Remove keys" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("An auditor cannot open app keys", async ({ page, baseURL }) => {
  let asked = false;
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (_request, { pathname }) => {
    if (pathname.startsWith("/api/v1/admin/app-keys")) asked = true;
    return undefined;
  }, "AUDITOR");
  await page.goto("/app-keys");
  await expect(page.getByText("Only the platform owner can manage app keys.")).toBeVisible();
  await expect(page.locator('a[href="/app-keys"]')).toHaveCount(0);
  expect(asked).toBe(false);
});
