import { expect, test, type Page } from "@playwright/test";

const payments = "/api/v1/admin/payments";
const tenantId = "cfinanceworkspace000000001";
const wallet = { id: "wallet-fixture", tenantId, type: "WHATSAPP_USAGE", status: "ACTIVE", billingMode: "PREPAID", balanceCredits: 1000, reservedCredits: 0, creditLimit: 0, lowBalanceThreshold: 100, autoRechargeEnabled: false, updatedAt: "2026-11-21T00:00:00Z" };

async function fixture(page: Page, baseURL: string, role: "FINANCE" | "AUDITOR" | "PARTNER_OWNER", theme = "light") {
  const origin = new URL(baseURL).origin;
  const writes: Array<{ path: string; body: unknown }> = [];
  let swift = { enabled: false, mode: "live", configured: false, apiKeyLast4: null as string | null, hasWebhookSecret: false, webhookPath: "/api/v1/webhooks/swiftupi", canManage: role === "FINANCE" };
  let tax = { taxBps: null as number | null, source: "unset", canManage: role === "FINANCE" };
  await page.addInitScript(({ theme }) => {
    localStorage.setItem("nx_access", "finance-restoration-fixture");
    localStorage.setItem("nx-theme", theme);
  }, { theme });
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "finance", tenantId: role === "PARTNER_OWNER" ? tenantId : "platform", name: "Finance", email: "finance@example.test", role: role === "PARTNER_OWNER" ? "WHITE_LABEL_ADMIN" : "SUPER_ADMIN", platformRole: role === "PARTNER_OWNER" ? null : role, partnerRole: role === "PARTNER_OWNER" ? "OWNER" : null } });
    if (path === `${payments}/settings/swiftupi`) {
      if (request.method() === "PATCH") {
        writes.push({ path, body: request.postDataJSON() });
        swift = { ...swift, enabled: true, configured: true, apiKeyLast4: "ture", hasWebhookSecret: true };
      }
      return ok(swift);
    }
    if (path === `${payments}/settings/checkout-tax`) {
      if (request.method() === "PATCH") {
        const body = request.postDataJSON();
        writes.push({ path, body }); tax = { ...tax, taxBps: body.taxBps, source: "saved" };
      }
      return ok(tax);
    }
    if (path === `${payments}/settings`) return ok({ gateways: [{ gateway: "RAZORPAY", label: "Razorpay", description: "Card and UPI payments", enabled: false, mode: "live", credentialHint: "Saved in Secret Vault", instructions: "" }], notifications: [] });
    if (path === `${payments}/orders` || path === `${payments}/webhooks`) return ok([]);
    if (path === "/api/v1/wallets") return ok({ items: [{ tenant: { id: tenantId, name: "Studio Bloom", type: "DIRECT", status: "ACTIVE" }, wallet, wallets: [wallet] }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } });
    if (path === `/api/v1/wallets/${tenantId}/settings` && request.method() === "PATCH") { writes.push({ path, body: request.postDataJSON() }); return ok(wallet); }
    if (path === `/api/v1/wallets/${tenantId}/transactions`) return ok({ items: [], pagination: { page: 1, limit: 15, total: 0, totalPages: 1 } });
    if (path === `/api/v1/wallets/${tenantId}/adjust`) { writes.push({ path, body: request.postDataJSON() }); return ok({ wallet, transaction: { id: "adjusted-once" } }); }
    if (path === "/api/v1/admin/rates") return ok([]);
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside fixture." } } });
  });
  return writes;
}

for (const theme of ["light", "dark"]) {
  test(`Finance saves explicit checkout tax and SwiftUPI credentials in the existing settings frame in ${theme}`, async ({ page, baseURL }) => {
    const writes = await fixture(page, baseURL!, "FINANCE", theme);
    if (theme === "dark") await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/payments", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Checkout tax rate", exact: true })).toBeVisible();
    await page.getByLabel("Tax (%)", { exact: true }).fill("0");
    await page.getByRole("button", { name: "Save checkout tax", exact: true }).click();
    await expect(page.getByText("Checkout tax saved.", { exact: true })).toBeVisible();
    expect(writes).toEqual([{ path: `${payments}/settings/checkout-tax`, body: { taxBps: 0 } }]);
    await page.getByRole("button", { name: /^SwiftUPI Collect software plan/ }).click();
    await page.getByLabel("SwiftUPI API key", { exact: true }).fill("sk_live_fixture");
    await page.getByLabel("SwiftUPI webhook signing secret", { exact: true }).fill("fixture-signing-secret");
    await page.getByLabel("Enable SwiftUPI for new payments", { exact: true }).check();
    await page.getByRole("button", { name: "Save and enable live SwiftUPI", exact: true }).click();
    await expect(page.getByText("SwiftUPI settings saved.", { exact: true })).toBeVisible();
    expect(writes[1]).toEqual({ path: `${payments}/settings/swiftupi`, body: { enabled: true, mode: "live", apiKey: "sk_live_fixture", webhookSecret: "fixture-signing-secret" } });
    await expect(page.getByLabel("SwiftUPI API key", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("SwiftUPI webhook signing secret", { exact: true })).toHaveValue("");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Finance reviews a tenant-bound wallet adjustment before a single ledger mutation", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, "FINANCE", "dark");
  await page.goto("/wallets", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Wallets & transactions" })).toBeVisible();
  await page.getByRole("button", { name: "Adjust balance", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Adjust balance" });
  await dialog.getByLabel("Direction", { exact: true }).selectOption("DEBIT");
  await dialog.getByLabel("Amount (credits)", { exact: true }).fill("250");
  await dialog.getByLabel("Reason for the ledger", { exact: true }).fill("Approved account correction");
  await dialog.getByRole("button", { name: "Review adjustment", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Debit 250 credits from Studio Bloom.", exact: true })).toBeFocused();
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: "Record adjustment", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([{ path: `/api/v1/wallets/${tenantId}/adjust`, body: { walletType: "WHATSAPP_USAGE", direction: "DEBIT", amountCredits: 250, reason: "Approved account correction" } }]);
});

test("Auditor retains payment and wallet reads without finance or rate mutation controls", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, "AUDITOR");
  await page.goto("/payments", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Checkout tax rate", exact: true })).toBeVisible();
  await expect(page.getByLabel("Tax (%)", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /^SwiftUPI Collect software plan/ }).click();
  await expect(page.getByText("An Owner or Finance admin can manage SwiftUPI settings.")).toBeVisible();
  await expect(page.getByLabel("SwiftUPI API key", { exact: true })).toHaveCount(0);
  await page.goto("/wallets", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Read-only access", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Studio Bloom", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Adjust balance", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Transfer credits", exact: true })).toHaveCount(0);
  await page.goto("/rates", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "WhatsApp rates", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add rate", exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Partner wallet updates alerts without sending platform-only credit controls", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, "PARTNER_OWNER");
  await page.goto("/wallets", { waitUntil: "domcontentloaded" });
  const settings = page.getByRole("heading", { name: "Settings", exact: true }).locator("..");
  await expect(settings.getByLabel("Wallet status", { exact: true })).toBeDisabled();
  await expect(settings.getByLabel("Wallet billing mode", { exact: true })).toBeDisabled();
  await expect(settings.getByLabel("Wallet credit limit", { exact: true })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Manual adjustment", exact: true })).toHaveCount(0);
  await settings.getByPlaceholder("Low balance alert", { exact: true }).fill("25");
  await settings.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([{ path: `/api/v1/wallets/${tenantId}/settings`, body: { walletType: "WHATSAPP_USAGE", lowBalanceThreshold: 25 } }]);
  await expect(page.getByRole("heading", { name: "Transfer credits", exact: true })).toBeVisible();
});
