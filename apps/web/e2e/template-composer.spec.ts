import { expect, test } from "@playwright/test";

test("template composer shows draft readiness and saves a reviewable draft without publishing", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: Array<{ path: string; payload: unknown }> = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "template-composer-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === "https://media.example.test/sample.png") {
      const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH0EAAAAASUVORK5CYII=", "base64");
      return route.fulfill({ body: image, contentType: "image/png" });
    }
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: {
      id: "owner", tenantId: "tenant", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN",
    } });
    if (request.method() === "POST" && url.pathname.startsWith("/api/v1/templates")) {
      writes.push({ path: url.pathname, payload: request.postDataJSON() });
      return success({ id: "order-template" });
    }
    if (url.pathname === "/api/v1/templates") return success([]);
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside fixture scope." } } });
  });

  await page.goto("/templates/create", { waitUntil: "domcontentloaded" });
  const basics = page.getByRole("region", { name: "Template basics" });
  const category = basics.getByRole("group", { name: "Category" });
  await expect(category.getByRole("button", { name: "Utility" })).toContainText("Order updates");
  await basics.getByRole("textbox", { name: "Template name" }).fill("order_ready");
  await basics.getByRole("combobox", { name: "Language" }).selectOption("hi");
  await category.getByRole("button", { name: "Utility" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "order_ready", exact: true })).toBeVisible();
  await expect(page.getByText("Hindi · Utility · Standard", { exact: true })).toBeVisible();
  const editor = page.getByRole("region", { name: "Message editor" });
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(editor.getByText("Add the message body.")).toBeVisible();
  await editor.getByRole("combobox", { name: "Header type" }).selectOption("IMAGE");
  await editor.getByRole("textbox", { name: "Header sample media URL" }).fill("https://media.example.test/sample.png");
  await expect.poll(() => preview.getByRole("img", { name: "Sample image" }).evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1);
  await editor.getByRole("combobox", { name: "Header type" }).selectOption("TEXT");
  await editor.getByRole("textbox", { name: "Header text" }).fill("Order {{1}}");
  await editor.getByRole("textbox", { name: "Template body" }).fill("Hi {{1}}, your order is ready.");
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  await save.click();
  await expect(editor.getByRole("alert")).toContainText("Add an example for the header variable.");
  await expect(editor.getByRole("alert")).toContainText("Add an example for each body variable.");
  expect(writes).toEqual([]);
  await editor.getByLabel("Header {{1}}").fill("1048");
  await editor.getByLabel("Body {{1}}").fill("Asha");
  await expect(preview).toContainText("Order 1048");
  await expect(preview).toContainText("Hi Asha, your order is ready.");
  await expect(page.getByText("Ready for review", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Publish|Submit to Meta/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await save.click();
  await expect(page).toHaveURL(/\/templates\?draft=order-template$/, { timeout: 15_000 });
  expect(writes).toEqual([{ path: "/api/v1/templates", payload: expect.objectContaining({
    name: "order_ready", language: "hi", category: "UTILITY", templateType: "CUSTOM",
    headerType: "TEXT", headerText: "Order {{1}}", bodyText: "Hi {{1}}, your order is ready.",
    samples: { header: "1048", body: ["Asha"] },
  }) }]);
});
