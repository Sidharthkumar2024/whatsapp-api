import { expect, test } from "@playwright/test";

test("White-label owner publishes a distinct retail price and can reload it without changing direct plan pricing", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const plan = { id: "clpartnerplan0000000000001", displayName: "Growth", billingCycle: "annual", priceInPaisa: 599900, description: "A customer entitlement plan", features: ["Five WhatsApp numbers", "Team inbox"] };
  let retailPrice: { id: string; displayName: string | null; priceInPaisa: number; currency: string; isActive: boolean; updatedAt: string } | null = null;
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
    if (url.pathname === "/api/v1/partner/pricing-catalog") return success({ model: "WHITE_LABEL", partnerName: "Partner A", currency: "INR", wholesale: null, plans: [{ ...plan, retailPrice }] });
    if (url.pathname === `/api/v1/partner/retail-prices/${plan.id}`) {
      const body = request.postDataJSON(); writes.push(body);
      retailPrice = { id: "retail-a", displayName: body.displayName ?? retailPrice?.displayName ?? null, priceInPaisa: body.priceInPaisa, currency: body.currency, isActive: body.isActive, updatedAt: "2026-11-20T12:00:00.000Z" };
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
  await page.getByRole("textbox", { name: "Customer-facing name for Growth (year)", exact: true }).fill("Agency Growth");
  await price.fill("1999.50");
  await page.getByRole("checkbox", { name: "Publish Growth (year)", exact: true }).check();
  await page.getByRole("button", { name: "Save Growth price", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("saved and published");
  expect(writes).toEqual([{ displayName: "Agency Growth", priceInPaisa: 199950, currency: "INR", isActive: true, expectedUpdatedAt: null }]);
  expect(plan.priceInPaisa).toBe(599900);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(price).toHaveValue("1999.50");
  await expect(page.getByRole("textbox", { name: "Customer-facing name for Growth (year)", exact: true })).toHaveValue("Agency Growth");
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  const heading = page.getByRole("heading", { name: "Customer pricing", exact: true });
  await expect.poll(() => heading.evaluate(element => {
    const foreground = getComputedStyle(element).color;
    let surface: Element | null = element; let background = "rgba(0, 0, 0, 0)";
    while (surface && ["transparent", "rgba(0, 0, 0, 0)"].includes(background)) { background = getComputedStyle(surface).backgroundColor; surface = surface.parentElement; }
    const luminance = (color: string) => { const [r, g, b] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
    const [low, high] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
    return (high + .05) / (low + .05);
  })).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: test.info().outputPath("nexa-partner-retail-pricing-dark.png"), animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Save Growth price", exact: true })).toHaveCSS("min-height", "48px");
});

test("Reseller pricing shows the configured public catalog and wholesale allowance without retail editing", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: string[] = [];
  await page.addInitScript(() => { localStorage.setItem("nx_access", "reseller-pricing-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") writes.push(url.pathname);
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "reseller", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Reseller", email: "reseller@example.test" } });
    if (url.pathname === "/api/v1/partner/menu-config") return success(null);
    if (url.pathname === "/api/v1/partner/pricing-catalog") {
      const rate = { listPricePaise: 10000, chargedPaise: 9200, discountPercent: 8, nextChargePaise: 0, includedRemaining: 3, prepaidRemaining: 0 };
      return success({ model: "RESELLER", partnerName: "Reseller", currency: "INR", wholesale: { BASIC: rate, FULL: rate }, plans: [{ id: "configured", name: "GROWTH", displayName: "Configured Growth", priceInPaisa: 120000, billingCycle: "annual", description: "Configured customer catalog", features: ["Configured feature"], wholesaleLevel: "BASIC", retailPrice: null }] });
    }
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/partner/pricing");
  await expect(page.getByRole("heading", { name: "Reseller pricing", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your wholesale rates", exact: true })).toBeVisible();
  await expect(page.getByText("Next account debit: ₹0.00", { exact: true })).toHaveCount(2);
  await expect(page.getByText(/8% configured discount from/)).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Configured Growth", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Save .* price/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Manage customer accounts", exact: true })).toHaveAttribute("href", "/partner/customers");
  expect(writes).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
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
    if (["/api/v1/partner/retail-prices", "/api/v1/partner/pricing-catalog"].includes(url.pathname)) pricingRequests += 1;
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
