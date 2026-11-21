import { expect, test, type Page, type Request } from "@playwright/test";

async function fixture(page: Page, baseURL: string, role: "SUPER_ADMIN" | "WHITE_LABEL_ADMIN", reply: (path: string, request: Request) => { data?: unknown; status?: number; error?: string }) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "commerce-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const result = url.pathname === "/api/v1/auth/me" ? { data: { user: { id: "owner", tenantId: "partner", role, partnerRole: "OWNER", name: "Commerce owner", email: "owner@example.test" } } } : reply(url.pathname, request);
    return route.fulfill({ status: result.status ?? 200, headers, json: result.error ? { success: false, error: { message: result.error } } : { success: true, data: result.data ?? null } });
  });
}

test("Super Admin opens the customer's WhatsApp connection and confirms the loaded revision", async ({ page, baseURL }) => {
  const tenant = { id: "customer", name: "Example Business", type: "BUSINESS", status: "ACTIVE", createdAt: "2026-11-20T00:00:00Z", subscriptions: [] };
  const endpoint = `/api/v1/tenants/${tenant.id}/whatsapp-connection`;
  const revision = "a".repeat(64);
  const writes: Array<Record<string, unknown>> = [];
  await fixture(page, baseURL!, "SUPER_ADMIN", (path, request) => {
    if (path === `/api/v1/tenants/${tenant.id}`) return { data: tenant };
    if (path === `/api/v1/admin/tenants/${tenant.id}/templates`) return { data: { templates: [] } };
    if (path === endpoint) return { data: { connected: true, phoneNumber: "+910000000000", status: "CONNECTED", revision, canReset: true } };
    if (path === `${endpoint}/reset`) {
      writes.push(request.postDataJSON());
      return { data: { connected: false, phoneNumber: null, status: null, revision: null, canReset: false } };
    }
    return { status: 404, error: "Fixture endpoint not configured" };
  });
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto(`/tenants/${tenant.id}`);
  await page.getByRole("button", { name: "WhatsApp connection", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Primary WhatsApp connection" });
  await expect(dialog).toContainText(tenant.name);
  const reset = dialog.getByRole("button", { name: "Reset WhatsApp connection", exact: true });
  await expect(reset).toBeDisabled();
  await dialog.getByLabel("Type RESET to confirm").fill("RESET");
  await reset.click();
  await expect(dialog.getByRole("status")).toContainText("Connection reset");
  expect(writes).toEqual([{ revision, confirmation: "RESET" }]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("partner bundle purchase confirms terms and reuses its key after an uncertain response", async ({ page, baseURL }) => {
  const requests: Record<string, unknown>[] = [];
  let purchased = false;
  await fixture(page, baseURL!, "WHITE_LABEL_ADMIN", (path, request) => {
    if (path === "/api/v1/partner/program/account-bundles") {
      requests.push(request.postDataJSON());
      if (requests.length === 1) return { status: 503, error: "Confirmation temporarily unavailable. Retry the same purchase." };
      purchased = true;
      return { data: { purchase: { id: "purchase" }, replayed: true } };
    }
    if (path === "/api/v1/partner/program") return { data: {
      tier: { name: "Configured tier", whiteLabel: false, feePaise: 0, termMonths: 12, basicPricePaise: 0, fullPricePaise: 0, freeAccounts: 0, includedFullAccounts: 1, maxTrials: 10, trialDays: 3, referralPercent: 0, referralMonths: 12, volumeDiscounts: [] },
      wallet: { balanceCredits: purchased ? 6000 : 10000 }, activationPolicy: { enabled: true, graceDays: 7 },
      accountBundles: { enabled: true, remaining: { BASIC: 0, FULL: purchased ? 4 : 0 }, offers: [{ id: "bundle", name: "Published Full capacity", level: "FULL", quantity: 4, pricePaise: 4000 }], purchases: [] },
    } };
    if (path === "/api/v1/partner/program/signup-plan") return { data: { chosenPlanId: null, effectivePlanId: null, plans: [] } };
    if (path === "/api/v1/partner/account-charges") return { data: [] };
    return {};
  });
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/partner/plan");
  const capacity = page.getByRole("region", { name: "Prepaid account capacity" });
  await expect(capacity).toBeVisible();
  await expect(page.getByText(/New customer accounts must be activated within 7 days/)).toBeVisible();
  const buy = capacity.getByRole("button", { name: "Buy for ₹40", exact: true });
  page.once("dialog", dialog => void dialog.dismiss());
  await buy.click();
  expect(requests).toHaveLength(0);
  page.once("dialog", dialog => void dialog.accept());
  await buy.click();
  await expect(capacity.getByRole("alert")).toContainText("Retry the same purchase");
  page.once("dialog", dialog => void dialog.accept());
  await buy.click();
  await expect(capacity.getByRole("status")).toContainText("4 full yearly accounts added");
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[1]).toMatchObject({ bundleId: "bundle", expectedPricePaise: 4000, expectedQuantity: 4 });
  await expect(capacity).toContainText("0 Basic · 4 Full accounts available");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Super Admin saves the opt-in deadline and an explicitly priced inactive bundle", async ({ page, baseURL }) => {
  let tierWrite: Record<string, unknown> | undefined;
  let bundleWrite: Record<string, unknown> | undefined;
  const tier = { id: "tier", code: "RESELLER", name: "Configured tier", description: null, feePaise: 0, termMonths: 12, whiteLabel: false, basicPricePaise: 0, fullPricePaise: 0, freeAccounts: 0, includedFullAccounts: 0, maxTrials: 10, trialDays: 3, referralPercent: 0, referralMonths: 12, volumeDiscounts: [], conditions: null, isActive: true, _count: { partners: 0 }, accountBundlesEnabled: false, unpaidActivationEnabled: false, activationGraceDays: 7, accountBundles: [] };
  await fixture(page, baseURL!, "SUPER_ADMIN", (path, request) => {
    if (path === "/api/v1/admin/partner-tiers") return { data: { tiers: [tier], partners: [], plans: [] } };
    if (path === "/api/v1/admin/partner-tiers/tiers/tier") { tierWrite = request.postDataJSON(); Object.assign(tier, tierWrite); return { data: tier }; }
    if (path === "/api/v1/admin/partner-tiers/tiers/tier/bundles") { bundleWrite = request.postDataJSON(); return { data: { id: "offer", ...bundleWrite } }; }
    return {};
  });
  await page.goto("/partner-tiers");
  await page.locator("summary").filter({ hasText: "Configured tier" }).click();
  const policy = page.getByRole("checkbox", { name: /Suspend newly created unpaid customer accounts/ });
  await expect(policy).not.toBeChecked();
  await expect(page.getByLabel("Unpaid activation grace days")).toHaveValue("7");
  await policy.check();
  await page.getByLabel("Included full accounts").fill("2");
  await page.getByRole("button", { name: "Save tier", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Configured tier saved");
  expect(tierWrite).toMatchObject({ includedFullAccounts: 2, unpaidActivationEnabled: true, activationGraceDays: 7, accountBundlesEnabled: false });
  await page.getByText("Configure prepaid account bundles (0)", { exact: true }).click();
  await expect(page.getByLabel("Total wallet price (₹)")).toHaveValue("");
  await page.getByLabel("Bundle name").fill("Full capacity");
  await page.getByLabel("Account level").selectOption("FULL");
  await page.getByLabel("Yearly account quantity").fill("4");
  await page.getByLabel("Total wallet price (₹)").fill("40");
  await page.getByRole("button", { name: "Create bundle" }).click();
  await expect.poll(() => bundleWrite).toEqual({ name: "Full capacity", level: "FULL", quantity: 4, pricePaise: 4000, isActive: false });
});
