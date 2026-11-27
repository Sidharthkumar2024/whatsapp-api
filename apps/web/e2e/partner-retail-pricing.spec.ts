import { expect, test } from "@playwright/test";

test("White-label owner publishes a distinct retail price and can reload it without changing direct plan pricing", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const plan = { id: "clpartnerplan0000000000001", displayName: "Growth", billingCycle: "annual", priceInPaisa: 599900, description: "A customer entitlement plan", features: ["Five WhatsApp numbers", "Team inbox"] };
  let retailPrice: { id: string; priceInPaisa: number; currency: string; isActive: boolean; updatedAt: string } | null = null;
  const writes: Record<string, unknown>[] = [];
  await page.addInitScript(() => { localStorage.setItem("nx_access", "retail-fixture"); localStorage.setItem("nx-theme", "light"); });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, PUT, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "partner-a", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Partner Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/partner/menu-config") return success(null);
    if (url.pathname === "/api/v1/partner/retail-prices") return success({ partnerName: "Partner A", currency: "INR", plans: [{ ...plan, retailPrice }] });
    if (url.pathname === `/api/v1/partner/retail-prices/${plan.id}`) {
      const body = request.postDataJSON(); writes.push(body);
      retailPrice = { id: "retail-a", priceInPaisa: body.priceInPaisa, currency: body.currency, isActive: body.isActive, updatedAt: "2026-11-20T12:00:00.000Z" };
      return success(retailPrice);
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/partner/pricing");
  await expect(page.getByRole("heading", { name: "Customer pricing", exact: true })).toBeVisible();
  const price = page.getByRole("textbox", { name: "Retail price for Growth (year)", exact: true });
  await expect(price).toHaveValue("");
  await expect(page.getByRole("checkbox", { name: "Publish Growth (year)", exact: true })).not.toBeChecked();
  await price.fill("1999.501");
  await page.getByRole("button", { name: "Save Growth price", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter a price in rupees" })).toContainText("up to two decimal places");
  expect(writes).toHaveLength(0);
  await price.fill("1999.50");
  await page.getByRole("checkbox", { name: "Publish Growth (year)", exact: true }).check();
  await page.getByRole("button", { name: "Save Growth price", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("saved and published");
  expect(writes).toEqual([{ priceInPaisa: 199950, currency: "INR", isActive: true, expectedUpdatedAt: null }]);
  expect(plan.priceInPaisa).toBe(599900);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(price).toHaveValue("1999.50");
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Customer pricing", exact: true })).toHaveCSS("color", "rgb(232, 241, 236)");
  await page.screenshot({ path: test.info().outputPath("nexa-partner-retail-pricing-dark.png"), animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Save Growth price", exact: true })).toHaveCSS("min-height", "48px");
});

test("Partner staff cannot load or edit retail configuration", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let pricingRequests = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "staff-fixture"));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/api/v1/auth/me") return route.fulfill({ headers, json: { success: true, data: { user: { id: "staff", tenantId: "partner-a", role: "WHITE_LABEL_ADMIN", partnerRole: "STAFF", name: "Staff", email: "staff@example.test" } } } });
    if (url.pathname === "/api/v1/partner/retail-prices") pricingRequests += 1;
    return route.fulfill({ headers, json: { success: true, data: null } });
  });
  await page.goto("/partner/pricing");
  await expect(page.getByText("Only the partner owner can manage customer prices.", { exact: true })).toBeVisible();
  expect(pricingRequests).toBe(0);
  await expect(page.getByRole("button", { name: /Save .* price/ })).toHaveCount(0);
});

test("Super Admin pricing distinguishes published catalogs from legacy planning defaults", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let planningRows: Record<string, unknown>[] = [];
  const writes: Record<string, unknown>[] = [];
  await page.addInitScript(() => { localStorage.setItem("nx_access", "pricing-owner-fixture"); localStorage.setItem("nx-theme", "light"); });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, PUT, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "platform-owner", tenantId: "platform", role: "SUPER_ADMIN", platformRole: "OWNER", name: "Platform Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/admin/plan-pricing") {
      if (request.method() === "PUT") { const body = request.postDataJSON(); writes.push(body); planningRows = body.plans; }
      return success(planningRows);
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  await page.goto("/plan-pricing");
  await expect(page.getByRole("heading", { name: "Commercial pricing", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage customer plans", exact: true })).toHaveAttribute("href", "/billing");
  await expect(page.getByRole("link", { name: "Manage partner tiers", exact: true })).toHaveAttribute("href", "/partner-tiers");
  await expect(page.getByRole("button", { name: "Load standard plans", exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await page.getByText("Legacy planning defaults", { exact: true }).click();
  await expect(page.getByText("This saved matrix is for planning.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "+ Add plan", exact: true }).click();
  await page.getByRole("textbox", { name: "Planning plan name 1", exact: true }).fill("Draft plan");
  await page.getByRole("button", { name: "Save planning defaults", exact: true }).click();
  await expect(page.getByText("Planning defaults saved. Published prices are unchanged.", { exact: true })).toBeVisible();
  expect(writes).toEqual([{ scope: "PARTNER", plans: [{ planName: "Draft plan", sortOrder: 0, monthlyPaisa: 0, quarterlyPaisa: 0, yearlyPaisa: 0, addLocationMonthlyPaisa: 0, addLocationQuarterlyPaisa: 0, addLocationYearlyPaisa: 0 }] }]);
});
