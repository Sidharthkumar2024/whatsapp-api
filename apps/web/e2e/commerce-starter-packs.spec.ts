import { expect, test, type Page } from "@playwright/test";
import { getCommerceStarterCatalog, type CommerceStarterProvider } from "@nexaflow/shared";

const providers = [
  { id: "shopify", name: "Shopify" },
  { id: "woocommerce", name: "WooCommerce" },
  { id: "shiprocket", name: "Shiprocket" },
] as const;

async function mockIntegrations(page: Page, baseURL: string, options: { failFirst?: boolean; flows?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const submissions: Array<{ provider: CommerceStarterProvider; items: string[] }> = [];
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "starter-pack-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (path) {
      case "/api/v1/auth/me":
        return success({
          user: { id: "fixture-user", tenantId: "fixture-tenant", name: "Demo Admin", email: "demo@example.test", role: "BUSINESS_ADMIN" },
          features: { integrations: true, flows: options.flows ?? true },
        });
      case "/api/v1/integrations/catalog":
        return success(providers.map(({ id, name }) => ({
          provider: id.toUpperCase(), name, category: "ecommerce",
          authType: "webhook", description: `Connect ${name}`, supportedDirections: [], codeComplete: true,
        })));
      case "/api/v1/integrations": return success([]);
      case "/api/v1/integrations/oauth/readiness": return success({});
    }
    const provider = providers.find(({ id }) => path === `/api/v1/integrations/${id}/automation-starters/import`);
    if (!provider || request.method() !== "POST") return route.fulfill({ status: 404, headers, json: { success: false } });
    const { items } = request.postDataJSON();
    submissions.push({ provider: provider.id, items });
    if (options.failFirst && submissions.length === 1) {
      return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Import is temporarily unavailable." } } });
    }
    return success({
      items: getCommerceStarterCatalog(provider.id).filter(({ id }) => items.includes(id)).map(({ id, kind }, index) => ({
        id, kind, resourceId: `saved-${id}`, created: index > 0,
      })),
    });
  });
  return submissions;
}

for (const provider of providers) {
  test(`${provider.name} starter pack imports every selected group in one request`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: provider.id === "shopify" ? 390 : 1440, height: 860 });
    const submissions = await mockIntegrations(page, baseURL!);
    await page.goto("/dashboard/integrations", { waitUntil: "domcontentloaded" });
    const trigger = page.getByRole("button", { name: `Import ${provider.name} starter pack` });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: `${provider.name} starter pack` });
    const catalog = getCommerceStarterCatalog(provider.id);
    const all = dialog.getByRole("checkbox", { name: "Select all starters" });
    await expect(all).toBeChecked();
    await expect(dialog.getByText(`${catalog.length} selected`, { exact: true })).toBeVisible();
    await expect(dialog.getByText("New items are saved as drafts", { exact: false })).toBeVisible();
    for (const kind of ["WhatsApp templates", "Chatbots", "WhatsApp forms"]) {
      await expect(dialog.getByRole("group", { name: kind })).toBeVisible();
    }
    await dialog.getByRole("button", { name: "Import selected drafts" }).click();
    await expect(dialog.getByRole("status")).toContainText(`${catalog.length - 1} drafts created · 1 already in your workspace`);
    expect(submissions).toEqual([{ provider: provider.id, items: catalog.map(({ id }) => id) }]);
    const template = catalog.find(({ kind }) => kind === "template")!;
    const chatbot = catalog.find(({ kind }) => kind === "chatbot")!;
    await expect(dialog.getByRole("link", { name: template.title, exact: true })).toHaveAttribute("href", `/dashboard/templates?draft=saved-${template.id}`);
    await expect(dialog.getByRole("link", { name: chatbot.title, exact: true })).toHaveAttribute("href", `/flows/saved-${chatbot.id}/edit`);
    await expect(dialog.getByRole("link", { name: "Open WhatsApp forms" })).toHaveAttribute("href", "/whatsapp-forms");
    const width = await page.locator("html").evaluate((html) => ({ scroll: html.scrollWidth, viewport: window.innerWidth }));
    expect(width.scroll).toBeLessThanOrEqual(width.viewport);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test("Starter pack preserves the selected items when the import must be retried", async ({ page, baseURL }) => {
  const submissions = await mockIntegrations(page, baseURL!, { failFirst: true, flows: false });
  await page.goto("/integrations", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Import WooCommerce starter pack" }).click();
  const dialog = page.getByRole("dialog", { name: "WooCommerce starter pack" });
  await expect(dialog.getByRole("group", { name: "Chatbots" })).toHaveCount(0);
  const all = dialog.getByRole("checkbox", { name: "Select all starters" });
  const formGroup = dialog.getByRole("group", { name: "WhatsApp forms" });
  const templateGroup = dialog.getByRole("group", { name: "WhatsApp templates" });
  const submit = dialog.getByRole("button", { name: "Import selected drafts" });
  await all.press("Space");
  await expect(submit).toBeDisabled();
  await formGroup.getByRole("checkbox", { name: "Select all WhatsApp forms" }).press("Space");
  const template = getCommerceStarterCatalog("woocommerce").find(({ kind }) => kind === "template")!;
  await templateGroup.getByRole("checkbox", { name: template.title, exact: true }).press("Space");
  await expect.poll(() => all.evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(true);
  await submit.click();
  await expect(dialog.getByRole("alert")).toHaveText("Import is temporarily unavailable.");
  await expect(templateGroup.getByRole("checkbox", { name: template.title, exact: true })).toBeChecked();
  await submit.click();
  await expect(dialog.getByRole("status")).toContainText("1 already in your workspace");
  const items = getCommerceStarterCatalog("woocommerce").filter(({ id, kind }) => id === template.id || kind === "form").map(({ id }) => id);
  expect(submissions).toEqual([{ provider: "woocommerce", items }, { provider: "woocommerce", items }]);
});
