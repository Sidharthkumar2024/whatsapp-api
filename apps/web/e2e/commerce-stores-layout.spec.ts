import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const savedStore = (id: string, provider = "SHOPIFY", status = "CONNECTED") => ({
  id, provider, label: `${id} storefront`, externalAccountLabel: `${id}.myshopify.com`, config: null,
  status, hasCredential: true, lastSyncedAt: "2026-12-04T10:30:00.000Z", error: null,
});
async function fixture(page: Page, baseURL: string, options: {
  empty?: boolean; failFirst?: boolean; holdStores?: boolean; restricted?: boolean; integrations?: boolean; commerce?: boolean;
} = {}) {
  const origin = new URL(baseURL).origin;
  const calls: string[] = [], writes: string[] = [];
  const state = { failure: options.failFirst ? 503 : 0, started: false, rows: options.empty ? [] : [
    savedStore("shop"),
    { ...savedStore("woo", "WOOCOMMERCE", "DISABLED"), externalAccountLabel: null, config: { shopDomain: "https://woo.example.test" }, lastSyncedAt: null },
    { ...savedStore("unsafe", "WOOCOMMERCE", "ERROR"), externalAccountLabel: "https://user:must-not-be-rendered@private.example.test/", error: "Review the saved signing configuration.", lastSyncedAt: "invalid-time" },
    { ...savedStore("unrelated", "HUBSPOT"), config: { accessToken: "must-not-be-rendered" } },
  ] };
  let releaseStores = () => {};
  const pending = new Promise<void>(resolve => { releaseStores = resolve; });
  await page.addInitScript(() => localStorage.setItem("nx_access", "commerce-stores-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path);
    if (request.method() !== "GET") writes.push(path);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") return ok({
      user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Store owner", email: "owner@example.test" },
      features: { integrations: options.integrations !== false }, products: { commerce: options.commerce !== false },
      ...(options.restricted ? { access: { permissions: ["commerce:manage"] } } : {}),
    });
    if (path === "/api/v1/integrations") {
      state.started = true;
      if (options.holdStores) await pending;
      if (state.failure) return route.fulfill({ headers, status: state.failure, json: { success: false, error: { code: "UNAVAILABLE", message: "Store listing unavailable. Retry explicitly." } } }).catch(() => undefined);
      return ok(state.rows);
    }
    return ok(null);
  });
  return { state, calls, writes, releaseStores };
}
const table = (page: Page) => page.getByRole("region", { name: "Saved stores table", exact: true });

test("Stores shows honest saved metadata and safe storefront links with canonical setup actions", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/stores");
  await expect(table(page).getByRole("columnheader")).toHaveText(["Storefront", "Products", "Orders", "Last synced", "Status", "Actions"]);
  await expect(table(page).getByRole("rowheader")).toHaveCount(3);
  const shop = table(page).getByRole("row").filter({ has: page.getByRole("rowheader").filter({ hasText: "shop storefront" }) });
  await expect(shop.getByRole("cell", { name: "Not reported", exact: true })).toHaveCount(2);
  await expect(shop.getByText("Connection saved", { exact: true })).toBeVisible();
  await expect(shop.locator("time")).toHaveAttribute("dateTime", "2026-12-04T10:30:00.000Z");
  const storefront = shop.getByRole("link", { name: "Open saved storefront for shop storefront", exact: true });
  await expect(storefront).toHaveAttribute("href", "https://shop.myshopify.com");
  await expect(storefront).toHaveAttribute("rel", "noopener noreferrer");
  await expect(storefront).toHaveAttribute("target", "_blank");
  await expect(shop.getByRole("link", { name: "Configure shop storefront", exact: true })).toHaveAttribute("href", "/integrations/shopify");
  await expect(table(page).getByRole("link", { name: "Configure woo storefront", exact: true })).toHaveAttribute("href", "/integrations");
  await expect(table(page).getByRole("link", { name: "Open saved storefront for woo storefront", exact: true })).toHaveAttribute("href", "https://woo.example.test");
  await expect(table(page).getByRole("link", { name: "Open saved storefront for unsafe storefront", exact: true })).toHaveCount(0);
  await expect(table(page).getByText("Saved domain needs review", { exact: true })).toBeVisible();
  await expect(table(page).getByText("Invalid Date", { exact: true })).toHaveCount(0);
  await expect(page.getByText("unrelated storefront", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/must-not-be-rendered/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Connect store", exact: true })).toHaveAttribute("href", "/integrations");
  await expect(page.getByRole("button", { name: /sync|delete|disconnect/i })).toHaveCount(0);
  await expect(page.getByText(/do not confirm current provider access or webhook delivery/)).toBeVisible();
  expect(f.calls.filter(path => path.startsWith("/api/v1/integrations"))).toEqual(["/api/v1/integrations"]);
  expect(f.writes).toEqual([]);
});

test("store name/domain search and saved-status filters change only the local table", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/stores");
  await expect(table(page).getByRole("rowheader")).toHaveCount(3);
  await page.getByRole("searchbox", { name: "Search stores", exact: true }).fill("woo.example.test");
  await expect(table(page).getByRole("rowheader")).toHaveCount(1);
  await expect(table(page).getByRole("rowheader")).toContainText("woo storefront");
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("CONNECTED");
  await expect(table(page).getByText("No stores match these filters.", { exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search stores", exact: true }).fill("");
  await expect(table(page).getByRole("rowheader")).toHaveCount(1);
  await expect(table(page).getByRole("rowheader")).toContainText("shop storefront");
  expect(f.calls.filter(path => path === "/api/v1/integrations")).toHaveLength(1);
  expect(f.writes).toEqual([]);
});

test("storefront references never expose credential, script, query or fragment destinations", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!);
  const unsafe = ["javascript:alert(1)", "http://insecure.example.test", "https://user:must-not-be-rendered@private.example.test", "https://store.example.test/?token=must-not-be-rendered", "https://store.example.test/#must-not-be-rendered"];
  f.state.rows = unsafe.map((domain, index) => ({ ...savedStore(`invalid-${index}`), externalAccountLabel: domain }));
  await page.goto("/commerce/stores");
  await expect(table(page).getByRole("rowheader")).toHaveCount(unsafe.length);
  await expect(table(page).getByRole("link", { name: /Open saved storefront/ })).toHaveCount(0);
  await expect(table(page).getByText("Saved domain needs review", { exact: true })).toHaveCount(unsafe.length);
  await expect(page.getByText(/must-not-be-rendered|javascript:alert/)).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("failed refresh preserves the previous saved list until a successful explicit retry", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/stores");
  await expect(table(page).getByRole("rowheader")).toHaveCount(3);
  f.state.failure = 503;
  await page.getByRole("button", { name: "Refresh stores", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Store listing unavailable" })).toContainText("Showing the last loaded saved stores.");
  await expect(table(page).getByRole("rowheader")).toHaveCount(3);
  f.state.failure = 0; f.state.rows = [savedStore("updated")];
  await page.getByRole("button", { name: "Retry loading stores", exact: true }).click();
  await expect(table(page).getByRole("rowheader")).toHaveCount(1);
  await expect(table(page).getByRole("rowheader")).toContainText("updated storefront");
  await expect(page.getByRole("alert").filter({ hasText: "Store listing unavailable" })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("a failed first read stays unknown and an empty successful read offers setup without fake counts", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { empty: true, failFirst: true }); await page.goto("/commerce/stores");
  await expect(page.getByRole("alert").filter({ hasText: "Store listing unavailable" })).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await expect(page.getByText(/No saved stores yet/)).toHaveCount(0);
  f.state.failure = 0;
  await page.getByRole("button", { name: "Retry loading stores", exact: true }).click();
  await expect(table(page).getByText("No saved stores yet. Connect Shopify or WooCommerce in Integrations.", { exact: true })).toBeVisible();
  await expect(table(page).getByRole("rowheader")).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const [name, option] of [["integration permission", { restricted: true }], ["Integrations feature", { integrations: false }], ["Commerce product", { commerce: false }]] as const) {
  test(`Stores with denied ${name} makes no protected read or connection action`, async ({ page, baseURL }) => {
    const f = await fixture(page, baseURL!, option); await page.goto("/commerce/stores");
    await expect(page.getByRole("heading", { name: "Stores access is unavailable", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Connect store", exact: true })).toHaveCount(0);
    await expect(table(page)).toHaveCount(0);
    expect(f.calls).not.toContain("/api/v1/integrations"); expect(f.writes).toEqual([]);
  });
}

test("a token change aborts a pending store read and prevents earlier account metadata returning", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { holdStores: true }); await page.goto("/commerce/stores");
  await expect.poll(() => f.state.started).toBe(true);
  await page.evaluate(() => localStorage.setItem("nx_access", "replacement-workspace"));
  f.releaseStores();
  await expect(page.getByRole("heading", { name: "Your browser account changed", exact: true })).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await expect(page.getByText("shop storefront", { exact: true })).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`Stores table scroll and filters remain contained in ${theme} mobile and desktop`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/commerce/stores");
  await expect(table(page).getByRole("rowheader")).toHaveCount(3);
  const region = table(page);
  await region.focus(); await expect(region).toBeFocused();
  expect(await region.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  const lastAction = region.getByRole("link", { name: "Configure unsafe storefront", exact: true });
  await lastAction.scrollIntoViewIfNeeded(); await expect(lastAction).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("searchbox", { name: "Search stores", exact: true }).fill("shop");
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("CONNECTED");
  await expect(region.getByRole("rowheader")).toHaveCount(1);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const screenshots = process.env.NEXAFLOW_STORES_SCREENSHOTS;
    if (screenshots) { await mkdir(screenshots, { recursive: true }); await region.evaluate(element => { element.scrollLeft = 0; }); await page.screenshot({ path: join(screenshots, `stores-${theme}-${width}.png`), animations: "disabled" }); }
  }
  expect(f.writes).toEqual([]);
});
