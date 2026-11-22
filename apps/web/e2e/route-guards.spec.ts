import { expect, test } from "@playwright/test";

// Verify that protected routes redirect unauthenticated users to /login
// instead of rendering a broken / blank page.
//
// We assert by URL because the route guard does a client-side redirect via
// `useAuth({ required: true })` — the network request to /me fails, the
// hook clears state, and Next pushes us to /login.

const protectedRoutes = [
  "/partner/dashboard",
  "/partner/customers",
  "/partner/wallet",
  "/partner/whitelabel",
  "/partner/theme",
  "/partner/menu",
  "/partner/products",
  "/partner/tickets",
  "/partner/channels",
  "/partner/ai",
  "/contacts",
  "/leads",
  "/campaigns",
  "/templates",
  "/drip-sequences",
  "/meta-ads",
  "/google-ads",
];

test.describe("route guards", () => {
  for (const path of protectedRoutes) {
    test(`unauthenticated GET ${path} → /login`, async ({ page }) => {
      await page.goto(path);
      // Some pages render a "Loading…" placeholder before the redirect
      // fires; wait for the URL to settle rather than asserting
      // synchronously.
      await page.waitForURL(/\/login/, { timeout: 10_000 });
      await expect(page).toHaveURL(/\/login/);
    });
  }

  test("signed-out reseller reaches sign-in across the Nexadly origins", async ({ page, baseURL }) => {
    const whatsapp = "https://whatsapp.nexadly.com";
    const login = "https://login.nexadly.com";
    await page.route(/^https:\/\/(whatsapp|login)\.nexadly\.com\//, async (route) => {
      const requested = new URL(route.request().url());
      const local = new URL(requested.pathname + requested.search, baseURL);
      const response = await route.fetch({
        url: local.href,
        headers: { ...route.request().headers(), "Accept-Encoding": "identity" },
      });
      await route.fulfill({ response });
    });
    await page.route("https://api.nexadly.com/api/v1/**", async (route) => {
      const headers = {
        "Access-Control-Allow-Origin": route.request().headers().origin ?? whatsapp,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      await route.fulfill({ status: 401, headers, json: { success: false, error: { code: "UNAUTHORIZED" } } });
    });

    await page.goto(`${whatsapp}/partner/dashboard?portal=reseller`);
    await expect(page).toHaveURL(`${login}/login?portal=reseller`, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Reseller portal sign in" })).toBeVisible();
  });
});
