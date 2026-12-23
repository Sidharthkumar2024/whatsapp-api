import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const screenshots = process.env.NEXAFLOW_ACCEPTANCE_SCREENSHOTS;
type Role = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR" | null;
async function fixture(page: Page, baseURL: string, initial: Role, handle?: (route: Route, path: string) => Promise<boolean>) {
  const origin = new URL(baseURL).origin, writes: Array<{ path: string; body: any }> = [];
  let role = initial, version = 1, failed = "";
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: "operator", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token());
  const products = [{ id: "product", key: "social_scheduling", name: "Social Scheduling", category: "MARKETING", description: "Fixture product", routeHref: "/social", featureKey: "socialScheduling", icon: null, isGlobalEnabled: true, sortOrder: 1, addOns: [{ key: "extra", name: "Extra module", description: null, priceInPaisa: 10000, billingCycle: "monthly", isActive: true }], _count: { partnerAccesses: 1, customerAccesses: 1 } }];
  const tier = { id: "tier", code: "STANDARD", name: "Standard", description: null, feePaise: 10000, termMonths: 12, whiteLabel: false, basicPricePaise: 10000, fullPricePaise: 20000, freeAccounts: 0, maxTrials: 1, trialDays: 7, includedFullAccounts: 0, accountBundlesEnabled: false, unpaidActivationEnabled: false, activationGraceDays: 7, accountBundles: [], referralPercent: 0, referralMonths: 1, volumeDiscounts: [], conditions: null, isActive: true, _count: { partners: 1 } };
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") writes.push({ path, body: request.postData() ? request.postDataJSON() : null });
    if (handle && await handle(route, path)) return;
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return success({ user: { id: "operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Operator", email: "operator@example.test" } });
    if (request.method() === "GET" && path === failed) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Catalog unavailable; retry." } } });
    if (path === "/api/v1/admin/products") return success({ products, partners: [{ id: "partner", name: "Fixture partner", status: "ACTIVE" }], customers: [{ id: "customer", name: "Fixture customer", status: "ACTIVE" }] });
    if (path === "/api/v1/admin/credit-rules") return success(request.method() === "GET" ? [{ id: "rule", action: "ai.copy", label: "Copy action", description: null, cost: 1, isActive: true }] : { id: "new-rule" });
    if (path === "/api/v1/admin/credit-rules/actions") return success([{ action: "ai.copy", label: "Copy action" }]);
    if (path === "/api/v1/admin/partner-tiers") return success({ tiers: [tier], partners: [{ id: "partner", name: "Fixture partner", status: "ACTIVE", partnerTierId: "tier", partnerTierSince: null, partnerTierPaidUntil: "2026-12-31T00:00:00Z" }], plans: [{ id: "plan", name: "GROWTH", displayName: "Growth", partnerLevel: "FULL" }] });
    return success(null);
  });
  return { writes, fail: (path: string) => { failed = path; }, switchRole: async (next: Role) => { role = next; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
for (const row of [
  { role: "OWNER", tenant: true, owner: true, finance: true }, { role: null, tenant: true, owner: true, finance: true },
  { role: "OPERATIONS", tenant: true, owner: false, finance: false }, { role: "FINANCE", tenant: false, owner: false, finance: true },
  { role: "SUPPORT", tenant: false, owner: false, finance: false }, { role: "AUDITOR", tenant: false, owner: false, finance: false },
] as const) test(`${row.role ?? "legacy Owner"} sees exact product, credit rule and partner tier controls`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, row.role); await page.goto("/products");
  await expect(page.getByRole("heading", { name: "Access controls", exact: true })).toBeVisible();
  const toggle = page.getByRole("button", { name: "Enabled", exact: true }); if (row.tenant) await expect(toggle).toBeEnabled(); else await expect(toggle).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Product", exact: true }).first()).toBeEnabled(); await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  const productKey = page.getByPlaceholder("whatsapp_manager", { exact: true }); if (row.tenant) await expect(productKey).toBeEnabled(); else await expect(productKey).toBeDisabled();
  await page.goto("/credit-rules"); await expect(page.getByRole("row").filter({ hasText: "Copy action" })).toBeVisible();
  const cost = page.getByRole("spinbutton", { name: "Cost for Copy action", exact: true });
  if (row.tenant) { await expect(cost).toBeEnabled(); await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeEnabled(); } else { await expect(cost).toBeDisabled(); await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled(); }
  await expect(page.getByRole("button", { name: "Refresh rules", exact: true })).toBeEnabled();
  await page.goto("/partner-tiers"); const tier = page.getByLabel("STANDARD name", { exact: true }); await expect(tier).toBeVisible();
  await page.getByText("Configure prepaid account bundles (0)", { exact: true }).click();
  for (const control of [tier, page.getByRole("button", { name: "Create bundle", exact: true }), page.getByLabel("Tier for Fixture partner", { exact: true }), page.getByLabel("Partner level for GROWTH", { exact: true })]) {
    if (row.owner) await expect(control).toBeEnabled(); else await expect(control).toBeDisabled();
  }
  const fee = page.getByLabel("Tier fee paid until for Fixture partner", { exact: true }); if (row.finance) await expect(fee).toBeEnabled(); else await expect(fee).toBeDisabled();
  if (screenshots && ["OWNER", "OPERATIONS", "FINANCE"].includes(row.role ?? "")) { await mkdir(screenshots, { recursive: true }); await page.setViewportSize({ width: 1440, height: 1100 }); await page.screenshot({ path: `${screenshots}/partner-tiers-${row.role?.toLowerCase()}.png`, fullPage: true, animations: "disabled" }); }
  expect(f.writes).toEqual([]);
});
for (const target of [
  { page: "/products", api: "/api/v1/admin/products", retry: "Refresh" },
  { page: "/credit-rules", api: "/api/v1/admin/credit-rules", retry: "Refresh rules" },
  { page: "/partner-tiers", api: "/api/v1/admin/partner-tiers", retry: "Refresh tiers" },
]) test(`${target.page} failed catalog read blocks writes and leaves retry available`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.fail(target.api); await page.goto(target.page);
  await expect(page.getByText("Catalog unavailable; retry.", { exact: true })).toBeVisible();
  for (const button of await page.getByRole("button", { name: /^(Create product|Create rule|Save|Create add-on)$/ }).all()) await expect(button).toBeDisabled();
  const refresh = page.getByRole("button", { name: target.retry, exact: true }); await expect(refresh).toBeEnabled(); f.fail(""); await refresh.click();
  if (target.page === "/products") await expect(page.getByRole("button", { name: "Enabled", exact: true })).toBeEnabled();
  if (target.page === "/credit-rules") await expect(page.getByLabel("Cost for Copy action", { exact: true })).toBeEnabled();
  if (target.page === "/partner-tiers") await expect(page.getByLabel("STANDARD name", { exact: true })).toBeEnabled();
  expect(f.writes).toEqual([]);
});
test("Finance records a tier fee but cannot change tier, bundle or plan rules", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "FINANCE"); await page.goto("/partner-tiers");
  const date = page.getByLabel("Tier fee paid until for Fixture partner", { exact: true }); await expect(date).toBeEnabled();
  page.once("dialog", dialog => dialog.accept()); await date.fill("2027-01-31"); await date.blur();
  await expect(page.getByRole("status").filter({ hasText: "tier fee paid until" })).toBeVisible();
  expect(f.writes).toEqual([{ path: "/api/v1/admin/partner-tiers/partners/partner/tier-fee", body: { paidUntil: "2027-01-31" } }]);
});
test("an old Owner save cannot display success or trigger writes after Finance replaces that session", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const waiting = new Promise<void>(resolve => { release = resolve; });
  const f = await fixture(page, baseURL!, "OWNER", async (route, path) => {
    if (path !== "/api/v1/admin/credit-rules/rule" || route.request().method() !== "PATCH") return false;
    arrived = true; await waiting; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { id: "rule" } } }).catch(() => undefined); return true;
  });
  await page.goto("/credit-rules"); await page.getByLabel("Cost for Copy action", { exact: true }).fill("9"); await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => arrived).toBe(true); await f.switchRole("FINANCE"); await expect(page.getByLabel("Cost for Copy action", { exact: true })).toBeDisabled();
  release(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText("Cost updated.", { exact: true })).toHaveCount(0); expect(f.writes).toHaveLength(1);
});

test("product access waits for its exact partner or customer selection and keeps the existing payload", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER");
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/products");
  await expect(page.getByRole("heading", { name: "Access controls", exact: true })).toBeVisible();
  for (const name of ["Enable partner", "Disable partner", "Enable customer", "Disable customer"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  }
  await expect(page.getByText("Choose a product, then select a partner or customer to change access.", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: /^Partner/ }).selectOption("partner");
  await expect(page.getByRole("button", { name: "Enable partner", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Enable customer", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Enable partner", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await page.getByRole("combobox", { name: /^Customer/ }).selectOption("customer");
  await expect(page.getByRole("button", { name: "Disable customer", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Disable customer", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes).toEqual([
    { path: "/api/v1/admin/products/partners/partner/social_scheduling", body: { enabled: true } },
    { path: "/api/v1/admin/products/customers/customer/social_scheduling", body: { enabled: false } },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("an empty product catalog cannot enable access even after a target is selected", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const f = await fixture(page, baseURL!, "OWNER", async (route, path) => {
    if (path !== "/api/v1/admin/products") return false;
    await route.fulfill({ headers: { "Access-Control-Allow-Origin": origin }, json: { success: true, data: {
      products: [], partners: [{ id: "partner", name: "Fixture partner", status: "ACTIVE" }],
      customers: [{ id: "customer", name: "Fixture customer", status: "ACTIVE" }],
    } } });
    return true;
  });
  await page.goto("/products");
  await expect(page.getByText(/No products are available yet/)).toBeVisible();
  await page.getByRole("combobox", { name: /^Partner/ }).selectOption("partner");
  await page.getByRole("combobox", { name: /^Customer/ }).selectOption("customer");
  for (const name of ["Enable partner", "Disable partner", "Enable customer", "Disable customer"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  }
  expect(f.writes).toEqual([]);
});

test("product access remains locked after a failed catalog read and recovers through Refresh", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER");
  f.fail("/api/v1/admin/products");
  await page.goto("/products");
  await expect(page.getByText("Catalog unavailable; retry.", { exact: true })).toBeVisible();
  for (const name of ["Enable partner", "Disable partner", "Enable customer", "Disable customer"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  }
  f.fail("");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Product", exact: true }).first()).toHaveValue("social_scheduling");
  await expect(page.getByRole("button", { name: "Enable partner", exact: true })).toBeDisabled();
  await page.getByRole("combobox", { name: /^Partner/ }).selectOption("partner");
  await expect(page.getByRole("button", { name: "Enable partner", exact: true })).toBeEnabled();
  expect(f.writes).toEqual([]);
});
