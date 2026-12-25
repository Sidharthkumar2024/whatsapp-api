import { expect, test, type Page } from "@playwright/test";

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
  await page.getByRole("tab", { name: "Settings & Integration" }).click();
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
  await cart.press("Space");
  await expect(cart).not.toBeChecked();
  await save.click();
  await expect(settings.getByRole("status")).toHaveText("Commerce settings confirmed by Meta.");
  expect(requests).toEqual([{ path: "/api/v1/commerce/numbers/support/preferences", values: { catalogVisible: false, cartEnabled: false } }]);
  await number.selectOption("main");
  await expect(cart).toBeChecked();
  await number.selectOption("support");
  await expect(cart).not.toBeChecked();
});

test("Catalog retries product loads and keeps an older catalog response off the current screen", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const previous = { id: "previous", name: "Previous catalog", metaCatalogId: null, productCount: 1 };
  const current = { id: "current", name: "Current catalog", metaCatalogId: null, productCount: 0 };
  const products: Array<{ id: string; title: string; retailerId: string; price: number; currency: string; availability: string }> = [];
  let previousRequested = false;
  let attempts = 0;
  let finishPrevious!: () => void;
  const previousResponse = new Promise<void>((resolve) => { finishPrevious = resolve; });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "catalog-products-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
      case "/api/v1/whatsapp/numbers":
        return success([]);
      case "/api/v1/commerce/catalogs":
        return success([previous, { ...current, productCount: products.length }]);
      case "/api/v1/commerce/catalogs/previous/products": {
        previousRequested = true;
        await previousResponse;
        await success([{ title: "Previous product" }]).catch(() => undefined);
        return;
      }
      case "/api/v1/commerce/catalogs/current/products": {
        if (request.method() === "POST") {
          const item = request.postDataJSON();
          expect(item).toEqual({ retailerId: "SKU-7", title: "Current product", price: 2490, description: null, imageUrl: null });
          const product = { ...item, id: "product-7", currency: "INR", availability: "IN_STOCK" };
          products.push(product);
          return success(product);
        }
        if (++attempts === 1) return route.fulfill({ status: 503, headers, json: { success: false } });
        return success(products);
      }
      default:
        return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });

  try {
    await page.goto("/commerce");
    await expect.poll(() => previousRequested).toBe(true);
    await page.getByRole("combobox", { name: "Selected catalog" }).selectOption("current");
    await expect(page.getByRole("alert", { name: "" }).filter({ hasText: "Unable to load products." })).toBeVisible();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByText("No products in this catalog yet.")).toBeVisible();
    finishPrevious();
    await page.getByRole("button", { name: "Add product", exact: true }).click();
    const form = page.getByRole("form", { name: "New product" });
    await form.getByLabel("SKU").fill("SKU-7");
    await form.getByLabel("Product title").fill("Current product");
    await form.getByLabel("Price").fill("24.90");
    await form.getByRole("button", { name: "Create product" }).click();
    await expect(page.getByText("Current product", { exact: true })).toBeVisible();
    await expect(page.getByText("Previous product", { exact: true })).toHaveCount(0);
    expect(await page.locator("html").evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    finishPrevious();
  }
});

type ProductFixture = { id: string; retailerId: string; title: string; description: string | null; imageUrl: string | null; price: number; currency: string; availability: string };
const initialProducts: ProductFixture[] = [
  { id: "mat", retailerId: "DESK-001", title: "Studio desk mat", description: "Washable desk mat", imageUrl: null, price: 249000, currency: "INR", availability: "IN_STOCK" },
  { id: "bag", retailerId: "BAG-002", title: "Commuter backpack", description: null, imageUrl: null, price: 499000, currency: "INR", availability: "OUT_OF_STOCK" },
  { id: "bottle", retailerId: "BOTTLE-003", title: "Travel bottle", description: null, imageUrl: null, price: 99000, currency: "INR", availability: "PREORDER" },
];

async function productFixture(page: Page, baseURL: string, theme = "light") {
  const origin = new URL(baseURL).origin;
  let products = initialProducts.map((product) => ({ ...product }));
  let catalog = { id: "studio", name: "Studio catalog", metaCatalogId: null as string | null, status: "ACTIVE" };
  const writes: Array<{ path: string; method: string; body: unknown }> = [];
  let rejectNextEdit = false;
  let loads = 0;
  await page.addInitScript((mode) => { localStorage.setItem("nx_access", "catalog-ui-fixture"); localStorage.setItem("nx-theme", mode); }, theme);
  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname: path, origin: requestOrigin } = new URL(request.url());
    if (!path.startsWith("/api/v1/")) return requestOrigin === origin ? route.continue() : route.abort();
    const method = request.method();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (method !== "GET") writes.push({ path, method, body: request.postData() ? request.postDataJSON() : null });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "catalog-owner", tenantId: "studio-workspace", role: "BUSINESS_ADMIN", name: "Catalog owner", email: "catalog@example.test" } });
    if (path === "/api/v1/whatsapp/numbers") return ok([{ id: "main", label: "Main", displayPhoneNumber: null, isPrimary: true, status: "ACTIVE" }]);
    if (path === "/api/v1/commerce/numbers/main/preferences") return ok({ catalogVisible: true, cartEnabled: true });
    if (path === "/api/v1/commerce/catalogs") return ok([{ ...catalog, productCount: products.length }]);
    if (path === "/api/v1/commerce/catalogs/studio/products") { loads++; return ok(products); }
    if (path === "/api/v1/commerce/products/mat" && method === "PATCH") {
      if (rejectNextEdit) { rejectNextEdit = false; return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Product save unavailable. Try again." } } }); }
      products = products.map((product) => product.id === "mat" ? { ...product, ...request.postDataJSON() } : product);
      return ok(products[0]);
    }
    if (path === "/api/v1/commerce/products/bag" && method === "DELETE") { products = products.filter((product) => product.id !== "bag"); return ok(null); }
    if (path === "/api/v1/commerce/catalogs/studio/connect-meta") { catalog = { ...catalog, metaCatalogId: request.postDataJSON().metaCatalogId }; return ok(catalog); }
    if (path === "/api/v1/commerce/meta-catalogs") return ok([{ id: "123456789", name: "Studio Facebook shop" }]);
    if (path === "/api/v1/commerce/catalogs/studio/send-to-meta") return ok({ sent: 2, missingPhoto: 1, rejected: [{ sku: "BAG-002", reason: "Image too small" }] });
    if (path === "/api/v1/commerce/catalogs/studio/sync") {
      products.push({ ...initialProducts[0], id: "synced", retailerId: "META-004", title: "Imported desk organiser" });
      return ok({ synced: 1 });
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return { writes, get loads() { return loads; }, rejectEdit: () => { rejectNextEdit = true; } };
}

test("Catalog product search, availability and table/grid views use the saved selected-catalog products", async ({ page, baseURL }) => {
  const state = await productFixture(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/commerce");
  await expect(page.getByRole("tab", { name: "Catalog Products" })).toHaveAttribute("aria-selected", "true");
  const table = page.getByRole("region", { name: "Catalog products table" });
  await expect(table.getByRole("rowheader")).toHaveCount(3);
  await expect(table.getByRole("columnheader")).toHaveText(["Product", "SKU / ID", "Price", "Availability", "Actions"]);
  await expect(page.getByRole("form", { name: "New product" })).toBeHidden();
  await expect(table).not.toContainText(/Approved|quantity|stock: [0-9]/i);
  if (process.env.NEXAFLOW_CATALOG_SCREENSHOTS) await page.screenshot({ path: `${process.env.NEXAFLOW_CATALOG_SCREENSHOTS}/catalog-products-table.png`, fullPage: true });
  await page.getByRole("textbox", { name: "Search products" }).fill("bag-002");
  await expect(table.getByRole("rowheader")).toHaveText(["Commuter backpack"]);
  await page.getByRole("combobox", { name: "Availability", exact: true }).selectOption("IN_STOCK");
  await expect(page.getByText("No products match your search and availability filter.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("combobox", { name: "Availability", exact: true }).selectOption("PREORDER");
  await page.getByRole("button", { name: "Grid view" }).click();
  const cards = page.getByRole("list", { name: "Catalog product cards" });
  await expect(cards.getByRole("listitem")).toHaveCount(1);
  await expect(cards).toContainText("Travel bottle");
  await expect(page.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Refresh products" }).click();
  await expect.poll(() => state.loads).toBeGreaterThan(1);
  await expect(cards).toContainText("Travel bottle");
  expect(state.writes).toEqual([]);
});

test("Catalog product edits keep the draft on failure and retry the existing product; delete removes only its row", async ({ page, baseURL }) => {
  const state = await productFixture(page, baseURL!);
  state.rejectEdit();
  await page.goto("/commerce");
  await page.getByRole("button", { name: "Edit Studio desk mat", exact: true }).click();
  const form = page.getByRole("form", { name: "Edit product" });
  await expect(form.getByLabel("Product title")).toBeFocused();
  await form.getByLabel("Product title").fill("Studio desk mat revised");
  await form.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Product save unavailable. Try again.");
  await expect(form.getByLabel("Product title")).toHaveValue("Studio desk mat revised");
  await form.getByRole("button", { name: "Save product" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole("rowheader", { name: "Studio desk mat revised" })).toBeVisible();
  expect(state.writes.filter(({ method }) => method === "PATCH")).toEqual(Array(2).fill({ path: "/api/v1/commerce/products/mat", method: "PATCH", body: { description: "Washable desk mat", imageUrl: null, retailerId: "DESK-001", title: "Studio desk mat revised", price: 249000 } }));
  await page.getByRole("button", { name: "Delete Commuter backpack", exact: true }).click();
  await expect(page.getByRole("rowheader")).toHaveCount(2);
  expect(state.writes.at(-1)).toEqual({ path: "/api/v1/commerce/products/bag", method: "DELETE", body: null });
});

test("Catalog settings tab preserves unsaved number and product fields and keeps connecting, sending and syncing separate", async ({ page, baseURL }) => {
  const state = await productFixture(page, baseURL!);
  await page.goto("/commerce");
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  const form = page.getByRole("form", { name: "New product" });
  await form.getByLabel("Product title").fill("Unsaved product");
  const productsTab = page.getByRole("tab", { name: "Catalog Products" });
  const settingsTab = page.getByRole("tab", { name: "Settings & Integration" });
  await productsTab.focus(); await productsTab.press("ArrowRight");
  await expect(settingsTab).toBeFocused();
  const settings = page.getByRole("region", { name: "WhatsApp catalog settings" });
  const cart = settings.getByRole("switch", { name: "Let customers add to cart and send orders" });
  await expect(cart).toBeChecked(); await cart.press("Space");
  await settingsTab.focus(); await settingsTab.press("ArrowLeft");
  await expect(form.getByLabel("Product title")).toHaveValue("Unsaved product");
  await page.getByRole("button", { name: "Bind Meta catalog" }).click();
  await expect(cart).not.toBeChecked();
  expect(state.writes).toEqual([]);
  await page.getByRole("combobox", { name: "Meta catalog", exact: true }).selectOption({ label: "Studio Facebook shop" });
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Meta catalog connected.", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: "/api/v1/commerce/catalogs/studio/connect-meta", method: "POST", body: { metaCatalogId: "123456789" } }]);
  await expect(page.getByText("Connected to Studio Facebook shop")).toBeVisible();
  await page.getByRole("button", { name: "Send products to Meta" }).click();
  await expect(page.getByText(/Sent 2 product\(s\) to Meta\..*1 need a photo first\. Not accepted: BAG-002 \(Image too small\)\./)).toBeVisible();
  await page.getByRole("button", { name: "Sync from Meta" }).click();
  await expect(page.getByText("Synced 1 product(s) from Meta.", { exact: true })).toBeVisible();
  await productsTab.click();
  await expect(page.getByRole("rowheader", { name: "Imported desk organiser" })).toBeVisible();
  await expect(form.getByLabel("Product title")).toHaveValue("Unsaved product");
  expect(state.writes.at(-1)).toEqual({ path: "/api/v1/commerce/catalogs/studio/sync", method: "POST", body: {} });
});

for (const theme of ["light", "dark"]) test(`Catalog ${theme} mobile keeps horizontal table scrolling local and grid actions reachable`, async ({ page, baseURL }) => {
  const state = await productFixture(page, baseURL!, theme);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/commerce");
  const table = page.getByRole("region", { name: "Catalog products table" });
  await expect(table.getByRole("rowheader")).toHaveCount(3);
  expect(await page.locator("html").evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
  await table.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  expect(await table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.locator("html").evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Grid view" }).click();
  await page.getByRole("button", { name: "Edit Studio desk mat", exact: true }).click();
  const form = page.getByRole("form", { name: "Edit product" });
  await expect(form.getByLabel("SKU")).toHaveValue("DESK-001");
  await form.getByRole("button", { name: "Cancel edit" }).click();
  await expect(form).toBeHidden();
  await page.getByRole("tab", { name: "Settings & Integration" }).click();
  await expect(page.getByRole("heading", { name: "WhatsApp catalog settings" })).toBeVisible();
  expect(await page.locator("html").evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.NEXAFLOW_CATALOG_SCREENSHOTS) await page.screenshot({ path: `${process.env.NEXAFLOW_CATALOG_SCREENSHOTS}/catalog-settings-${theme}-390.png`, fullPage: true });
  expect(state.writes).toEqual([]);
});

for (const denied of ["product", "feature", "permission"] as const) test(`Catalog ${denied} denial prevents catalog and number-preference reads before controls mount`, async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const protectedReads: string[] = [];
  const effects: string[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "catalog-denied-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") effects.push(url.pathname);
    if (url.pathname.startsWith("/api/v1/commerce/") || url.pathname === "/api/v1/whatsapp/numbers") protectedReads.push(url.pathname);
    if (url.pathname === "/api/v1/auth/me") return route.fulfill({ headers, json: { success: true, data: {
      user: { id: "restricted-owner", tenantId: "restricted-workspace", role: "BUSINESS_ADMIN", name: "Restricted owner", email: "restricted@example.test" },
      products: denied === "product" ? { commerce: false } : {}, features: denied === "feature" ? { commerce: false } : {}, ...(denied === "permission" ? { access: { permissions: [] } } : {}),
    } } });
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  await page.goto("/commerce");
  await expect(page.getByRole("heading", { name: "Catalog access is unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Catalog views" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add product", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "WhatsApp catalog settings" })).toHaveCount(0);
  expect(protectedReads).toEqual([]);
  expect(effects).toEqual([]);
});
