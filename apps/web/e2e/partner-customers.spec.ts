import { expect, test } from "@playwright/test";

test("Partner customer cards keep provisioning, filtering and status actions usable in both themes", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const plan = { id: "growth", name: "GROWTH", displayName: "Growth", priceInPaisa: 599900, billingCycle: "MONTHLY", messageQuota: 10000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 0, campaignLimit: 50, features: ["Team inbox", "Campaigns"] };
  const makeCustomer = (id: string, name: string, status = "ACTIVE") => ({ id, name, status, createdAt: "2026-11-01T00:00:00Z", loginUrl: `${origin}/login`, primaryAdmin: { id: `${id}-admin`, name: `${name} Owner`, email: `${id}@example.test`, status: "ACTIVE", emailVerified: "2026-11-01T00:00:00Z", lastLoginAt: "2026-11-19T00:00:00Z" }, messageQuotaPerMonth: 10000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 0, campaignLimit: 50, _count: { contacts: 750, users: 2, campaigns: 4 }, subscriptions: [{ id: `${id}-subscription`, status: "ACTIVE", currentPeriodEnd: "2026-12-01T00:00:00Z", plan }] });
  let customers = [makeCustomer("studio", "Studio Bloom"), makeCustomer("care", "Care Clinic", "SUSPENDED")];
  let created: Record<string, unknown> | null = null;
  let renewalApproval: unknown;
  const renewalTerms = { subscriptionId: "new-subscription", planId: "growth", currentPeriodEnd: "2026-12-01T00:00:00.000Z", level: "FULL", chargedPaise: 2175, funding: "WALLET" };
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "partner-fixture");
    localStorage.setItem("nx-theme", "light");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "partner", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Partner Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/partner/menu-config") return success(null);
    if (url.pathname === "/api/v1/partner/plans") return success([plan]);
    if (url.pathname === "/api/v1/partner/customers" && request.method() === "GET") return success(customers);
    if (url.pathname === "/api/v1/partner/customers" && request.method() === "POST") {
      created = request.postDataJSON();
      const customer = makeCustomer("new", String(created!.name));
      customers = [...customers, customer];
      return success({ tenant: { name: customer.name }, admin: { email: created!.adminEmail }, loginUrl: customer.loginUrl });
    }
    if (url.pathname === "/api/v1/partner/customers/studio/status") {
      customers = customers.map((customer) => customer.id === "studio" ? { ...customer, status: request.postDataJSON().status } : customer);
      return success(customers[0]);
    }
    if (url.pathname === "/api/v1/partner/customers/new/renew") {
      if (request.method() === "GET") return success({ terms: renewalTerms, planName: "Growth" });
      renewalApproval = request.postDataJSON();
      return success({ charge: { chargedPaise: renewalTerms.chargedPaise } });
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/partner/customers");
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  await expect(page.getByText("Studio Bloom", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add customer", exact: true })).toHaveCSS("min-height", "48px");
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-light.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("combobox", { name: "Filter customers by status" }).selectOption("SUSPENDED");
  await expect(page.getByText("Studio Bloom", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Care Clinic", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Filter customers by status" }).selectOption("ALL");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("tr").filter({ has: page.getByText("Studio Bloom", { exact: true }) }).getByRole("button", { name: "Suspend", exact: true }).click();
  await expect(page.locator("tr").filter({ has: page.getByText("Studio Bloom", { exact: true }) }).getByRole("button", { name: "Reactivate", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Add customer", exact: true }).click();
  await page.getByLabel("Business name", { exact: true }).fill("North Studio");
  await page.getByLabel("Admin name", { exact: true }).fill("North Owner");
  await page.getByLabel("Admin email", { exact: true }).fill("north@example.test");
  await page.getByLabel("Temporary password", { exact: true }).fill("Temporary123!");
  await page.getByRole("button", { name: "Create customer", exact: true }).click();
  await expect(page.getByText("Created North Studio", { exact: true })).toBeVisible();
  expect(created).toMatchObject({ name: "North Studio", adminEmail: "north@example.test", planId: "growth", seedStarterPack: true });

  const renew = page.locator("tr").filter({ has: page.getByText("North Studio", { exact: true }) }).getByRole("button", { name: "Review renewal" });
  const cancelledQuote = page.waitForEvent("dialog").then(async (dialog) => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  await renew.click();
  expect(await cancelledQuote).toContain("Partner wallet charge ₹21.75.");
  expect(renewalApproval).toBeUndefined();
  page.once("dialog", (dialog) => dialog.accept());
  await renew.click();
  await expect(page.getByText(/Renewed North Studio\. Paid from your partner wallet/)).toBeVisible();
  expect(renewalApproval).toEqual({ expectedQuote: renewalTerms });

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator(".nx-partner-shell")).toHaveAttribute("data-portal-appearance", "dark");
  await expect(page.locator(".nx-partner-shell")).toHaveCSS("background-color", "rgb(17, 26, 23)");
  await expect(page.locator(".nx-surface").first()).toHaveCSS("border-top-color", "rgb(52, 73, 62)");
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toHaveCSS("color", "rgb(232, 241, 236)");
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toHaveCSS("color", "rgb(232, 241, 236)");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-dark.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("combobox", { name: "Filter customers by status" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-mobile.png"), fullPage: true, animations: "disabled" });
  await page.getByText("Studio Bloom", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-mobile-account.png"), animations: "disabled" });
});
