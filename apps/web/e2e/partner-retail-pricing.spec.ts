import { expect, test } from "@playwright/test";

test("White-label owner publishes a branded name and retail price and can reload both", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const plan = { id: "clpartnerplan0000000000001", name: "GROWTH", displayName: "Growth", billingCycle: "annual", priceInPaisa: 599900, description: "A customer entitlement plan", features: ["Five WhatsApp numbers", "Team inbox"], wholesaleLevel: "FULL" };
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
    if (url.pathname === "/api/v1/partner/pricing-catalog") return success({ model: "WHITE_LABEL", partnerName: "Partner A", plans: [{ ...plan, retailPrice }], tier: null, wholesale: null, customerCheckout: { onlineCheckoutEnabled: false, liveGatewayReady: false } });
    if (url.pathname === `/api/v1/partner/retail-prices/${plan.id}`) {
      const body = request.postDataJSON(); writes.push(body);
      retailPrice = { id: "retail-a", displayName: body.displayName ?? null, priceInPaisa: body.priceInPaisa, currency: body.currency, isActive: body.isActive, updatedAt: "2026-11-20T12:00:00.000Z" };
      return success(retailPrice);
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/partner/pricing");
  await expect(page.getByRole("heading", { name: "Customer pricing", exact: true })).toBeVisible();
  await expect(page.getByText("Awaiting platform activation.", { exact: true })).toBeVisible();
  const customerName = page.getByRole("textbox", { name: "Customer-facing name for Growth (year)", exact: true });
  const price = page.getByRole("textbox", { name: "Retail price for Growth (year)", exact: true });
  await expect(price).toHaveValue("");
  await expect(page.getByRole("checkbox", { name: "Publish Growth (year)", exact: true })).not.toBeChecked();
  await price.fill("1999.501");
  await page.getByRole("button", { name: "Save Growth price", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter a price in rupees" })).toContainText("up to two decimal places");
  expect(writes).toHaveLength(0);
  await customerName.fill("Acme Team Inbox");
  await price.fill("1999.50");
  await page.getByRole("checkbox", { name: "Publish Growth (year)", exact: true }).check();
  await page.getByRole("button", { name: "Save Growth price", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("saved and published");
  expect(writes).toEqual([{ displayName: "Acme Team Inbox", priceInPaisa: 199950, currency: "INR", isActive: true, expectedUpdatedAt: null }]);
  expect(plan.priceInPaisa).toBe(599900);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(price).toHaveValue("1999.50");
  await expect(customerName).toHaveValue("Acme Team Inbox");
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
    if (url.pathname === "/api/v1/partner/pricing-catalog" || url.pathname === "/api/v1/partner/retail-prices") pricingRequests += 1;
    return route.fulfill({ headers, json: { success: true, data: null } });
  });
  await page.goto("/partner/pricing");
  await expect(page.getByText("Only the partner owner can manage customer prices.", { exact: true })).toBeVisible();
  expect(pricingRequests).toBe(0);
  await expect(page.getByRole("button", { name: /Save .* price/ })).toHaveCount(0);
});

test("Reseller compares matching annual prices and keeps prepaid coverage separate from wholesale rates", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const basic = { listPricePaise: 200000, chargedPaise: 160000, discountPercent: 20, nextChargePaise: 0, includedRemaining: 0, prepaidRemaining: 1 };
  const full = { listPricePaise: 400000, chargedPaise: 400000, discountPercent: 0, nextChargePaise: 400000, includedRemaining: 0, prepaidRemaining: 0 };
  const shared = { name: "GROWTH", description: "A customer plan", features: [], wholesaleLevel: "BASIC", retailPrice: null };
  await page.addInitScript(() => { localStorage.setItem("nx_access", "reseller-pricing-fixture"); });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "reseller", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Reseller Owner" } });
    if (url.pathname === "/api/v1/partner/program") return success({ tier: { code: "RESELLER", isActive: true, whiteLabel: false } });
    if (url.pathname === "/api/v1/partner/pricing-catalog") return success({
      model: "RESELLER",
      wholesale: { BASIC: basic, FULL: full },
      plans: [
        { ...shared, id: "annual", displayName: "Growth Annual", billingCycle: "annual", priceInPaisa: 200000 },
        { ...shared, id: "monthly", displayName: "Growth Monthly", billingCycle: "monthly", priceInPaisa: 25000 },
        { ...shared, id: "enterprise", name: "ENTERPRISE", displayName: "Enterprise", billingCycle: "annual", priceInPaisa: 0 },
      ],
    });
    return success(null);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/partner/pricing");
  await expect(page.getByRole("heading", { name: "Reseller pricing", exact: true })).toBeVisible();
  await expect(page.getByText("20% volume discount on ₹2,000", { exact: true })).toBeVisible();
  await expect(page.getByText("0 included · 1 prepaid · ₹0 estimated next wallet debit", { exact: true })).toBeVisible();
  const annual = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth Annual" }) });
  await expect(annual).toContainText("₹400 annual price spread before taxes and fees");
  const monthly = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth Monthly" }) });
  await expect(monthly).toContainText("₹250 / month");
  await expect(monthly.getByText(/annual price spread/)).toHaveCount(0);
  const enterprise = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Enterprise" }) });
  await expect(enterprise).toContainText("Request a quote");
  await expect(page.getByRole("textbox", { name: /Retail price for/ })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
