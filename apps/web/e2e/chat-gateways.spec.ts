import { expect, test } from "@playwright/test";

const NAMES = { RAZORPAY: "Razorpay", CASHFREE: "Cashfree", PHONEPE: "PhonePe", PAYU: "PayU", STRIPE: "Stripe" };

for (const theme of ["light", "dark"]) {
  test(`a business connects its own gateway for chat links (${theme})`, async ({ page, baseURL }) => {
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
    const connected = new Set<string>();
    const sent: unknown[] = [];
    const rows = () => Object.entries(NAMES).map(([gateway, name]) => ({ gateway, name, connected: connected.has(gateway), active: connected.has(gateway), live: connected.has(gateway) ? false : null, keyHint: connected.has(gateway) ? "••••1234" : null }));
    await page.addInitScript((value) => { localStorage.setItem("nx_access", "gateway-fixture"); localStorage.setItem("nx-theme", value); }, theme);
    await page.route("**/api/v1/**", route => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const path = new URL(request.url()).pathname;
      const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      if (path === "/api/v1/auth/me") return ok({ user: { id: "u1", tenantId: "t1", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
      if (path === "/api/v1/user-features") return ok({ features: { integrations: true, commerce: true } });
      if (path === "/api/v1/chat-payment-gateways") {
        if (request.method() === "POST") { sent.push(request.postDataJSON()); connected.add("PHONEPE"); }
        return ok(rows());
      }
      return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Not in this fixture." } } });
    });
    await page.goto("/commerce/payments");
    // Logos sit on white in both themes.
    await expect(page.locator('[data-integration-logo="PHONEPE"]').first()).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.getByRole("button", { name: "Connect PhonePe" }).click();
    const dialog = page.getByRole("dialog", { name: "Connect PhonePe" });
    await dialog.getByLabel("Account mode").selectOption("test");
    await dialog.getByLabel("Client ID", { exact: true }).fill("fixture-id");
    await dialog.getByLabel("Client secret").fill("fixture-secret");
    await dialog.getByRole("button", { name: "Test and connect" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("In use")).toBeVisible();
    expect(sent).toEqual([{ gateway: "PHONEPE", live: false, keyId: "fixture-id", secret: "fixture-secret", clientVersion: "1" }]);
  });
}
