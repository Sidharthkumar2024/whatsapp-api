import { expect, test, type Page } from "@playwright/test";
import { openInboxFilters } from "./helpers";

async function inboxFixture(page: Page, baseURL: string, options: { expired?: boolean; channel?: string; failCreate?: boolean; createError?: { status: number; code: string; message: string } } = {}) {
  const origin = new URL(baseURL).origin;
  const creates: Array<{ conversationId: string; body: unknown }> = [];
  const refreshes: Array<{ conversationId: string; orderId: string }> = [];
  let authRefreshes = 0;
  const timestamp = new Date(Date.now() - (options.expired ? 48 : 1) * 60 * 60 * 1000).toISOString();
  const conversations = ["a", "b"].map((id) => ({ id, channel: options.channel ?? "WHATSAPP", isActive: true, lastMessageAt: timestamp, lastInboundAt: timestamp, unreadCount: 0, labels: [], agent: null, contact: { id: `contact-${id}`, name: `Customer ${id.toUpperCase()}`, phoneNumber: id === "a" ? "+12025550101" : "+12025550102" }, messages: [] as Array<{ id: string; content: string; direction: string; createdAt: string; status: string }> }));
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "inbox-payment-fixture");
    localStorage.setItem("nx_refresh", "local-refresh-fixture");
    localStorage.setItem("nx-theme", "light");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin && !url.pathname.startsWith("/realtime") ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "operator", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Operator", email: "operator@example.test" } });
    if (url.pathname === "/api/v1/auth/refresh") { authRefreshes += 1; return success({ accessToken: "new-token", refreshToken: "new-refresh" }); }
    if (url.pathname === "/api/v1/whatsapp/numbers") return success([]);
    if (url.pathname === "/api/v1/inbox-settings") return success({ autoAssign: false });
    if (url.pathname === "/api/v1/conversations") return success(conversations);
    const match = /^\/api\/v1\/conversations\/([ab])(?:\/(.*))?$/.exec(url.pathname);
    if (match) {
      const [, id, action] = match;
      const conversation = conversations.find((item) => item.id === id)!;
      if (!action) return success(conversation);
      if (action === "payment-link") {
        creates.push({ conversationId: id, body: request.postDataJSON() });
        if (options.createError) return route.fulfill({ status: options.createError.status, headers, json: { success: false, error: options.createError } });
        if (options.failCreate) return route.fulfill({ status: 401, headers, json: { success: false, error: { code: "TOKEN_EXPIRED", message: "Sign in again to continue." } } });
        conversation.messages.push({ id: "payment-message", content: "Service balance\nAmount: ₹499.50\nPay securely here: https://rzp.io/l/fixture", direction: "OUTBOUND", createdAt: new Date().toISOString(), status: "SENT" });
        return success({ orderId: `order-${id}`, paymentLinkId: `plink-${id}`, paymentLinkUrl: "https://rzp.io/l/fixture", messageId: "payment-message" });
      }
      if (action?.startsWith("payment-link/") && action.endsWith("/refresh")) {
        const orderId = action.split("/")[1];
        refreshes.push({ conversationId: id, orderId });
        if (orderId === "foreign-order") return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Order not found for this conversation." } } });
        return success({ orderId, orderStatus: "PAID", linkStatus: "paid" });
      }
      if (action === "customer-activity") return success({ orders: [], appointments: [], deals: [] });
      return success([]);
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return { creates, refreshes, authRefreshes: () => authRefreshes };
}

async function openPayment(page: Page, customer = "A") {
  await page.getByRole("button", { name: new RegExp(`Customer ${customer}`) }).click();
  await page.getByRole("button", { name: "Request payment", exact: true }).click();
  return page.getByRole("dialog", { name: "Request payment", exact: true });
}

test("Inbox payment requires explicit review/send and uses provider refresh for the selected order", async ({ page, baseURL }) => {
  const fixture = await inboxFixture(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/inbox");
  await openInboxFilters(page);
  await page.getByRole("button", { name: "Toggle theme", exact: true }).click();
  let dialog = await openPayment(page);
  await dialog.getByLabel("Amount (INR)", { exact: true }).fill("499.501");
  await dialog.getByLabel("Payment description", { exact: true }).fill("Service balance");
  await dialog.getByRole("button", { name: "Review payment request", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("up to two decimal places");
  expect(fixture.creates).toHaveLength(0);
  await dialog.getByLabel("Amount (INR)", { exact: true }).fill("499.50");
  await dialog.getByRole("button", { name: "Review payment request", exact: true }).click();
  await expect(dialog.getByRole("region", { name: "Review payment request" })).toContainText("₹499.50");
  expect(fixture.creates).toHaveLength(0);
  await dialog.screenshot({ path: test.info().outputPath("nexa-inbox-payment-review-dark.png"), animations: "disabled" });
  await dialog.getByRole("button", { name: "Send payment request", exact: true }).dblclick();
  await expect(dialog.getByRole("heading", { name: "Payment link submitted", exact: true })).toBeVisible();
  expect(fixture.creates).toEqual([{ conversationId: "a", body: { amount: 49950, currency: "INR", description: "Service balance" } }]);
  await dialog.getByRole("button", { name: "Refresh payment status", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("paid");
  expect(fixture.refreshes).toEqual([{ conversationId: "a", orderId: "order-a" }]);
  await dialog.getByLabel("Order reference", { exact: true }).fill("foreign-order");
  await dialog.getByRole("button", { name: "Refresh payment status", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Order not found for this conversation.");
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close payment request" }).click();
  dialog = await openPayment(page, "B");
  await expect(dialog.getByLabel("Order reference", { exact: true })).toHaveValue("");
  await expect(dialog.getByRole("heading", { name: "Payment link submitted", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close payment request" }).click();
  dialog = await openPayment(page, "A");
  await expect(dialog.getByRole("heading", { name: "Payment link submitted", exact: true })).toBeVisible();
});

test("Expired WhatsApp window blocks a new request while allowing an existing order status check", async ({ page, baseURL }) => {
  const fixture = await inboxFixture(page, baseURL!, { expired: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/inbox");
  const dialog = await openPayment(page);
  await expect(dialog.getByLabel("Amount (INR)", { exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Review payment request", exact: true })).toBeDisabled();
  await dialog.getByLabel("Order reference", { exact: true }).fill("existing-order");
  await dialog.getByRole("button", { name: "Refresh payment status", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("paid");
  expect(fixture.creates).toHaveLength(0);
  expect(fixture.refreshes).toEqual([{ conversationId: "a", orderId: "existing-order" }]);
  await expect.poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.screenshot({ path: test.info().outputPath("nexa-inbox-payment-mobile.png"), animations: "disabled" });
});

test("An unconfirmed create is not replayed and stays check-required after reopening", async ({ page, baseURL }) => {
  const fixture = await inboxFixture(page, baseURL!, { failCreate: true });
  await page.goto("/inbox");
  let dialog = await openPayment(page);
  await dialog.getByLabel("Amount (INR)", { exact: true }).fill("499.50");
  await dialog.getByLabel("Payment description", { exact: true }).fill("Service balance");
  await dialog.getByRole("button", { name: "Review payment request", exact: true }).click();
  await dialog.getByRole("button", { name: "Send payment request", exact: true }).click();
  await expect(dialog.getByText("Check before creating another request", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Send payment request", exact: true })).toHaveCount(0);
  expect(fixture.creates).toHaveLength(1);
  expect(fixture.authRefreshes()).toBe(0);
  await dialog.getByRole("button", { name: "Close payment request" }).click();
  await page.getByRole("button", { name: "Request payment", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Request payment", exact: true });
  await expect(dialog.getByText("Check before creating another request", { exact: true })).toBeVisible();
  expect(fixture.creates).toHaveLength(1);
});

test("Request payment is not offered on an Instagram conversation", async ({ page, baseURL }) => {
  await inboxFixture(page, baseURL!, { channel: "INSTAGRAM" });
  await page.goto("/inbox");
  await page.getByRole("button", { name: /Customer A/ }).click();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Request payment", exact: true })).toHaveCount(0);
});

test("A server consent rejection is shown without a sent or paid claim", async ({ page, baseURL }) => {
  const fixture = await inboxFixture(page, baseURL!, { createError: { status: 403, code: "FORBIDDEN", message: "This contact has opted out of WhatsApp messages." } });
  await page.goto("/inbox");
  const dialog = await openPayment(page);
  await dialog.getByLabel("Amount (INR)", { exact: true }).fill("100");
  await dialog.getByLabel("Payment description", { exact: true }).fill("Service balance");
  await dialog.getByRole("button", { name: "Review payment request", exact: true }).click();
  await dialog.getByRole("button", { name: "Send payment request", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("This contact has opted out");
  await expect(dialog.getByRole("heading", { name: "Payment link submitted", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("status")).toHaveCount(0);
  expect(fixture.creates).toHaveLength(1);
});
