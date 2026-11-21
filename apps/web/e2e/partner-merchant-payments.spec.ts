import { expect, test, type Locator, type Page } from "@playwright/test";

type Checkout = { id: string; planId: string; gateway: string; status: string; amountInPaisa: number; paymentUrl: string | null; createdAt: string };
const planId = "cm0plan0000000000000000001";
const credentialId = "cm0merchant000000000000001";
const checkoutId = "cm0checkout000000000000001";

async function readableButton(button: Locator) {
  await expect(button).toBeEnabled();
  const ratio = await button.evaluate(element => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const foreground = rgb(getComputedStyle(element).color);
    let current: Element | null = element;
    let background: number[] = [];
    while (current) {
      background = rgb(getComputedStyle(current).backgroundColor);
      if (background.length === 3 || background[3] === 1) break;
      current = current.parentElement;
    }
    const luminance = (channels: number[]) => channels.slice(0, 3).map(channel => channel / 255).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const first = luminance(foreground); const second = luminance(background.length ? background : [255, 255, 255]);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(48);
}

async function fixture(page: Page, baseURL: string, options: { role?: "WHITE_LABEL_ADMIN" | "BUSINESS_ADMIN"; partnerRole?: string; enabled?: boolean; failCreate?: boolean; failCheck?: boolean; checkouts?: Checkout[] } = {}) {
  const origin = new URL(baseURL).origin;
  const writes: unknown[] = [];
  let saved = false;
  let merchantTaxBps = 0;
  let history = options.checkouts ?? [];
  let checks = 0;
  await page.addInitScript(() => { localStorage.setItem("nx_access", "merchant-ui-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const fail = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { message } } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "fixture-user", tenantId: "fixture-tenant", name: "Fixture owner", email: "owner@example.test", role: options.role ?? "WHITE_LABEL_ADMIN", partnerRole: options.partnerRole ?? "OWNER" }, features: {} });
    if (url.pathname === "/api/v1/partner-merchant-gateways" && request.method() === "PUT") {
      writes.push(request.postDataJSON()); saved = true; return success({ id: credentialId });
    }
    if (url.pathname === "/api/v1/partner-merchant-gateways/setup") {
      return success({
        onlineCheckoutEnabled: false,
        requiresLiveGateway: true,
        publishedAnnualPrices: 0,
        gateways: saved ? [{ id: credentialId, gateway: "RAZORPAY", enabled: false, mode: "test", keyHint: "rzp_test_fixture", baseUrl: null, issuerName: "Fixture merchant", taxBps: merchantTaxBps }] : [],
      });
    }
    if (url.pathname === `/api/v1/partner-merchant-gateways/${credentialId}/tax` && request.method() === "PATCH") {
      const data = request.postDataJSON();
      writes.push(data);
      merchantTaxBps = data.taxBps;
      return success({ id: credentialId, gateway: "RAZORPAY", enabled: false, mode: "test", keyHint: "rzp_test_fixture", baseUrl: null, issuerName: "Fixture merchant", taxBps: merchantTaxBps });
    }
    if (url.pathname === "/api/v1/partner-retail-checkouts") {
      if (request.method() === "POST") {
        writes.push(request.postDataJSON());
        history = [{ id: checkoutId, planId, gateway: "RAZORPAY", status: "CREATED", amountInPaisa: 118000, paymentUrl: null, createdAt: "2026-11-20T00:00:00Z" }];
        return options.failCreate ? fail("The provider timed out. Check payment history before paying again.") : success(history[0]);
      }
      return success({ enabled: options.enabled ?? true, plans: [
        { id: planId, displayName: "Current annual plan", priceInPaisa: 100000, billingCycle: "annual", checkoutAvailable: true },
        { id: "different-plan", displayName: "Another plan", priceInPaisa: 200000, billingCycle: "annual", checkoutAvailable: false },
      ], gateways: [{ id: credentialId, gateway: "RAZORPAY", taxBps: 1800 }], checkouts: history });
    }
    if (url.pathname === `/api/v1/partner-retail-checkouts/${checkoutId}/check-status`) {
      checks += 1;
      if (options.failCheck && checks === 1) return fail("Temporarily unable to verify payment. Try again.");
      history = history.map(row => ({ ...row, status: "REVIEW", paymentUrl: null }));
      return success(history[0]);
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Fixture route unavailable" } } });
  });
  return writes;
}

test("partner owner saves without enabling wallet charges and secrets clear after save", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!);
  await page.goto("/partner/payment-gateways");
  await expect(page.getByRole("heading", { name: "Payment gateways", exact: true })).toBeVisible();
  const setup = page.getByRole("region", { name: "Customer checkout setup" });
  await expect(setup).toContainText("Awaiting platform activation");
  await expect(setup).toContainText("Live merchant gateway");
  await expect(setup).toContainText("Setup required");
  await expect(setup.getByRole("link", { name: "Manage customer prices" })).toHaveAttribute("href", "/partner/pricing");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  for (const checkbox of await page.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
  await page.getByRole("textbox", { name: "Key ID", exact: true }).fill("rzp_test_fixture");
  await page.getByLabel("Key secret", { exact: true }).fill("fixture-private-api-secret");
  await page.getByLabel("Webhook signing secret", { exact: true }).fill("fixture-private-webhook-secret");
  await page.getByRole("textbox", { name: "Invoice issuer legal name" }).fill("Fixture merchant");
  await page.getByRole("textbox", { name: "Applicable tax (%)" }).fill("0");
  await page.getByRole("button", { name: "Save gateway" }).click();
  await expect(page.getByRole("status")).toContainText("Gateway saved.");
  expect(writes).toEqual([expect.objectContaining({ gateway: "RAZORPAY", mode: "test", enabled: false, autoChargeWholesale: false, taxBps: 0 })]);
  await expect(page.getByLabel("Key secret", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Webhook signing secret", { exact: true })).toHaveValue("");
  await expect(page.getByText("New payments off", { exact: false })).toBeVisible();
  await expect(page.locator("code")).toContainText(`/api/v1/merchant-payment-hooks/${credentialId}`);
  await page.getByRole("button", { name: "Edit checkout tax" }).click();
  await page.getByRole("textbox", { name: "Checkout tax rate (%)", exact: true }).fill("7.25");
  await page.getByRole("button", { name: "Save tax rate" }).click();
  await expect(page.getByRole("status")).toContainText("Tax rate saved for new customer payments.");
  await expect(page.getByText("Tax 7.25%", { exact: false })).toBeVisible();
  expect(writes[1]).toEqual({ taxBps: 725 });
  await expect(page.locator("code")).toContainText(`/api/v1/merchant-payment-hooks/${credentialId}`);
  await readableButton(page.getByRole("button", { name: "Save gateway" }));
  await page.getByRole("heading", { name: "Payment gateways", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("nexa-partner-merchant-gateways.png"), fullPage: true });
});

test("partner admin sees the owner boundary without credential inputs", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, { partnerRole: "ADMIN" });
  await page.goto("/partner/payment-gateways");
  await expect(page.getByText("Only the partner owner can manage merchant payments.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save gateway" })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test("disabled checkout and ineligible plans cannot initiate a customer payment", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, { role: "BUSINESS_ADMIN", enabled: false });
  await page.goto("/billing/partner-payments");
  await expect(page.getByText("Online payments are currently unavailable.", { exact: false })).toBeVisible();
  for (const buy of await page.getByRole("button", { name: "Buy now", exact: true }).all()) await expect(buy).toBeDisabled();
  expect(writes).toHaveLength(0);
});

test("uncertain creation reloads history and check-status retries without another purchase on mobile", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const writes = await fixture(page, baseURL!, { role: "BUSINESS_ADMIN", failCreate: true, failCheck: true });
  await page.goto("/billing/partner-payments");
  const plan = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Current annual plan" }) });
  const unavailable = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Another plan" }) });
  await expect(unavailable.getByRole("button", { name: "Buy now" })).toBeDisabled();
  await plan.getByRole("button", { name: "Buy now" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "provider timed out" })).toBeVisible();
  const history = page.getByRole("region", { name: "Payment history" });
  await expect(history).toContainText("Payment request created");
  await expect(plan.getByRole("button", { name: "Buy now" })).toBeDisabled();
  expect(writes).toEqual([expect.objectContaining({ planId, credentialId, expectedAmountInPaisa: 118000, idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/) })]);
  await history.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Temporarily unable to verify payment" })).toBeVisible();
  await history.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByRole("status")).toContainText("Payment received. Contact your provider about activation before paying again.");
  await expect(history).toContainText("Payment received · Activation pending");
  await expect(plan.getByRole("button", { name: "Buy now" })).toBeDisabled();
  await expect(history.getByRole("link", { name: "Continue payment" })).toHaveCount(0);
  await readableButton(history.getByRole("button", { name: "Check status" }));
  expect(writes).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({ path: test.info().outputPath("nexa-partner-retail-checkout-mobile.png"), fullPage: true });
});
