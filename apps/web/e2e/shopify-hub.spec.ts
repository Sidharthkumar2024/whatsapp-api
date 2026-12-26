import { expect, test, type Locator, type Page, type Route } from "@playwright/test";

const topics = ["orders/create", "orders/paid", "orders/fulfilled", "order_transactions/create", "checkouts/create", "checkouts/update"];
const store = (id: string, status = "CONNECTED") => ({ id, provider: "SHOPIFY", label: `Store ${id}`, externalAccountLabel: `${id}.myshopify.com`, status, authMethod: "OAUTH", error: null });
const webhookState = (integrationId: string, state = "ACTION_REQUIRED") => ({
  integrationId, shopDomain: `${integrationId}.myshopify.com`, connected: true,
  callbackUrl: `https://api.example.test/webhooks/integrations/shopify/${integrationId}`, canSetup: true,
  checkedAt: "2026-11-27T12:00:00Z", state, issues: [], grantedScopes: ["read_orders"],
  topics: topics.map(topic => ({ topic, status: state === "READY" ? "READY" : "MISSING" })),
});
const catalogReadiness = { canImport: true, reconnectRequired: false, reasons: [], catalogs: [{ id: "catalog-1", name: "Main catalog" }, { id: "catalog-2", name: "Second catalog" }], limits: { variantsPerPage: 50 }, shopDomain: "one.myshopify.com" };

async function fixture(page: Page, baseURL: string, handle?: (route: Route, path: string) => Promise<boolean | void>, enabled = true) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => { localStorage.setItem("nx_access", "shopify-owner-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (await handle?.(route, path)) return;
    let data: unknown;
    if (path === "/api/v1/auth/me") data = { user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Store owner", email: "owner@example.test" }, features: { integrations: enabled, flows: true } };
    else if (path === "/api/v1/integrations") data = [store("one"), store("two")];
    else if (path === "/api/v1/integrations/oauth/readiness") data = { SHOPIFY: true };
    else if (path.endsWith("/shopify/webhooks")) data = webhookState(path.split("/")[4]);
    else if (path.endsWith("/catalog-import")) data = catalogReadiness;
    else return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Not included in this fixture." } } });
    await route.fulfill({ headers, json: { success: true, data } });
  });
}

async function success(route: Route, data: unknown) {
  await route.fulfill({ json: { success: true, data } });
  return true;
}

async function readableText(locator: Locator) {
  await expect(locator).toBeVisible();
  // Colours animate after a theme change; wait for the settled contrast.
  await expect.poll(() => locator.evaluate(element => {
    let parent: Element | null = element;
    let background = "rgb(255, 255, 255)";
    while (parent) {
      const value = getComputedStyle(parent).backgroundColor;
      if (value !== "transparent" && value !== "rgba(0, 0, 0, 0)") { background = value; break; }
      parent = parent.parentElement;
    }
    const luminance = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(value => {
      const c = Number(value) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0);
    const text = luminance(getComputedStyle(element).color);
    const surface = luminance(background);
    return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05);
  })).toBeGreaterThanOrEqual(4.5);
}

test("webhook setup is explicit, preserves partial outcomes and can be repeated safely", async ({ page, baseURL }) => {
  const writes: unknown[] = [];
  const unexpectedWrites: string[] = [];
  await fixture(page, baseURL!, async (route, path) => {
    if (route.request().method() !== "GET" && !path.endsWith("/shopify/webhooks/setup")) unexpectedWrites.push(path);
    if (!path.endsWith("/shopify/webhooks/setup")) return;
    writes.push(route.request().postDataJSON());
    const response = webhookState("one", writes.length > 1 ? "READY" : "PARTIAL");
    if (writes.length === 1) {
      response.topics[1] = { topic: "orders/paid", status: "ERROR" };
      return success(route, { ...response, issues: [{ code: "SHOPIFY_USER_ERROR", message: "Shopify could not register orders/paid. Retry after reviewing access." }] });
    }
    return success(route, response);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/integrations/shopify");
  await expect(page.getByRole("heading", { name: "Shopify workspace" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Webhook topics" }).getByRole("listitem")).toHaveCount(6);
  expect(writes).toEqual([]);
  await page.getByRole("button", { name: "Set up webhooks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Some webhook topics still need attention" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Webhook setup issues" })).toContainText("could not register orders/paid");
  await expect(page.getByRole("list", { name: "Webhook topics" })).toContainText("Setup failed");
  await expect(page.getByRole("heading", { name: "Supported webhooks are registered" })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry webhook setup", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Supported webhooks are registered" })).toBeVisible();
  await page.getByRole("button", { name: "Check and repair webhooks", exact: true }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes).toEqual([{}, {}, {}]);
  expect(unexpectedWrites).toEqual([]);
  for (const appearance of ["Light", "Dark"]) {
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await page.getByRole("switch", { name: "Dark mode", exact: true }).filter({ visible: true }).last().setChecked(appearance === "Dark");
    await page.getByRole("button", { name: "Close menu", exact: true }).click();
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", appearance.toLowerCase());
    await readableText(page.getByRole("heading", { name: "Shopify workspace" }));
    await readableText(page.getByRole("heading", { name: "Webhook readiness" }));
    await readableText(page.getByRole("heading", { name: "Supported webhooks are registered" }));
    await readableText(page.getByRole("button", { name: "Check and repair webhooks" }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await expect(page.getByRole("link", { name: "Set up checkout reminders" })).toHaveAttribute("href", "/auto-reminders?recipe=abandoned-cart");
  await expect(page.getByRole("link", { name: "Open chatbots", exact: true })).toHaveAttribute("href", "/chatbot");
});

test("late webhook results cannot cross stores or browser accounts", async ({ page, baseURL }) => {
  let finishOld: (() => void) | undefined;
  let finishSetup: (() => void) | undefined;
  let started = 0;
  await fixture(page, baseURL!, async (route, path) => {
    if (path === "/api/v1/integrations/one/shopify/webhooks") {
      started += 1;
      await new Promise<void>(resolve => { finishOld = resolve; });
      await route.fulfill({ json: { success: true, data: { ...webhookState("one", "READY"), shopDomain: "previous-store.myshopify.com" } } }).catch(() => undefined);
      return true;
    }
    if (path === "/api/v1/integrations/two/shopify/webhooks/setup") {
      await new Promise<void>(resolve => { finishSetup = resolve; });
      await route.fulfill({ json: { success: true, data: { ...webhookState("two", "READY"), shopDomain: "previous-account.myshopify.com" } } }).catch(() => undefined);
      return true;
    }
  });
  await page.goto("/integrations/shopify");
  await expect.poll(() => started).toBe(1);
  await page.getByRole("combobox", { name: "Shopify store", exact: true }).selectOption("two");
  await expect(page.getByText("Store checked: two.myshopify.com")).toBeVisible();
  finishOld!();
  await expect(page.getByText(/previous-store/)).toHaveCount(0);
  await page.getByRole("button", { name: "Set up webhooks", exact: true }).click();
  await expect.poll(() => Boolean(finishSetup)).toBe(true);
  await page.evaluate(() => localStorage.setItem("nx_access", "different-browser-account"));
  finishSetup!();
  await expect(page.getByRole("heading", { name: "Your browser account changed" })).toBeVisible();
  await expect(page.getByText(/previous-account/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Set up webhooks", exact: true })).toHaveCount(0);
});

test("store loading errors, missing configuration and disabled connections have recovery states", async ({ page, baseURL }) => {
  let listLoads = 0;
  const setupCalls: string[] = [];
  await fixture(page, baseURL!, async (route, path) => {
    if (path.endsWith("/setup")) setupCalls.push(path);
    if (path === "/api/v1/integrations") {
      listLoads += 1;
      if (listLoads === 1) { await route.fulfill({ status: 503, json: { success: false, error: { message: "Store list is temporarily unavailable." } } }); return true; }
      return success(route, listLoads === 2 ? [] : [store("disabled", "DISABLED")]);
    }
    if (path === "/api/v1/integrations/oauth/readiness") return success(route, { SHOPIFY: false });
  });
  await page.goto("/integrations/shopify");
  await expect(page.getByRole("alert").filter({ hasText: "Store list is temporarily unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Retry loading stores" }).click();
  await expect(page.getByRole("heading", { name: "Connect your first Shopify store" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "OAuth is not configured" })).toBeVisible();
  await page.getByRole("button", { name: "Refresh stores", exact: true }).click();
  await expect(page.getByText("Connection disabled · setup and imports are unavailable")).toBeVisible();
  await expect(page.getByText("Enable or reconnect this store before checking or setting up webhooks.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up webhooks", exact: true })).toHaveCount(0);
  expect(setupCalls).toEqual([]);
});

test("catalog import requires a destination, handles errors and requests each page explicitly", async ({ page, baseURL }) => {
  const imports: unknown[] = [];
  await fixture(page, baseURL!, async (route, path) => {
    if (!path.endsWith("/catalog-import") || route.request().method() !== "POST") return;
    imports.push(route.request().postDataJSON());
    if (imports.length === 1) { await route.fulfill({ status: 422, json: { success: false, error: { message: "This store currency is not supported for product import." } } }); return true; }
    return success(route, { imported: 3, updated: 1, unchanged: 2, skipped: 0, conflicts: 1, hasMore: imports.length === 2, nextCursor: imports.length === 2 ? "opaque-catalog-1-page-two" : null });
  });
  await page.goto("/integrations/shopify");
  const catalog = page.getByRole("combobox", { name: "Destination catalog", exact: true });
  await expect(page.getByRole("button", { name: "Import product page", exact: true })).toBeDisabled();
  expect(imports).toEqual([]);
  await catalog.selectOption("catalog-1");
  await page.getByRole("button", { name: "Import product page", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "currency is not supported" })).toBeVisible();
  await expect(catalog).toHaveValue("catalog-1");
  await page.getByRole("button", { name: "Import product page", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "3 imported" })).toContainText("1 conflicts");
  expect(imports).toEqual([{ catalogId: "catalog-1" }, { catalogId: "catalog-1" }]);
  await page.getByRole("button", { name: "Import next page", exact: true }).click();
  await expect.poll(() => imports.length).toBe(3);
  expect(imports[2]).toEqual({ catalogId: "catalog-1", after: "opaque-catalog-1-page-two" });
  await catalog.selectOption("catalog-2");
  await expect(page.getByRole("status").filter({ hasText: "3 imported" })).toHaveCount(0);
  await page.getByRole("button", { name: "Import product page", exact: true }).click();
  await expect.poll(() => imports.length).toBe(4);
  expect(imports[3]).toEqual({ catalogId: "catalog-2" });
});

test("failed webhook verification can retry while unavailable setup stays disabled", async ({ page, baseURL }) => {
  let reads = 0;
  let finishRead: (() => void) | undefined;
  let writes = 0;
  await fixture(page, baseURL!, async (route, path) => {
    if (path.endsWith("/shopify/webhooks/setup")) writes += 1;
    if (path !== "/api/v1/integrations/one/shopify/webhooks") return;
    reads += 1;
    if (reads === 1) {
      await new Promise<void>(resolve => { finishRead = resolve; });
      await route.fulfill({ status: 503, json: { success: false, error: { message: "Shopify access could not be checked." } } });
      return true;
    }
    return success(route, { ...webhookState("one", "UNAVAILABLE"), canSetup: false, callbackUrl: null,
      issues: [{ code: "HTTPS_CALLBACK_REQUIRED", message: "A public HTTPS webhook destination is required." }],
      topics: topics.map(topic => ({ topic, status: "UNVERIFIED" })),
    });
  });
  await page.goto("/integrations/shopify");
  await expect(page.getByRole("status").filter({ hasText: "Checking Shopify webhook subscriptions" })).toBeVisible();
  await expect.poll(() => Boolean(finishRead)).toBe(true);
  finishRead!();
  await expect(page.getByRole("alert").filter({ hasText: "Shopify access could not be checked" })).toBeVisible();
  await page.getByRole("button", { name: "Retry webhook readiness" }).click();
  await expect(page.getByRole("heading", { name: "Webhook setup is unavailable" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Webhook setup issues" })).toContainText("public HTTPS");
  await expect(page.getByRole("button", { name: "Set up webhooks", exact: true })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Supported webhooks are registered" })).toHaveCount(0);
  expect(writes).toBe(0);
});

test("catalog results are discarded when the destination or store changes", async ({ page, baseURL }) => {
  let finishImport: (() => void) | undefined;
  let started = 0;
  await fixture(page, baseURL!, async (route, path) => {
    if (!path.endsWith("/catalog-import") || route.request().method() !== "POST") return;
    started += 1;
    await new Promise<void>(resolve => { finishImport = resolve; });
    await route.fulfill({ json: { success: true, data: { imported: 99, updated: 0, unchanged: 0, skipped: 0, conflicts: 0, hasMore: true, nextCursor: "old-destination" } } }).catch(() => undefined);
    return true;
  });
  await page.goto("/integrations/shopify");
  await page.getByRole("combobox", { name: "Destination catalog", exact: true }).selectOption("catalog-1");
  await page.getByRole("button", { name: "Import product page", exact: true }).click();
  await expect.poll(() => started).toBe(1);
  await page.getByRole("combobox", { name: "Destination catalog", exact: true }).selectOption("catalog-2");
  finishImport!();
  await expect(page.getByText(/99 imported/)).toHaveCount(0);
  await page.getByRole("button", { name: "Import product page", exact: true }).click();
  await expect.poll(() => started).toBe(2);
  await page.getByRole("combobox", { name: "Shopify store", exact: true }).selectOption("two");
  finishImport!();
  await expect(page.getByRole("combobox", { name: "Destination catalog", exact: true })).toHaveValue("");
  await expect(page.getByText(/99 imported/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import next page", exact: true })).toHaveCount(0);
});

test("disabled integration access prevents setup and provider readiness requests", async ({ page, baseURL }) => {
  const requested: string[] = [];
  await fixture(page, baseURL!, async (_route, path) => { if (path.startsWith("/api/v1/integrations") || path.startsWith("/api/v1/shopify-commerce")) requested.push(path); }, false);
  await page.goto("/integrations/shopify");
  await expect(page.getByRole("heading", { name: "Shopify management is unavailable" })).toBeVisible();
  expect(requested).toEqual([]);
});
