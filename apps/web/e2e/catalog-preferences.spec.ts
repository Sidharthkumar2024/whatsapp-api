import { expect, test } from "@playwright/test";

test("Catalog settings save and reload against the selected number", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const requests: Array<{ path: string; values: unknown }> = [];
  const main = { catalogVisible: true, cartEnabled: true };
  let support = { catalogVisible: false, cartEnabled: true };
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "catalog-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/v1/")) return new URL(request.url()).origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (path) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
      case "/api/v1/commerce/catalogs": return success([]);
      case "/api/v1/whatsapp/numbers": return success([
        { id: "main", label: "Main", status: "ACTIVE", isPrimary: true },
        { id: "support", label: "Support", status: "ACTIVE", isPrimary: false },
        { id: "retired", label: "Retired", status: "DISABLED", isPrimary: false },
      ]);
      case "/api/v1/commerce/numbers/main/preferences": return success(main);
      case "/api/v1/commerce/numbers/support/preferences":
        if (request.method() === "PATCH") {
          support = request.postDataJSON();
          requests.push({ path, values: support });
        }
        return success(support);
      default: return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });

  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/commerce");
  const settings = page.getByRole("region", { name: "WhatsApp catalog settings" });
  const number = settings.getByRole("combobox", { name: "WhatsApp number" });
  const catalog = settings.getByRole("switch", { name: "Show the catalog on your WhatsApp profile" });
  const cart = settings.getByRole("switch", { name: "Let customers add to cart and send orders" });
  const save = settings.getByRole("button", { name: "Save commerce settings" });
  await expect(number).toHaveValue("main");
  await expect(catalog).toBeChecked();
  await expect(save).toBeDisabled();
  await expect(number.getByRole("option", { name: "Retired" })).toHaveCount(0);
  await number.selectOption("support");
  await expect(catalog).not.toBeChecked();
  await cart.uncheck();
  await save.click();
  await expect(settings.getByRole("status")).toHaveText("Commerce settings confirmed by Meta.");
  expect(requests).toEqual([{ path: "/api/v1/commerce/numbers/support/preferences", values: { catalogVisible: false, cartEnabled: false } }]);
  await number.selectOption("main");
  await expect(cart).toBeChecked();
  await number.selectOption("support");
  await expect(cart).not.toBeChecked();
});
