import { expect, test, type Page } from "@playwright/test";

const basePlan = {
  description: null, messageQuota: 1_000_000, contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 50,
  campaignLimit: 1, features: [], chatbotEnabled: false, creativeStudioEnabled: false,
  adsIntegrationEnabled: false, apiAccessEnabled: false,
};
const free = { ...basePlan, id: "plan-free", name: "STARTER", displayName: "Free Forever", priceInPaisa: 0, billingCycle: "monthly", connectedNumberLimit: 1 };
const growth = { ...basePlan, id: "plan-growth", name: "GROWTH", displayName: "Growth", priceInPaisa: 990_000, billingCycle: "annual", connectedNumberLimit: 3 };
const pro = { ...basePlan, id: "plan-pro", name: "PRO", displayName: "Pro", priceInPaisa: 1_990_000, billingCycle: "yearly", connectedNumberLimit: 5 };
const plans = [free, growth, pro];

const templateFees = { enabled: false, feeInPaisa: 8, deliveredCount: 16, assessedInPaisa: 128, settledInPaisa: 64 };
const whatsappWallet = { id: "wallet-whatsapp", type: "WHATSAPP_USAGE", status: "ACTIVE", billingMode: "PREPAID", balanceCredits: 32, creditLimit: 0, lowBalanceThreshold: 10, autoRechargeEnabled: false };
const oldAiWallet = { ...whatsappWallet, id: "wallet-ai", type: "AI_CREDIT", balanceCredits: 42 };

async function mockPlans(page: Page, baseURL: string, options: { catalog?: Promise<void>; submit?: Promise<void>; fees?: typeof templateFees } = {}) {
  const origin = new URL(baseURL).origin;
  const requests: Array<{ planId: string }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-billing-access"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      if (url.origin === origin) await route.continue();
      else await route.abort();
      return;
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/pricing/plans":
        await options.catalog;
        return success(plans);
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
      case "/api/v1/billing":
        return success({
          tenant: { id: "fixture", name: "Workspace fixture", contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 50, campaignLimit: 1 },
          currentSubscription: { id: "subscription", status: "ACTIVE", currentPeriodStart: "2026-11-01", currentPeriodEnd: "2026-12-01", plan: free },
          plans,
          templateDeliveryFees: options.fees,
        });
      case "/api/v1/billing/plan-change-requests": {
        const body = request.postDataJSON();
        requests.push(body);
        await options.submit;
        const requestedPlan = plans.find((plan) => plan.id === body.planId)!;
        return success({ status: "requested", requestedPlan, message: `Plan change requested for ${requestedPlan.displayName}.` });
      }
      case "/api/v1/wallets":
        return success({ items: [{ tenant: { id: "fixture", name: "Workspace fixture", type: "BUSINESS" }, wallet: whatsappWallet, wallets: [whatsappWallet, oldAiWallet] }] });
      case "/api/v1/customer/wallets":
        return success({ wallets: [whatsappWallet, oldAiWallet], primaryWallet: whatsappWallet, aiWallet: oldAiWallet });
      case "/api/v1/customer/wallets/ledger":
        return success({ items: [] });
      case "/api/v1/customer/wallets/invoices":
        return success([]);
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
    }
  });
  return requests;
}

test("public pricing uses live annual tiers and compares the configured WhatsApp capacity", async ({ page, baseURL }) => {
  let publish!: () => void;
  const catalog = new Promise<void>((resolve) => { publish = resolve; });
  await mockPlans(page, baseURL!, { catalog });
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: "Free Forever", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create free account", exact: true })).toHaveAttribute("href", /\/signup$/);
  await expect(page.getByRole("link", { name: "Start free to request this plan" })).toHaveCount(0);
  publish();

  const paidLinks = page.getByRole("link", { name: "Start free to request this plan" });
  await expect(paidLinks).toHaveCount(2);
  await expect(paidLinks.nth(0)).toHaveAttribute("href", /\/signup\?billing=1&plan=GROWTH$/);
  await expect(paidLinks.nth(1)).toHaveAttribute("href", /\/signup\?billing=1&plan=PRO$/);
  const capacityRow = page.getByRole("row").filter({ hasText: "Connected WhatsApp numbers" });
  await expect(capacityRow.getByRole("cell")).toHaveText(["1", "3", "5"]);
  await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Price", exact: true }) }).getByRole("cell"))
    .toHaveText(["₹0 / month", "₹9,900 / year", "₹19,900 / year"]);
});

test("Billing keeps the requested tier selected and locks the other tier during review submission", async ({ page, baseURL }) => {
  let submit!: () => void;
  const pending = new Promise<void>((resolve) => { submit = resolve; });
  const requests = await mockPlans(page, baseURL!, { submit: pending });
  await page.goto("/dashboard/billing?billing=1&plan=GROWTH");

  const capacity = page.getByText("Connected WhatsApp numbers", { exact: true });
  const growthCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) });
  const proCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Pro", exact: true }) });
  await expect(growthCard.getByRole("button", { name: "Selected", exact: true })).toBeVisible();
  await expect(capacity.first().locator("..")).toContainText("1");
  await expect(capacity.last().locator("..")).toContainText("3");

  await proCard.getByRole("button", { name: "Select", exact: true }).click();
  await expect(capacity.last().locator("..")).toContainText("5");
  await page.getByRole("button", { name: "Request this plan" }).click();
  await expect(growthCard.getByRole("button", { name: "Select", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Sending..." })).toBeDisabled();
  await expect.poll(() => requests).toEqual([{ planId: pro.id }]);
  submit();

  await expect(page.getByRole("status").filter({ hasText: "Plan change requested for Pro." })).toBeVisible();
  await expect(growthCard.getByRole("button", { name: "Select", exact: true })).toBeEnabled();
  await expect(proCard.getByRole("button", { name: "Selected", exact: true })).toBeVisible();
  await expect(capacity.first().locator("..")).toContainText("1");
  await expect(capacity.last().locator("..")).toContainText("5");
  expect(requests).toEqual([{ planId: pro.id }]);
});

test("Billing shows exact INR template delivery fees and retains totals when paused", async ({ page, baseURL }) => {
  const fees = { ...templateFees, deliveredCount: 0, assessedInPaisa: 0, settledInPaisa: 0 };
  const requests = await mockPlans(page, baseURL!, { fees });
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("heading", { name: "Growth", exact: true })).toBeVisible();
  const summary = page.getByRole("region", { name: "Template delivery fees" });
  await expect(summary).toHaveCount(0);

  Object.assign(fees, templateFees, { enabled: true });
  await page.reload();
  await expect(summary.getByText("₹0.08 per eligible delivered template", { exact: true })).toBeVisible();
  await expect(summary.getByText(/marketing, utility, and authentication/)).toBeVisible();
  await expect(summary.getByText(/Chatbot messages and failed sends are excluded. Meta messaging charges are separate./)).toBeVisible();
  for (const [label, value] of [["Eligible templates delivered", "16"], ["Fees assessed", "₹1.28"], ["Fees settled", "₹0.64"]]) {
    await expect(summary.getByText(label, { exact: true }).locator("..")).toContainText(value);
  }
  await expect(page.getByRole("link", { name: "View payment history" })).toHaveAttribute("href", "/dashboard/wallet");
  await expect(summary.getByRole("button")).toHaveCount(0);

  fees.enabled = false;
  await page.reload();
  await expect(summary.getByText("New template delivery fees are paused", { exact: true })).toBeVisible();
  await expect(summary.getByText("Fees assessed", { exact: true }).locator("..")).toContainText("₹1.28");
  expect(requests).toEqual([]);
});

test("customer menu and Billing expose payment history without AI credit purchase", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPlans(page, baseURL!);
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("navigation", { name: "Quick navigation" }).getByRole("link", { name: "Billing" })).toBeVisible();
  const openSearch = page.getByRole("button", { name: "Search pages and tools" });
  await expect(openSearch).toBeVisible();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Search pages and tools" });
  await expect(search).toBeVisible();
  const query = search.getByRole("textbox");
  await expect(query).toBeFocused();
  await query.fill("drip");
  await expect(search.getByRole("link", { name: "Drip sequences" })).toHaveAttribute("href", "/dashboard/workflow-builder");
  await query.fill("wallet");
  await expect(search.getByText("No matching page")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications" })).toHaveCount(0);
  await expect(page.getByText("Unlock AI Receptionist")).toHaveCount(0);
  await page.getByRole("link", { name: "View payment history" }).click();
  await expect(page.getByRole("heading", { name: "Payment history & wallet" })).toBeVisible();
  await expect(page.getByText("WhatsApp Usage Wallet ledger")).toBeVisible();
  await expect(page.getByText("AI Credit Wallet")).toHaveCount(0);
  await expect(page.getByText("Buy credits")).toHaveCount(0);
});
