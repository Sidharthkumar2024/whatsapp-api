import { expect, test } from "@playwright/test";

test("SMS keeps the entered message when the gateway rejects it", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let sendCount = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "sms-owner-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "preview", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" }, access: null, features: {}, products: {} });
    if (path === "/api/v1/sms/config") return ok({ provider: "GENERIC", enabled: true });
    if (path === "/api/v1/sms/messages" || path === "/api/v1/segments") return ok([]);
    if (path === "/api/v1/sms/send") {
      sendCount += 1;
      return ok({
        id: String(sendCount),
        to: "+12025550101",
        body: "Test SMS draft",
        segments: 1,
        status: sendCount === 1 ? "FAILED" : "SENT",
        error: sendCount === 1 ? "Gateway responded 403" : null,
        createdAt: "2026-08-20T00:00:00.000Z",
      });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this local fixture." } } });
  });
  await page.goto("/sms");
  await page.getByPlaceholder("Recipient (e.g. +919876543210)").fill("+12025550101");
  const message = page.getByRole("textbox", { name: "Test message", exact: true });
  await message.fill("Test SMS draft");
  const send = page.getByRole("button", { name: "Send SMS", exact: true });
  await send.click();
  await expect(page.getByRole("alert").filter({ hasText: "The SMS gateway did not accept this message" })).toBeVisible();
  await expect(message).toHaveValue("Test SMS draft");
  await expect(page.getByRole("region", { name: "Send a test SMS", exact: true }).getByText("FAILED", { exact: true })).toBeVisible();

  await send.click();
  await expect(page.getByRole("status").filter({ hasText: "SMS accepted by the gateway." })).toBeVisible();
  await expect(message).toHaveValue("");
  await expect(page.getByRole("region", { name: "Send a test SMS", exact: true }).getByText("SENT", { exact: true })).toBeVisible();
  expect(sendCount).toBe(2);
});
