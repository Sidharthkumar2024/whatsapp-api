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

const hook = (object: "page" | "instagram", state: string, error: string | null = null) => ({
  object, label: object === "page" ? "Facebook Page" : "Instagram", callbackUrl: `https://api.example.test/${object}/webhook`, state, missingFields: [], error,
});

for (const width of [1440, 390]) test(`The owner connects Page and Instagram webhooks at ${width}px`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 900 });
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (request, { pathname }, reply) => {
    if (!pathname.endsWith("/meta/webhooks")) return undefined;
    return reply(request.method() === "POST"
      ? [hook("page", "CONNECTED"), hook("instagram", "NOT_CONNECTED", "Use the dashboard")]
      : [hook("page", "NOT_CONNECTED"), hook("instagram", "NOT_CONNECTED")]);
  }, "OWNER");
  await page.goto("/platform-settings");
  const card = page.getByRole("region", { name: "Page and Instagram webhooks" });
  await card.getByRole("button", { name: "Connect now" }).click();
  await expect(card.getByText("Connected", { exact: true })).toBeVisible();
  await expect(card.getByText("Meta said: Use the dashboard")).toBeVisible();
  await expect(card.getByRole("link", { name: "your Meta app" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("An auditor does not see the webhook setup", async ({ page, baseURL }) => {
  let asked = false;
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (_request, { pathname }) => {
    if (pathname.endsWith("/meta/webhooks")) asked = true;
    return undefined;
  }, "AUDITOR");
  await page.goto("/platform-settings");
  await expect(page.getByRole("heading", { name: "Required Meta permissions" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Page and Instagram webhooks" })).toHaveCount(0);
  expect(asked).toBe(false);
});
