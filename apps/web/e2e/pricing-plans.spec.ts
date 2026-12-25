import { expect, test, type Page } from "@playwright/test";

const basePlan = {
  description: null, messageQuota: 1_000_000, contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 50,
  campaignLimit: 1, features: [], chatbotEnabled: false, creativeStudioEnabled: false,
  adsIntegrationEnabled: false, apiAccessEnabled: false,
};
const free = { ...basePlan, id: "plan-free", name: "STARTER", displayName: "Free Forever", priceInPaisa: 0, billingCycle: "monthly", connectedNumberLimit: 1 };
const solo = { ...basePlan, id: "plan-solo", name: "SOLO", displayName: "Solo", priceInPaisa: 399_900, billingCycle: "annual", connectedNumberLimit: 1 };
const growth = { ...basePlan, id: "plan-growth", name: "GROWTH", displayName: "Growth", priceInPaisa: 599_900, billingCycle: "annual", connectedNumberLimit: 5 };
const pro = { ...basePlan, id: "plan-pro", name: "PRO", displayName: "Pro", priceInPaisa: 749_900, billingCycle: "yearly", connectedNumberLimit: 10 };
const plans = [free, solo, growth, pro];
const addOns = [
  { key: "business-verification", name: "Business verification assistance", description: "Meta decides the outcome.", priceInPaisa: 200_000 },
  { key: "extra-whatsapp-number", name: "Extra WhatsApp number", description: "One more WhatsApp number.", priceInPaisa: 79_900 },
  { key: "extra-agent-seat", name: "Extra Agent seat", description: "One more Agent seat on your account.", priceInPaisa: 50_000 },
];

const templateFees = { enabled: false, feeInPaisa: 8, deliveredCount: 16, assessedInPaisa: 128, settledInPaisa: 64 };
const whatsappWallet = { id: "wallet-whatsapp", type: "WHATSAPP_USAGE", status: "ACTIVE", billingMode: "PREPAID", balanceCredits: 32, creditLimit: 0, lowBalanceThreshold: 10, autoRechargeEnabled: false };
const oldAiWallet = { ...whatsappWallet, id: "wallet-ai", type: "AI_CREDIT", balanceCredits: 42 };
const invoice = { id: "invoice-1", invoiceNumber: "INV-2611-0042", currency: "INR", amountInPaisa: 50_125, status: "paid", paymentOrderId: "payment-1", createdAt: "2026-11-02T12:00:00Z", paidAt: "2026-11-02T12:00:00Z" };
const freeSubscription = { id: "subscription", status: "ACTIVE", currentPeriodStart: "2026-11-01", currentPeriodEnd: "2026-12-01", plan: free };
const checkoutId = "c123456789012345678901234";
const checkoutOffer = { planId: solo.id, subtotalInPaisa: solo.priceInPaisa, taxInPaisa: 47_988, amountInPaisa: 447_888, currency: "INR", periodMonths: 12 };
const partnerPlan = { ...growth, priceInPaisa: 123_400, checkoutAvailable: true };
const partnerCheckoutId = "c234567890123456789012345";
const partnerSwiftCredential = "c345678901234567890123456";
const partnerSwiftUrl = "https://app.swiftupi.com/pay/localPartnerFixture123";
const blueTickUrl = "https://app.swiftupi.com/pay/blueTickFixture123";
const blueTickOrderId = "c567890123456789012345678";
const blueTickQuote = { subtotalInPaisa: 3_389_831, taxInPaisa: 610_169, amountInPaisa: 4_000_000, currency: "INR" };
type ScheduledDowngrade = { targetPlanId: string; effectiveAt: string; planName: string };

async function mockPlans(page: Page, baseURL: string, options: {
  catalog?: Promise<void>;
  submit?: Promise<void>;
  submitCheckout?: Promise<void>;
  fees?: typeof templateFees;
  role?: "BUSINESS_ADMIN" | "AGENT";
  billingPlans?: typeof plans;
  currentSubscription?: typeof freeSubscription | null;
  previousSubscription?: typeof freeSubscription | null;
  invoices?: Array<Omit<typeof invoice, "paymentOrderId"> & { paymentOrderId?: string; autoRechargeTransactionId?: string }>;
  checkoutEnabled?: boolean;
  checkoutOffer?: typeof checkoutOffer & { creditInPaisa?: number; planPriceInPaisa?: number };
  checkoutGateways?: Array<"RAZORPAY" | "SWIFTUPI">;
  catalogSource?: "DIRECT" | "PARTNER";
  partnerCatalogMode?: "RESELLER";
  partnerCheckout?: { confirmation: Promise<void> };
  downgrade?: { eligiblePlanIds: string[]; scheduled?: ScheduledDowngrade };
  submitDowngrade?: Promise<void>;
  blueTick?: boolean;
} = {}) {
  const origin = new URL(baseURL).origin;
  const billingPlans = options.billingPlans ?? plans;
  const purchaseOffer = options.checkoutOffer ?? checkoutOffer;
  const purchasedPlan = billingPlans.find(plan => plan.id === purchaseOffer.planId) ?? solo;
  const requests: Array<{ planId: string }> = [];
  const supportRequests: Array<{ subject: string; initialMessage: string }> = [];
  const invoiceDownloads: Array<string | undefined> = [];
  const checkoutRequests: Array<{ planId: string; expectedAmountInPaisa: number; idempotencyKey: string; gateway?: string }> = [];
  const directCheckoutStatusChecks: string[] = [];
  const partnerCheckoutRequests: Array<{ planId: string; credentialId: string; expectedAmountInPaisa: number; idempotencyKey: string }> = [];
  const partnerStatusChecks: string[] = [];
  const downgradeRequests: Array<{ method: string; planId?: string }> = [];
  const blueTickPurchases: Array<{ expectedAmountInPaisa: number; idempotencyKey: string }> = [];
  const blueTickStatusChecks: string[] = [];
  const blueTickDetails: Array<{ name: string; whatsappNumber: string; email: string }> = [];
  const razorpayUrl = "https://rzp.io/i/localFixture123";
  const swiftUpiUrl = "https://app.swiftupi.com/pay/localFixture123";
  let checkoutPaid = false;
  let scheduled = options.downgrade?.scheduled ?? null;
  let blueTickOrder: { id: string; status: "PENDING" | "PAID"; paymentUrl: string | null; supportTicketId: string | null } | null = null;
  let partnerPayment: { id: string; planId: string; gateway: string; status: string; amountInPaisa: number; paymentUrl: string | null; createdAt: string } | null = null;
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-billing-access"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      if (options.checkoutEnabled && [razorpayUrl, swiftUpiUrl].includes(url.href)) {
        await route.fulfill({ contentType: "text/html", body: "<h1>Hosted payment test</h1>" });
      } else if (options.partnerCheckout && url.href === partnerSwiftUrl) {
        await route.fulfill({ contentType: "text/html", body: `<h1>SwiftUPI hosted payment test</h1><a href="${origin}/billing/partner-payments?checkout=${partnerCheckoutId}&amp;status=paid">Return to provider payments</a>` });
      } else if (options.blueTick && url.href === blueTickUrl) {
        await route.fulfill({ contentType: "text/html", body: `<h1>Blue Tick hosted payment test</h1><a href="${origin}/dashboard/billing/blue-tick?order=${blueTickOrderId}&amp;status=paid">Return to Billing</a>` });
      } else if (url.origin === origin) await route.continue();
      else await route.abort();
      return;
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const partnerStatusId = url.pathname.match(/^\/api\/v1\/partner-retail-checkouts\/([^/]+)\/check-status$/)?.[1];
    if (options.partnerCheckout && partnerStatusId) {
      partnerStatusChecks.push(partnerStatusId);
      if (partnerStatusId !== partnerPayment?.id) {
        return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Payment not found." } } });
      }
      await options.partnerCheckout.confirmation;
      partnerPayment = { ...partnerPayment, status: "PAID", paymentUrl: null };
      return success(partnerPayment);
    }
    switch (url.pathname) {
      case "/api/v1/pricing/plans":
        await options.catalog;
        return success(plans);
      case "/api/v1/pricing/add-ons":
        return success(options.blueTick ? [...addOns, {
          key: "blue-tick", name: "WhatsApp Blue Tick assistance", priceInPaisa: 4_000_000, priceIncludesTax: true,
          description: "Meta decides the outcome.",
        }] : addOns);
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: options.role ?? "BUSINESS_ADMIN" } });
      case "/api/v1/billing":
        return success({
          tenant: { id: "fixture", name: "Workspace fixture", contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 50, campaignLimit: 1 },
          currentSubscription: checkoutPaid ? { ...freeSubscription, plan: purchasedPlan } : (options.currentSubscription === undefined ? freeSubscription : options.currentSubscription),
          previousSubscription: options.previousSubscription,
          plans: billingPlans,
          catalogSource: options.catalogSource ?? "DIRECT",
          partnerCatalogMode: options.partnerCatalogMode,
          connectedNumbersUsed: 1,
          templatesDeliveredThisMonth: 24,
          templateDeliveryFees: options.fees,
          planCheckoutOffers: options.checkoutEnabled ? [purchaseOffer] : [],
          planCheckoutGateways: options.checkoutGateways,
        });
      case "/api/v1/billing/plan-checkouts": {
        const checkout = request.postDataJSON();
        checkoutRequests.push(checkout);
        await options.submitCheckout;
        return success({ ...purchaseOffer, id: checkoutId, planName: purchasedPlan.displayName, status: "PENDING",
          gateway: checkout.gateway, paymentUrl: checkout.gateway === "SWIFTUPI" ? swiftUpiUrl : razorpayUrl });
      }
      case `/api/v1/billing/plan-checkouts/${checkoutId}/check-status`:
        directCheckoutStatusChecks.push(checkoutId);
        checkoutPaid = true;
        return success({ ...purchaseOffer, id: checkoutId, planName: purchasedPlan.displayName, status: "PAID", paymentUrl: null });
      case "/api/v1/billing/plan-downgrade": {
        const method = request.method();
        const planId = method === "PUT" ? request.postDataJSON().planId as string : undefined;
        downgradeRequests.push({ method, ...(planId && { planId }) });
        if (!options.downgrade) {
          return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Downgrade options are unavailable." } } });
        }
        if (planId) {
          await options.submitDowngrade;
          scheduled = {
            targetPlanId: planId,
            effectiveAt: options.currentSubscription!.currentPeriodEnd,
            planName: billingPlans.find(plan => plan.id === planId)!.displayName,
          };
        } else if (method === "DELETE") scheduled = null;
        return success({ eligiblePlanIds: options.downgrade.eligiblePlanIds, scheduled });
      }
      case "/api/v1/billing/blue-tick": {
        if (request.method() === "POST") {
          blueTickPurchases.push(request.postDataJSON());
          blueTickOrder = { id: blueTickOrderId, status: "PENDING", paymentUrl: blueTickUrl, supportTicketId: null };
          return success({ ...blueTickQuote, ...blueTickOrder, createdAt: "2026-11-21T00:00:00Z" });
        }
        return success({ quote: blueTickQuote, orders: blueTickOrder ? [{ ...blueTickQuote, ...blueTickOrder, createdAt: "2026-11-21T00:00:00Z" }] : [] });
      }
      case `/api/v1/billing/blue-tick/${blueTickOrderId}/check-status`:
        blueTickStatusChecks.push(blueTickOrderId);
        if (blueTickStatusChecks.length === 2 && blueTickOrder) blueTickOrder = { ...blueTickOrder, status: "PAID", paymentUrl: null };
        return success({ ...blueTickQuote, ...blueTickOrder, createdAt: "2026-11-21T00:00:00Z" });
      case `/api/v1/billing/blue-tick/${blueTickOrderId}/details`:
        blueTickDetails.push(request.postDataJSON());
        if (blueTickOrder) blueTickOrder = { ...blueTickOrder, supportTicketId: "blue-tick-support" };
        return success({ ...blueTickQuote, ...blueTickOrder, createdAt: "2026-11-21T00:00:00Z" });
      case "/api/v1/partner-retail-checkouts":
        if (request.method() === "POST") {
          partnerCheckoutRequests.push(request.postDataJSON());
          partnerPayment = { id: partnerCheckoutId, planId: partnerPlan.id, gateway: "SWIFTUPI", status: "PENDING",
            amountInPaisa: 145_612, paymentUrl: partnerSwiftUrl, createdAt: "2026-11-20T00:00:00Z" };
          return success(partnerPayment);
        }
        return success({ enabled: Boolean(options.partnerCheckout), plans: [partnerPlan], gateways: [
          { id: "c456789012345678901234567", gateway: "RAZORPAY", taxBps: 0 },
          { id: partnerSwiftCredential, gateway: "SWIFTUPI", taxBps: 1800 },
        ], checkouts: partnerPayment ? [partnerPayment] : [] });
      case "/api/v1/billing/plan-change-requests": {
        const body = request.postDataJSON();
        requests.push(body);
        await options.submit;
        const requestedPlan = billingPlans.find((plan) => plan.id === body.planId)!;
        return success({ status: "requested", requestedPlan, message: `Plan change requested for ${requestedPlan.displayName}.` });
      }
      case "/api/v1/wallets":
        return success({ items: [{ tenant: { id: "fixture", name: "Workspace fixture", type: "BUSINESS" }, wallet: whatsappWallet, wallets: [whatsappWallet, oldAiWallet] }] });
      case "/api/v1/customer/wallets":
        return success({ wallets: [whatsappWallet, oldAiWallet], primaryWallet: whatsappWallet, aiWallet: oldAiWallet });
      case "/api/v1/customer/wallets/ledger":
        return success({ items: [] });
      case "/api/v1/customer/wallets/invoices":
        return success(options.invoices ?? []);
      case "/api/v1/customer/wallets/invoices/invoice-1/pdf":
        invoiceDownloads.push(request.headers().authorization);
        return route.fulfill({ headers, contentType: "application/pdf", body: "%PDF-1.4\n" });
      case "/api/v1/support-tickets":
        if (request.method() === "POST") {
          supportRequests.push(request.postDataJSON());
          return success({ id: "add-on-ticket" });
        }
        return success([]);
      case "/api/v1/support-tickets/add-on-ticket":
        return success({ id: "add-on-ticket", subject: supportRequests[0]?.subject, status: "NEW", priority: "MEDIUM", messages: [] });
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
    }
  });
  return { requests, supportRequests, invoiceDownloads, checkoutRequests, directCheckoutStatusChecks, partnerCheckoutRequests, partnerStatusChecks,
    downgradeRequests, blueTickPurchases, blueTickStatusChecks, blueTickDetails };
}

test("Buy Now opens the card’s plan directly and activates it after server confirmation", async ({ page, baseURL }) => {
  const { checkoutRequests, requests } = await mockPlans(page, baseURL!, { checkoutEnabled: true });
  const review = page.getByRole("region", { name: "Selected plan", exact: true });
  await page.goto("/dashboard/billing?plan=growth");
  await expect(review.getByText("Growth", { exact: true })).toBeVisible();
  const soloCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Solo", exact: true }) });
  await expect(soloCard.getByText("Pay ₹4,478.88 via Razorpay. Includes ₹479.88 tax.")).toBeVisible();
  expect(checkoutRequests).toEqual([]);
  await soloCard.getByRole("button", { name: "Buy Now" }).click();
  await expect(page.getByRole("heading", { name: "Hosted payment test" })).toBeVisible();
  expect(checkoutRequests).toEqual([{ planId: solo.id, expectedAmountInPaisa: 447_888, idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/) }]);
  expect(requests).toEqual([]);
  await page.goto(`/dashboard/billing?checkout=${checkoutId}&razorpay_payment_link_status=paid`);
  await expect(page.getByText("Payment confirmed. Your plan is active and its invoice is available below.")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/billing$/);
  await expect(soloCard.getByRole("button", { name: "Buy Now", exact: true })).toBeVisible();
});

test("Buy Now renews the current Pro plan directly through SwiftUPI", async ({ page, baseURL }) => {
  const { checkoutRequests, requests } = await mockPlans(page, baseURL!, {
    currentSubscription: { ...freeSubscription, currentPeriodEnd: "2099-12-01", plan: pro },
    checkoutEnabled: true,
    checkoutOffer: { ...checkoutOffer, planId: pro.id, subtotalInPaisa: pro.priceInPaisa, taxInPaisa: 134_982, amountInPaisa: 884_882 },
    checkoutGateways: ["SWIFTUPI"],
  });
  await page.goto("/dashboard/billing");
  const proCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Pro", exact: true }) });
  await expect(proCard.getByText("Renews your current plan for one year after this term ends.")).toBeVisible();
  await expect(proCard.getByText("Pay ₹8,848.82 via SwiftUPI. Includes ₹1,349.82 tax.")).toBeVisible();
  const growthCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) });
  await expect(growthCard.getByRole("button", { name: "Buy Now", exact: true })).toHaveCount(0);
  await growthCard.getByRole("button", { name: "Review plan", exact: true }).click();
  await expect(page.getByText("You can request a plan change for review while your paid plan is active.")).toBeVisible();
  await proCard.getByRole("button", { name: "Buy Now", exact: true }).click();
  await expect(page).toHaveURL("https://app.swiftupi.com/pay/localFixture123");
  expect(checkoutRequests).toEqual([{ planId: pro.id, expectedAmountInPaisa: 884_882,
    gateway: "SWIFTUPI", idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/) }]);
  expect(requests).toEqual([]);
});

test("an upgrade shows the unused credit and sends the exact approved total to SwiftUPI", async ({ page, baseURL }) => {
  const { checkoutRequests } = await mockPlans(page, baseURL!, {
    currentSubscription: { ...freeSubscription, currentPeriodEnd: "2099-12-01", plan: growth },
    checkoutEnabled: true,
    checkoutGateways: ["SWIFTUPI"],
    checkoutOffer: { ...checkoutOffer, planId: pro.id, planPriceInPaisa: pro.priceInPaisa, creditInPaisa: 299_950,
      subtotalInPaisa: 449_950, taxInPaisa: 80_991, amountInPaisa: 530_941 },
  });
  await page.goto("/dashboard/billing");
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Pro", exact: true }) });
  const breakdown = card.getByLabel("Upgrade price breakdown");
  await expect(breakdown).toContainText("Plan price₹7,499.00");
  await expect(breakdown).toContainText("Unused plan credit-₹2,999.50");
  await expect(breakdown).toContainText("Net subtotal₹4,499.50");
  await expect(breakdown).toContainText("Tax₹809.91");
  await expect(breakdown).toContainText("Total today₹5,309.41");
  await expect(card).toContainText("Your new yearly term starts after payment is confirmed.");
  await card.getByRole("button", { name: "Upgrade Now", exact: true }).click();
  await expect(page).toHaveURL("https://app.swiftupi.com/pay/localFixture123");
  expect(checkoutRequests).toEqual([{ planId: pro.id, expectedAmountInPaisa: 530_941,
    gateway: "SWIFTUPI", idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/) }]);
});

test("an admin can schedule and cancel a lower plan without opening payment", async ({ page, baseURL }) => {
  let releaseDowngrade!: () => void;
  const submitDowngrade = new Promise<void>(resolve => { releaseDowngrade = resolve; });
  const { checkoutRequests, downgradeRequests } = await mockPlans(page, baseURL!, {
    currentSubscription: { ...freeSubscription, currentPeriodEnd: "2099-12-01T00:00:00.000Z", plan: pro },
    checkoutEnabled: true,
    checkoutOffer: { ...checkoutOffer, planId: pro.id, subtotalInPaisa: pro.priceInPaisa, taxInPaisa: 134_982, amountInPaisa: 884_882 },
    downgrade: { eligiblePlanIds: [growth.id, free.id] },
    submitDowngrade,
  });
  await page.goto("/dashboard/billing");
  const review = page.getByRole("region", { name: "Selected plan" });
  const growthCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) });
  const proCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Pro", exact: true }) });
  await expect(proCard.getByRole("button", { name: "Buy Now" })).toBeVisible();
  await growthCard.getByRole("button", { name: "Review downgrade" }).click();
  await expect(review).toContainText("At expiry you can start the new term by paying the full plan price at checkout.");
  const schedule = review.getByRole("button", { name: "Schedule downgrade", exact: true });
  try {
    await schedule.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await expect.poll(() => downgradeRequests.filter(({ method }) => method === "PUT")).toEqual([{ method: "PUT", planId: growth.id }]);
    await expect(review.getByRole("button")).toBeDisabled();
  } finally {
    releaseDowngrade();
  }
  const scheduled = page.getByRole("region", { name: "Scheduled downgrade" });
  await expect(scheduled).toContainText("Scheduled downgrade to Growth");
  await expect(scheduled.locator("time")).toHaveAttribute("datetime", "2099-12-01T00:00:00.000Z");
  await expect(proCard.getByRole("button", { name: "Buy Now" })).toHaveCount(0);
  await expect(proCard).toContainText("Cancel the scheduled downgrade before renewing.");
  await scheduled.getByRole("button", { name: "Cancel scheduled downgrade" }).click();
  await expect(page.getByText("Scheduled downgrade cancelled.", { exact: true })).toBeVisible();
  await expect(scheduled).toHaveCount(0);
  await expect(proCard.getByRole("button", { name: "Buy Now" })).toBeVisible();
  const freeCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Free Forever", exact: true }) });
  await freeCard.getByRole("button", { name: "Review downgrade" }).click();
  await expect(review).toContainText("Your workspace moves to Free at expiry if it fits the plan limits.");
  await schedule.click();
  await expect(scheduled).toContainText("Scheduled downgrade to Free Forever");
  expect(downgradeRequests.filter(({ method }) => method !== "GET")).toEqual([
    { method: "PUT", planId: growth.id }, { method: "DELETE" }, { method: "PUT", planId: free.id },
  ]);
  expect(checkoutRequests).toEqual([]);
});

test("a scheduled paid downgrade uses full price checkout once it is due", async ({ page, baseURL }) => {
  const { checkoutRequests } = await mockPlans(page, baseURL!, {
    currentSubscription: null,
    previousSubscription: { ...freeSubscription, currentPeriodEnd: "2025-12-01", status: "EXPIRED", plan: pro },
    downgrade: { eligiblePlanIds: [], scheduled: { targetPlanId: growth.id, planName: growth.displayName, effectiveAt: "2025-12-01" } },
    checkoutEnabled: true,
    checkoutGateways: ["SWIFTUPI"],
    checkoutOffer: { ...checkoutOffer, planId: growth.id, subtotalInPaisa: growth.priceInPaisa, taxInPaisa: 107_982, amountInPaisa: 707_882 },
  });
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("region", { name: "Scheduled downgrade" })).toContainText("Confirm payment at the full plan price");
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) });
  await expect(card.getByText("Pay ₹7,078.82 via SwiftUPI. Includes ₹1,079.82 tax.")).toBeVisible();
  await card.getByRole("button", { name: "Buy Now", exact: true }).click();
  await expect(page).toHaveURL("https://app.swiftupi.com/pay/localFixture123");
  expect(checkoutRequests[0]).toMatchObject({ planId: growth.id, expectedAmountInPaisa: 707_882, gateway: "SWIFTUPI" });
});

test("Blue Tick details become available only after verified payment", async ({ page, baseURL }) => {
  const { blueTickPurchases, blueTickStatusChecks, blueTickDetails } = await mockPlans(page, baseURL!, { blueTick: true });
  await page.goto("/pricing");
  const publicAddOn = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "WhatsApp Blue Tick assistance", exact: true }) });
  await expect(publicAddOn.getByRole("link", { name: "Sign in to buy in Billing" })).toHaveAttribute("href", /\/login\?billing=1$/);
  await page.goto("/dashboard/support?addOn=blue-tick", { waitUntil: "commit" });
  await expect(page).toHaveURL(/\/dashboard\/billing\/blue-tick$/);
  await expect(page.getByRole("form", { name: "Blue Tick assistance details" })).toHaveCount(0);
  await page.goto("/dashboard/billing");
  const addOn = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "WhatsApp Blue Tick assistance", exact: true }) });
  await expect(addOn).toContainText("₹40,000 incl. GST");
  await addOn.getByRole("link", { name: "View Blue Tick checkout" }).click();
  await expect(page.getByRole("heading", { name: "WhatsApp Blue Tick assistance", exact: true })).toBeVisible();
  const form = page.getByRole("form", { name: "Blue Tick assistance details" });
  await expect(form).toHaveCount(0);
  const purchase = page.getByRole("region", { name: "Purchase assistance" });
  await expect(purchase).toContainText("Total₹40,000.00");
  await purchase.getByRole("button", { name: "Buy Now" }).click();
  await expect(page).toHaveURL(blueTickUrl);
  expect(blueTickPurchases).toEqual([{ expectedAmountInPaisa: 4_000_000, idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/) }]);

  await page.getByRole("link", { name: "Return to Billing" }).click();
  await expect.poll(() => blueTickStatusChecks.length).toBe(1);
  await expect(page.getByText("Waiting for payment verification.", { exact: true })).toBeVisible();
  await expect(form).toHaveCount(0);
  expect(blueTickDetails).toEqual([]);

  await page.getByRole("button", { name: "Check payment status" }).click();
  await expect(form).toBeVisible();
  await form.getByLabel("Name", { exact: true }).fill("Account Owner");
  await form.getByLabel("WhatsApp number", { exact: true }).fill("+919000000001");
  await form.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await form.getByRole("button", { name: "Send to Support" }).click();
  await expect(page.getByText("Payment confirmed. Support has received your details.")).toBeVisible();
  expect(blueTickDetails).toEqual([{ name: "Account Owner", whatsappNumber: "+919000000001", email: "owner@example.test" }]);
});

test("Billing opens the selected SwiftUPI checkout for the approved total", async ({ page, baseURL }) => {
  let releaseCheckout!: () => void;
  const submitCheckout = new Promise<void>(resolve => { releaseCheckout = resolve; });
  const { checkoutRequests, requests } = await mockPlans(page, baseURL!, {
    checkoutEnabled: true,
    checkoutGateways: ["RAZORPAY", "SWIFTUPI"],
    submitCheckout,
  });
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/dashboard/billing?plan=solo");
  await page.getByLabel("Payment provider", { exact: true }).selectOption("SWIFTUPI");
  const soloCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Solo", exact: true }) });
  await expect(soloCard.getByText("Pay ₹4,478.88 via SwiftUPI. Includes ₹479.88 tax.")).toBeVisible();
  const buy = soloCard.getByRole("button", { name: "Buy Now" });
  try {
    await buy.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(buy).toBeDisabled();
    await expect.poll(() => checkoutRequests.length).toBe(1);
  } finally {
    releaseCheckout();
  }
  await expect(page).toHaveURL("https://app.swiftupi.com/pay/localFixture123");
  await expect(page.getByRole("heading", { name: "Hosted payment test" })).toBeVisible();
  expect(checkoutRequests).toEqual([{ planId: solo.id, expectedAmountInPaisa: 447_888,
    gateway: "SWIFTUPI", idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/) }]);
  expect(requests).toEqual([]);
});

test("public pricing uses live annual tiers and compares the configured WhatsApp capacity", async ({ page, baseURL }) => {
  let publish!: () => void;
  const catalog = new Promise<void>((resolve) => { publish = resolve; });
  await mockPlans(page, baseURL!, { catalog });
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: "Free Forever", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create free account", exact: true })).toHaveAttribute("href", /\/signup$/);
  await expect(page.getByRole("link", { name: /^Buy (Solo|Growth|Pro)$/ })).toHaveCount(0);
  publish();

  const paidLinks = page.getByRole("link", { name: /^Buy (Solo|Growth|Pro)$/ });
  await expect(paidLinks).toHaveCount(3);
  await expect(paidLinks.nth(0)).toHaveAttribute("href", /\/signup\?billing=1&plan=plan-solo$/);
  await expect(paidLinks.nth(1)).toHaveAttribute("href", /\/signup\?billing=1&plan=plan-growth$/);
  await expect(paidLinks.nth(2)).toHaveAttribute("href", /\/signup\?billing=1&plan=plan-pro$/);
  const capacityRow = page.getByRole("row").filter({ hasText: "Connected WhatsApp numbers" });
  await expect(capacityRow.getByRole("cell")).toHaveText(["1", "1", "5", "10"]);
  await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Price", exact: true }) }).getByRole("cell"))
    .toHaveText(["₹0 / month", "₹3,999 / year", "₹5,999 / year", "₹7,499 / year"]);
});

test("Billing keeps the requested tier selected and locks the other tier during review submission", async ({ page, baseURL }) => {
  let submit!: () => void;
  const pending = new Promise<void>((resolve) => { submit = resolve; });
  const { requests } = await mockPlans(page, baseURL!, { submit: pending });
  await page.goto("/dashboard/billing?billing=1&plan=GROWTH");

  const capacity = page.getByText("Connected WhatsApp numbers", { exact: true });
  const growthCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) });
  const proCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Pro", exact: true }) });
  await expect(growthCard.getByRole("button", { name: "Selected", exact: true })).toBeVisible();
  await expect(page.getByText("Templates delivered this month (UTC)", { exact: true }).locator("..")).toContainText("24");
  await page.getByRole("button", { name: "Monthly", exact: true }).click();
  await expect(growthCard).toHaveCount(0);
  await expect(page.getByText("No paid monthly plans are available.")).toBeVisible();
  await page.getByRole("button", { name: "Yearly", exact: true }).click();
  await expect(growthCard.getByRole("button", { name: "Selected", exact: true })).toBeVisible();
  await expect(capacity.first().locator("..")).toContainText("1 / 1");
  await expect(capacity.last().locator("..")).toContainText("5");

  await proCard.getByRole("button", { name: "Review plan", exact: true }).click();
  await expect(page.getByText("Online payment is currently unavailable for this plan. You can request it for review.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy Now", exact: true })).toHaveCount(0);
  await expect(capacity.last().locator("..")).toContainText("10");
  await page.getByRole("button", { name: "Request this plan" }).click();
  await expect(growthCard.getByRole("button", { name: "Review plan", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Sending..." })).toBeDisabled();
  await expect.poll(() => requests).toEqual([{ planId: pro.id }]);
  submit();

  await expect(page.getByRole("status").filter({ hasText: "Plan change requested for Pro." })).toBeVisible();
  await expect(growthCard.getByRole("button", { name: "Review plan", exact: true })).toBeEnabled();
  await expect(proCard.getByRole("button", { name: "Selected", exact: true })).toBeVisible();
  await expect(capacity.first().locator("..")).toContainText("1 / 1");
  await expect(capacity.last().locator("..")).toContainText("10");
  expect(requests).toEqual([{ planId: pro.id }]);
});

test("Billing opens a configured monthly catalog plan and keeps quarterly plans behind their own filter", async ({ page, baseURL }) => {
  const monthly = { ...solo, id: "fixture-monthly", name: "MONTHLY_FIXTURE", displayName: "Monthly fixture", priceInPaisa: 45_600, billingCycle: "monthly" };
  const quarterly = { ...monthly, id: "fixture-quarterly", name: "QUARTERLY_FIXTURE", displayName: "Quarterly fixture", billingCycle: "quarterly" };
  const { requests } = await mockPlans(page, baseURL!, { billingPlans: [...plans, monthly, quarterly] });
  await page.goto("/dashboard/billing?plan=fixture-monthly");
  await expect(page.getByRole("button", { name: "Monthly", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Available plans" })).toContainText("₹456 / month");
  await expect(page.getByRole("heading", { name: "Solo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Quarterly", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("heading", { name: "Quarterly fixture", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Request this plan" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Plan change requested for Monthly fixture." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Monthly", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(requests).toEqual([{ planId: monthly.id }]);
});

test("public and owner billing share one-time add-ons and open a support draft before submission", async ({ page, baseURL }) => {
  const { requests, supportRequests } = await mockPlans(page, baseURL!);
  await page.goto("/pricing");
  const publicCatalog = page.getByRole("region", { name: "Paid add-ons" });
  await expect(publicCatalog.getByRole("article")).toHaveCount(3);
  await expect(publicCatalog.getByText("One-time prices before GST.", { exact: false })).toBeVisible();
  await expect(publicCatalog.getByRole("article").filter({ hasText: "Business verification assistance" })).toContainText("₹2,000");
  for (const [name, price] of [["Extra WhatsApp number", "₹799 + GST"], ["Extra Agent seat", "₹500 + GST"]]) {
    await expect(publicCatalog.getByRole("article").filter({ hasText: name })).toContainText(price);
  }

  await publicCatalog.getByRole("link", { name: "Sign in to request Extra Agent seat" }).click();
  await expect(page).toHaveURL(/\/login\?billing=1$/);
  const billingCatalog = page.getByRole("region", { name: "Paid add-ons" });
  for (const addOn of addOns) {
    await page.goto("/dashboard/billing");
    const requestAddOn = billingCatalog.getByRole("link", { name: `Request ${addOn.name}` });
    await expect(requestAddOn).toHaveAttribute("href", `/dashboard/support?addOn=${addOn.key}`);
    await requestAddOn.click();
    await expect(page.getByLabel("Subject")).toHaveValue(`Add-on request: ${addOn.name}`);
    await expect(page.getByLabel("Message")).toHaveValue(/Please confirm availability and the total including any applicable GST/);
  }
  expect(supportRequests).toEqual([]);
  await page.getByRole("button", { name: "Submit ticket" }).click();
  await expect.poll(() => supportRequests).toEqual([expect.objectContaining({ subject: "Add-on request: Extra Agent seat" })]);
  expect(requests).toEqual([]);
  await page.goto("/dashboard/support?addOn=unlisted-offer");
  await expect(page.getByText("This add-on is unavailable. Check Billing for current options.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New support ticket" })).toHaveCount(0);
});

test("an Agent cannot open the add-on request or owner Billing", async ({ page, baseURL }) => {
  const { supportRequests } = await mockPlans(page, baseURL!, { role: "AGENT" });
  await page.goto("/dashboard/billing");
  await expect(page).toHaveURL(/\/agent\/home$/);
  await expect(page.getByRole("region", { name: "Paid add-ons" })).toHaveCount(0);
  await page.goto("/dashboard/support?addOn=extra-agent-seat");
  await expect(page).toHaveURL(/\/agent\/home$/);
  await expect(page.getByRole("heading", { name: "New support ticket" })).toHaveCount(0);
  expect(supportRequests).toEqual([]);
});

test("Billing shows exact INR template delivery fees and retains totals when paused", async ({ page, baseURL }) => {
  const fees = { ...templateFees, deliveredCount: 0, assessedInPaisa: 0, settledInPaisa: 0 };
  const { requests } = await mockPlans(page, baseURL!, { fees });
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
  const query = search.getByRole("searchbox");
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
  await expect(page.getByRole("heading", { name: "Wallet & AI credits" })).toBeVisible();
  await expect(page.getByText("WhatsApp Usage Wallet ledger")).toBeVisible();
  await expect(page.getByText("AI Credit Wallet")).toHaveCount(0);
  await expect(page.getByText("Buy credits")).toHaveCount(0);
});

test("A paid invoice is downloadable with authentication from Billing and visible in payment history", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { invoiceDownloads } = await mockPlans(page, baseURL!, {
    invoices: [
      invoice,
      { ...invoice, id: "invoice-auto", invoiceNumber: "INV-2611-0043", paymentOrderId: undefined, autoRechargeTransactionId: "auto-recharge-1" },
      { ...invoice, id: "invoice-draft", invoiceNumber: "INV-DRAFT", status: "draft" },
    ],
  });
  await page.goto("/dashboard/billing");
  const invoices = page.getByRole("region", { name: "Purchase invoices" });
  const purchased = invoices.getByRole("listitem").filter({ hasText: invoice.invoiceNumber });
  await expect(invoices.getByText(invoice.invoiceNumber, { exact: true })).toBeVisible();
  await expect(purchased.getByText("₹501.25", { exact: true })).toBeVisible();
  await expect(invoices.getByRole("listitem").filter({ hasText: "INV-2611-0043" })).toContainText("Wallet recharge");
  await expect(invoices.getByText("INV-DRAFT")).toHaveCount(0);
  const downloaded = page.waitForEvent("download");
  await invoices.getByRole("button", { name: `Download PDF for invoice ${invoice.invoiceNumber}` }).click();
  expect((await downloaded).suggestedFilename()).toBe(`${invoice.invoiceNumber}.pdf`);
  expect(invoiceDownloads).toEqual(["Bearer mock-billing-access"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole("link", { name: "View payment history" }).click();
  await expect(invoices.getByText(invoice.invoiceNumber, { exact: true })).toBeVisible();
});

test("Billing shows a previous paid subscription's expiry without treating it as the active plan", async ({ page, baseURL }) => {
  await mockPlans(page, baseURL!, {
    currentSubscription: null,
    previousSubscription: {
      ...freeSubscription, id: "expired-subscription", status: "EXPIRED", plan: growth,
      currentPeriodStart: "2024-01-01T12:00:00Z", currentPeriodEnd: "2025-01-01T12:00:00Z",
    },
  });
  await page.goto("/dashboard/billing");
  await expect(page.getByText("Previous subscription", { exact: true })).toBeVisible();
  await expect(page.getByText("Expired", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Period ended/).locator("time")).toHaveAttribute("datetime", "2025-01-01T12:00:00.000Z");
  await expect(page.getByRole("link", { name: "Ask about renewal" })).toHaveAttribute("href", "/dashboard/support");
  await expect(page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) })
    .getByRole("button", { name: "Review plan", exact: true })).toBeVisible();
});


test("Managed customer Billing shows only the partner catalog and one partner payment link", async ({ page, baseURL }) => {
  const retailGrowth = { ...growth, priceInPaisa: 123_400 };
  const { downgradeRequests } = await mockPlans(page, baseURL!, { catalogSource: "PARTNER", billingPlans: [retailGrowth] });
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("link", { name: "Partner payment options", exact: true })).toHaveAttribute("href", "/billing/partner-payments");
  await expect(page.getByRole("link", { name: "Partner payment options", exact: true })).toHaveCount(1);
  await expect(page.locator("main a[href='/pricing']")).toHaveCount(0);
  const available = page.getByRole("region", { name: "Available plans" });
  await expect(available.getByRole("heading", { name: "Growth", exact: true })).toBeVisible();
  await expect(available).toContainText("₹1,234");
  await expect(available).not.toContainText("₹5,999");
  await expect(page.getByRole("button", { name: "Buy Now", exact: true })).toHaveCount(0);
  expect(downgradeRequests).toEqual([]);
});

test("Reseller customers can review platform plans and send a plan request through their reseller's support inbox", async ({ page, baseURL }) => {
  const { requests, checkoutRequests, directCheckoutStatusChecks, supportRequests, downgradeRequests } = await mockPlans(page, baseURL!, {
    catalogSource: "PARTNER", partnerCatalogMode: "RESELLER", billingPlans: [free, solo, growth], checkoutEnabled: true,
  });
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto(`/dashboard/billing?checkout=${checkoutId}`);
  await expect(page.getByRole("heading", { name: "Nexadly reseller plans", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Partner payment options", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Buy Now", exact: true })).toHaveCount(0);
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Growth", exact: true }) });
  await expect(card.getByText("₹5,999 / year", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Review plan", exact: true }).click();
  await page.getByRole("link", { name: "Contact reseller about this plan", exact: true }).click();
  await expect(page).toHaveURL(`/dashboard/support?resellerPlan=${growth.id}`);
  await expect(page.getByRole("textbox", { name: "Subject" })).toHaveValue("Plan request: Growth");
  expect(supportRequests).toEqual([]);
  await page.getByRole("button", { name: "Submit ticket", exact: true }).click();
  await expect.poll(() => supportRequests).toEqual([expect.objectContaining({ subject: "Plan request: Growth" })]);
  expect([requests, checkoutRequests, directCheckoutStatusChecks, downgradeRequests]).toEqual([[], [], [], []]);
});

test("A reseller plan support draft only opens for a plan in the signed-in customer's catalog", async ({ page, baseURL }) => {
  await mockPlans(page, baseURL!, { catalogSource: "PARTNER", partnerCatalogMode: "RESELLER", billingPlans: [solo] });
  await page.goto(`/dashboard/support?resellerPlan=${growth.id}`);
  await expect(page.getByText("This plan is unavailable for a reseller request. Review the catalog in Billing.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Subject" })).toHaveCount(0);
});

test("A branded Starter subscription retains its name and expiry after its offer is unpublished", async ({ page, baseURL }) => {
  await mockPlans(page, baseURL!, {
    catalogSource: "PARTNER",
    billingPlans: [],
    currentSubscription: {
      ...freeSubscription,
      currentPeriodEnd: "2000-01-01T00:00:00.000Z",
      plan: { ...free, displayName: "Bloom Inbox membership" },
    },
  });
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("heading", { name: "Bloom Inbox membership" })).toBeVisible();
  await expect(page.getByText("Period ended", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ask about renewal" })).toBeVisible();
  await expect(page.getByText("Free plan", { exact: true })).toHaveCount(0);
});

test("Managed customer checks SwiftUPI status only after returning to their own payment", async ({ page, baseURL }) => {
  let confirmPayment!: () => void;
  const confirmation = new Promise<void>((resolve) => { confirmPayment = resolve; });
  const { checkoutRequests, partnerCheckoutRequests, partnerStatusChecks } = await mockPlans(page, baseURL!, {
    catalogSource: "PARTNER", billingPlans: [partnerPlan], partnerCheckout: { confirmation },
  });
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/dashboard/billing");
  await page.getByRole("link", { name: "Partner payment options", exact: true }).click();
  await expect(page).toHaveURL(/\/billing\/partner-payments$/);
  await page.getByLabel("Payment gateway", { exact: true }).selectOption({ label: "SwiftUPI" });
  const planCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: partnerPlan.displayName, exact: true }) });
  await expect(planCard).toContainText("₹1,456.12");
  await planCard.getByRole("button", { name: "Buy now", exact: true }).click();
  await expect(page).toHaveURL(partnerSwiftUrl);
  await expect(page.getByRole("heading", { name: "SwiftUPI hosted payment test" })).toBeVisible();
  expect(partnerCheckoutRequests).toEqual([{ planId: partnerPlan.id, credentialId: partnerSwiftCredential,
    expectedAmountInPaisa: 145_612, idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/) }]);
  expect(checkoutRequests).toEqual([]);

  // A return flag for a foreign ID cannot cause a check or mark our checkout paid.
  await page.goto(`/billing/partner-payments?checkout=${checkoutId}&status=paid`);
  const continuePayment = page.getByRole("link", { name: "Continue payment", exact: true });
  await expect(continuePayment).toHaveAttribute("href", partnerSwiftUrl);
  await expect(planCard.getByRole("button", { name: "Buy now", exact: true })).toBeDisabled();
  const success = page.getByText("Payment confirmed and plan activated.", { exact: true });
  await expect(success).toHaveCount(0);
  expect(partnerStatusChecks).toEqual([]);

  await continuePayment.click();
  await page.getByRole("link", { name: "Return to provider payments", exact: true }).click();
  try {
    await expect.poll(() => partnerStatusChecks).toEqual([partnerCheckoutId]);
    await expect(success).toHaveCount(0);
  } finally {
    confirmPayment();
  }
  await expect(success).toBeVisible();
  await expect(page.getByText("₹1,456.12 · SwiftUPI", { exact: true })).toBeVisible();
  await expect(continuePayment).toHaveCount(0);
  expect(partnerCheckoutRequests).toHaveLength(1);
});
