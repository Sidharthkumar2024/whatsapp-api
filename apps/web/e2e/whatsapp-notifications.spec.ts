import { expect, test, type Page } from "@playwright/test";

const template = { kind: "LOGIN", name: "account_alert_sign_in", bodyText: "Hi {{1}}, signed in at {{2}} from {{3}}. Not you?", samples: ["Asha", "2 pm", "203.0.113.10"], language: "en" };

async function mock(page: Page, baseURL: string, failSave = false) {
  const origin = new URL(baseURL).origin;
  const calls: string[] = [];
  let status: string | null = null;
  let preference = { phoneNumber: "+919876543210", loginAlerts: false };
  await page.addInitScript(() => localStorage.setItem("nx_access", "alerts-fixture-token"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() !== "GET") calls.push(`${request.method()} ${path}`);
    if (path === "/api/v1/auth/me") return ok({ user: { id: "u1", tenantId: "t1", name: "Asha", email: "a@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/whatsapp-notifications" && request.method() === "PUT") {
      if (failSave) return route.fulfill({ status: 400, headers, json: { success: false, error: { code: "BAD_REQUEST", message: "Enter one valid WhatsApp number." } } });
      preference = request.postDataJSON();
      return ok(preference);
    }
    if (path === "/api/v1/whatsapp-notifications") {
      return ok({ preference, costCredits: 1, platformAvailable: false, templateAvailability: {}, deliveries: [], ownNumber: { connected: true, templates: [{ ...template, id: status ? "tpl-1" : null, status, reason: null }] } });
    }
    if (path === "/api/v1/templates" && request.method() === "POST") { status = "DRAFT"; return ok({ id: "tpl-1", status }); }
    if (path === "/api/v1/templates/tpl-1/submit") { status = "SUBMITTED"; return ok({ id: "tpl-1", status }); }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Outside this fixture." } } });
  });
  return calls;
}

test("saving shows one card in view, and the alert message can be sent to Meta for approval", async ({ page, baseURL }) => {
  const calls = await mock(page, baseURL!);
  await page.goto("/settings/whatsapp-notifications");
  await page.getByRole("switch", { name: "Successful login" }).setChecked(true, { force: true });
  await page.getByRole("button", { name: "Save preferences" }).click();
  const card = page.locator("[data-save-toast] [data-tone]");
  await expect(card).toHaveAttribute("data-tone", "success");
  await expect(card).toContainText("Saved successfully");
  await expect(card).toBeInViewport();

  await page.getByRole("button", { name: "Set up alert messages" }).click();
  await expect(page.getByText("Waiting for Meta approval").first()).toBeVisible();
  expect(calls.filter((call) => call.includes("/templates"))).toEqual(["POST /api/v1/templates", "POST /api/v1/templates/tpl-1/submit"]);
  await expect(page.getByRole("button", { name: "Set up alert messages" })).toHaveCount(0);
});

test("a failed save shows the reason, never success", async ({ page, baseURL }) => {
  await mock(page, baseURL!, true);
  await page.goto("/settings/whatsapp-notifications");
  await page.getByRole("button", { name: "Save preferences" }).click();
  const card = page.locator("[data-save-toast] [data-tone]");
  await expect(card).toHaveAttribute("data-tone", "error");
  await expect(card).toContainText("Enter one valid WhatsApp number.");
  await page.getByRole("button", { name: "Close message" }).click();
  await expect(card).toHaveCount(0);
});
