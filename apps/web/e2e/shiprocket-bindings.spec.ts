import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, failFirst = false) {
  const origin = new URL(baseURL).origin;
  const saved: unknown[] = [];
  await page.addInitScript(() => { localStorage.setItem("nx_access", "shipment-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me": return success({ user: { id: "admin", tenantId: "tenant", role: "BUSINESS_ADMIN", name: "Admin", email: "admin@example.test" }, features: { integrations: true, flows: true } });
      case "/api/v1/integrations/catalog": return success([{ provider: "SHIPROCKET", name: "Shiprocket", category: "ecommerce", authType: "webhook", description: "Shipment updates", supportedDirections: ["IMPORT"], codeComplete: true }]);
      case "/api/v1/integrations": return success([{ id: "sr1", provider: "SHIPROCKET", label: "My shipments", status: "CONNECTED", authMethod: "WEBHOOK_SECRET", syncMode: "IMPORT", consecutiveFailures: 0 }]);
      case "/api/v1/integrations/oauth/readiness": return success({});
      case "/api/v1/commerce/orders": return success([{ id: "local-order-42", contactId: "contact-1", status: "PLACED", total: 125000, currency: "INR" }, { id: "cancelled-order", contactId: "contact-2", status: "CANCELLED", total: 1000, currency: "INR" }]);
      case "/api/v1/integrations/sr1/shiprocket/shipment-options":
        expect(url.searchParams.get("orderId")).toBe("local-order-42");
        return success([{ id: "chat-sales", contact: { name: "Asha" }, wabaNumber: { label: "Sales", displayPhoneNumber: "+12025550100" } }]);
      case "/api/v1/integrations/sr1/shiprocket/shipments":
        if (request.method() === "POST") {
          saved.push(request.postDataJSON());
          if (failFirst && saved.length === 1) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Please retry the shipment binding." } } });
          return success({ id: "binding1", ...request.postDataJSON(), awb: "AWB42" });
        }
        return success([]);
      case "/api/v1/integrations/sr1/shiprocket/shipments/binding1": return success(null);
      default: return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Fixture route unavailable" } } });
    }
  });
  return saved;
}

test("Shiprocket safely links a selected customer order and number, preserves draft activation and unlinks", async ({ page, baseURL }) => {
  const saved = await fixture(page, baseURL!);
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Link customer shipments" }).click();
  const dialog = page.getByRole("dialog", { name: "Link customer shipments" });
  const order = dialog.getByRole("combobox", { name: "Customer order" });
  await expect(order.getByRole("option")).toHaveCount(2);
  await order.selectOption("local-order-42");
  const chat = dialog.getByRole("combobox", { name: "Customer WhatsApp chat" });
  await expect(chat.getByRole("option", { name: "Asha · Sales" })).toHaveCount(1);
  await chat.selectOption("chat-sales");
  await dialog.getByRole("textbox", { name: "Shiprocket order reference" }).fill("store-42");
  await dialog.getByRole("textbox", { name: "Tracking number (AWB)" }).fill("awb42");
  await expect(dialog).toContainText("Linking a shipment does not publish drafts or send a message.");
  await dialog.getByRole("button", { name: "Link shipment", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Shipment linked.");
  expect(saved).toEqual([{ orderId: "local-order-42", conversationId: "chat-sales", providerOrderId: "store-42", awb: "awb42" }]);
  await expect(dialog.getByRole("region", { name: "Linked shipments" })).toContainText("AWB42");
  await page.screenshot({ path: test.info().outputPath("nexa-shiprocket-shipment-bindings.png"), fullPage: false });
  await dialog.getByRole("button", { name: "Unlink", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Shipment unlinked.");
  await dialog.getByRole("button", { name: "Close shipment bindings" }).click();
  await expect(dialog).toBeHidden();
});

test("shipment setup keeps entered values after a failed save and fits a phone", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await fixture(page, baseURL!, true);
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Link customer shipments" }).click();
  const dialog = page.getByRole("dialog", { name: "Link customer shipments" });
  await dialog.getByRole("combobox", { name: "Customer order" }).selectOption("local-order-42");
  await dialog.getByRole("combobox", { name: "Customer WhatsApp chat" }).selectOption("chat-sales");
  await dialog.getByRole("textbox", { name: "Shiprocket order reference" }).fill("store-42");
  await dialog.getByRole("textbox", { name: "Tracking number (AWB)" }).fill("AWB42");
  await dialog.getByRole("button", { name: "Link shipment", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Please retry");
  await expect(dialog.getByRole("textbox", { name: "Tracking number (AWB)" })).toHaveValue("AWB42");
  await dialog.getByRole("button", { name: "Link shipment", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Shipment linked.");
  const dimensions = await dialog.evaluate(element => ({ scroll: element.scrollWidth, width: element.clientWidth }));
  expect(dimensions.scroll).toBe(dimensions.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
