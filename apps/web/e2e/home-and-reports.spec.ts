import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expandSidebar } from "./helpers";

async function fixture(page: Page, baseURL: string, account: {
  role?: "BUSINESS_ADMIN" | "TEAM_LEAD" | "SUPER_ADMIN";
  platformRole?: "OPERATIONS" | "FINANCE";
  features?: Record<string, boolean>;
  products?: Record<string, boolean>;
  failSummary?: boolean;
  connected?: boolean;
  ownsNumberToken?: boolean;
  primaryConfigured?: boolean;
  localPreview?: boolean;
  metaBilling?: "action_required" | "available" | "unknown";
  numberStatus?: "ACTIVE" | "DISABLED";
  isPrimary?: boolean;
} = {}) {
  const origin = new URL(baseURL).origin;
  const reportRequests: string[] = [];
  const homeRequests: string[] = [];
  let homeGate: Promise<void> | null = null;
  let finishHome: (() => void) | undefined;
  let failHome = false;
  let billingGate: Promise<void> | null = null;
  let finishBilling: (() => void) | undefined;
  const billingRequests: string[] = [];
  const healthRequests: string[] = [];
  const campaignRequests: string[] = [];
  const exports: string[] = [];
  let failSetup = true;
  let failOverview = true;
  let failSummary = account.failSummary ?? false;
  let finishPendingReport: (() => void) | undefined;

  const support = { wabaNumberId: "support", inboxName: "Support number", conversations: 7, avgFirstResponseSeconds: 75, resolutionCount: 4 };
  const primary = { wabaNumberId: "primary", inboxName: "Primary number", conversations: 16, avgFirstResponseSeconds: 43, resolutionCount: 9 };
  await page.addInitScript(() => localStorage.setItem("nx_access", "local-report-test"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const error = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { message } } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", tenantId: "fixture", role: account.role ?? "BUSINESS_ADMIN", platformRole: account.platformRole, name: "Test Owner", email: "owner@example.test" }, features: account.features, products: account.products });
      case "/api/v1/onboarding/status":
        if (failSetup) return error("Setup temporarily unavailable.");
        return success({
          completed: false, completedSteps: Number(account.primaryConfigured ?? !!account.connected), totalSteps: 2,
          steps: [
            { key: "connect_whatsapp", title: "Connect WhatsApp Business", done: account.primaryConfigured ?? !!account.connected, ctaHref: "/whatsapp-settings", ctaLabel: "Connect now" },
            { key: "complete_profile", title: "Complete business profile", done: false, ctaHref: "/onboarding", ctaLabel: "Complete profile" },
          ],
        });
      case "/api/v1/analytics/summary":
        if (failSummary) return error("Activity temporarily unavailable.");
        return success({ scope: account.role === "SUPER_ADMIN" ? "platform" : "tenant", totals: { activeConversations: 23, messagesToday: 82, messagesMonth: 227, contacts: 40 } });
      case "/api/v1/whatsapp/numbers":
        return success(account.connected || account.localPreview ? [{ id: "support", label: "Support number", displayPhoneNumber: "+12025550101", status: account.numberStatus ?? "ACTIVE", qualityRating: "YELLOW", hasOwnToken: account.ownsNumberToken ?? !!account.connected, isPrimary: account.isPrimary ?? false }] : []);
      case "/api/v1/whatsapp/config":
        return success({ metaBillingDirect: !!account.metaBilling });
      case "/api/v1/whatsapp/config/meta-billing/recheck":
        billingRequests.push(url.pathname);
        if (billingGate) await billingGate;
        return success({ status: account.metaBilling ?? "unknown" });
      case "/api/v1/whatsapp/numbers/support/health":
        healthRequests.push("support");
        return success({ status: "available", checkedAt: "2026-12-10T12:00:00Z", qualityRating: "GREEN", messagingLimit: "1000", phoneStatus: "CONNECTED", nameStatus: "APPROVED", verificationStatus: "VERIFIED", messagingStatus: "AVAILABLE", reason: null });
      case "/api/v1/whatsapp/numbers/capacity":
        return success({ used: account.connected && account.numberStatus !== "DISABLED" ? 1 : 0, limit: 3 });
      case "/api/v1/analytics/home": {
        const number = url.searchParams.get("wabaNumberId");
        homeRequests.push(number ?? "");
        if (homeGate) await homeGate;
        if (failHome) return error("WhatsApp activity temporarily unavailable.");
        const totals = number === "support" ? { sent: 10, delivered: 8, read: 6, received: 9 }
          : { sent: 0, delivered: 0, read: 0, received: 0 };
        return success({
          ...(account.localPreview && { localPreview: true }),
          scope: number ? { numberId: number, label: "Support number", phone: "+12025550101" } : null,
          period: { from: "2026-11-01T00:00:00.000Z", through: "2026-11-14T08:00:00.000Z", timeZone: "UTC" },
          days: Array.from({ length: 14 }, (_, index) => ({
            day: `2026-11-${String(index + 1).padStart(2, "0")}`,
            ...(index === 13 ? totals : { sent: 0, delivered: 0, read: 0, received: 0 }),
          })),
          totals,
          conversations: { open: 6, unassigned: 2, started: 7, closed: 3, medianFirstResponseSeconds: 12, firstResponseSamples: 6, medianFirstHumanReplySeconds: 64, firstHumanReplySamples: 4 },
          recentCampaigns: [{ id: "campaign-1", name: "Welcome campaign", status: "COMPLETED", createdAt: "2026-11-14T00:00:00.000Z", totalContacts: 5, sentCount: 4, deliveredCount: 3, readCount: 2 }],
        });
      }
      case "/api/v1/reports/overview":
        if (failOverview) return error("Snapshot temporarily unavailable.");
        return success({ open: 23, unattended: 8, unassigned: 5, pending: 2 });
      case "/api/v1/reports/inbox":
        reportRequests.push(url.search);
        if (url.searchParams.get("wabaNumberId") === "support") {
          await new Promise<void>((resolve) => { finishPendingReport = resolve; });
          return success({ days: Number(url.searchParams.get("days")), rows: [support], hourlyActivity: { timeZone: "UTC", counts: [{ weekday: 1, hour: 9, received: 3 }] } });
        }
        return success({ days: Number(url.searchParams.get("days")), rows: [primary, support], hourlyActivity: { timeZone: "UTC", counts: [{ weekday: 1, hour: 9, received: 12 }] } });
      case "/api/v1/reports/inbox/export.csv":
        exports.push(url.search);
        return route.fulfill({ headers, contentType: "text/csv", body: "Inbox,Conversations\nSupport number,7\n" });
      case "/api/v1/campaigns/delivery-summary": {
        const cursor = url.searchParams.get("after");
        campaignRequests.push(cursor ?? "");
        return success({
          totals: { sent: 23, delivered: 20, read: 12, failed: 1 },
          period: { from: "2026-10-16T00:00:00.000Z", through: "2026-11-14T08:30:00.000Z", timeZone: "UTC" },
          days: Array.from({ length: 30 }, (_, index) => ({
            day: new Date(Date.UTC(2026, 9, 16 + index)).toISOString().slice(0, 10),
            sent: index === 29 ? 3 : index === 1 ? 8 : 0,
            delivered: index === 29 ? 2 : index === 1 ? 5 : 0,
            read: index === 29 ? 1 : index === 1 ? 4 : 0,
          })),
          campaigns: cursor
            ? [{ id: "second", name: "Older draft", status: "DRAFT", totalContacts: 0, sentCount: 0, deliveredCount: 0, readCount: 0, failedCount: 0, createdAt: "2026-10-08T08:30:00.000Z" }]
            : [{ id: "first", name: "November offer", status: "COMPLETED", totalContacts: 24, sentCount: 23, deliveredCount: 20, readCount: 12, failedCount: 1, createdAt: "2026-11-14T08:30:00.000Z" }],
          next: cursor ? null : "first",
        });
      }
      default:
        return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside local fixture." } } });
    }
  });
  return {
    reportRequests,
    homeRequests,
    billingRequests,
    healthRequests,
    holdBilling: () => { billingGate = new Promise<void>(resolve => { finishBilling = resolve; }); },
    finishBilling: () => { finishBilling?.(); billingGate = null; },
    holdHome: () => { homeGate = new Promise<void>(resolve => { finishHome = resolve; }); },
    finishHome: () => { finishHome?.(); homeGate = null; },
    failHome: () => { failHome = true; },
    restoreHome: () => { failHome = false; },
    campaignRequests,
    exports,
    restoreSetup: () => { failSetup = false; },
    restoreOverview: () => { failOverview = false; },
    restoreSummary: () => { failSummary = false; },
    finishReport: () => finishPendingReport?.(),
  };
}

test("Home preserves Inbox access while retrying and minimizing setup", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!);
  await page.goto("/dashboard");
  const home = page.getByRole("main");
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox");
  const connection = home.getByRole("region", { name: "Connect WhatsApp Business" });
  const connect = connection.getByRole("link", { name: "Connect now" });
  await expect(connect).toHaveAttribute("href", "/whatsapp-settings#number-setup-options");
  await expect(connection.getByRole("link", { name: "Other setup options" })).toHaveAttribute("href", "/whatsapp-settings#advanced-whatsapp-heading");
  await expect(home.getByRole("region", { name: "WhatsApp Business connected" })).toHaveCount(0);
  await expect(home.getByText("Setup progress could not be loaded.")).toBeVisible();
  data.restoreSetup();
  await home.getByRole("button", { name: "Retry setup status" }).click();
  const setup = home.getByRole("region", { name: "Getting started" });
  await expect(setup.getByRole("listitem").first()).toContainText("Connect WhatsApp Business");
  const action = setup.getByRole("link", { name: "View checklist" });
  await expect(action).toHaveAttribute("href", "/onboarding");
  const toggle = setup.locator("summary");
  await expect(toggle).toHaveCSS("min-height", "44px");
  await toggle.focus();
  await toggle.press("Enter");
  await expect(action).toBeHidden();
  await toggle.press("Space");
  await expect(action).toBeVisible();
  await expect(connect).toBeVisible();

  const activity = home.getByRole("region", { name: "Business activity" });
  await expect(activity.getByText("Messages today")).toBeVisible();
  await expect(activity.getByText("82", { exact: true })).toBeVisible();
  await expect(activity.getByRole("link", { name: "Open reports" })).toHaveAttribute("href", "/reports/overview");
});

for (const width of [1440, 390]) {
  test(`Home refreshes the selected number activity and recovers a failed refresh at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = await fixture(page, baseURL!, { connected: true });
    await page.goto("/dashboard?number=support", { waitUntil: "domcontentloaded" });
    const activity = page.getByRole("region", { name: "WhatsApp activity", exact: true });
    const refresh = activity.getByRole("button", { name: "Refresh WhatsApp activity", exact: true });
    await expect(activity.getByText("80.0%", { exact: true })).toBeVisible();
    const initial = data.homeRequests.length;
    data.holdHome();
    await refresh.click();
    await expect(refresh).toBeDisabled();
    await expect(activity).toHaveAttribute("aria-busy", "true");
    await expect.poll(() => data.homeRequests.length).toBe(initial + 1);
    expect(data.homeRequests.at(-1)).toBe("support");
    data.finishHome();
    await expect(refresh).toBeEnabled();
    await expect(activity.getByText("80.0%", { exact: true })).toBeVisible();
    data.failHome();
    await refresh.click();
    await expect(activity.getByRole("alert")).toContainText("WhatsApp activity temporarily unavailable.");
    data.restoreHome();
    await activity.getByRole("button", { name: "Retry WhatsApp activity", exact: true }).click();
    await expect(activity.getByText("80.0%", { exact: true })).toBeVisible();
    expect(data.homeRequests.every(numberId => numberId === "support")).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Home links to Meta payment when Meta confirms a billing issue", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { connected: true, metaBilling: "action_required" });
  await page.goto("/dashboard");
  const warning = page.getByRole("region", { name: "Meta payment needs attention" });
  await expect(warning.getByRole("link", { name: "Review Meta payment" })).toHaveAttribute("href", "/whatsapp-settings#meta-payment");
});

for (const width of [1440, 390]) {
  test(`Home keeps one primary health card through all-number navigation and delayed billing at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const duplicateKeys: string[] = [];
    page.on("console", message => { if (/same key|unique ["']key["']|Encountered two children/i.test(message.text())) duplicateKeys.push(message.text()); });
    const data = await fixture(page, baseURL!, { connected: true, primaryConfigured: true, isPrimary: true, metaBilling: "action_required" });
    data.holdBilling();
    await page.goto("/dashboard");
    const health = page.getByRole("region", { name: "Selected number health", exact: true });
    const warning = page.getByRole("region", { name: "Meta payment needs attention", exact: true });
    const assertSingleHealth = async () => {
      await expect(health).toHaveCount(1);
      await expect(health.getByRole("link", { name: "Number details", exact: true })).toHaveAttribute("href", "/whatsapp-numbers/support");
    };
    await expect.poll(() => data.billingRequests.length).toBeGreaterThan(0);
    await assertSingleHealth();
    await expect(warning).toHaveCount(0);
    data.finishBilling();
    await expect(warning).toHaveCount(1);
    await assertSingleHealth();
    for (let pass = 0; pass < 3; pass++) {
      // Real Next links preserve the client tree while conditional siblings change.
      await page.getByRole("link", { name: "Review number", exact: true }).click();
      await expect(page).toHaveURL(/\/dashboard\?number=support$/);
      await assertSingleHealth();
      const activity = page.getByRole("region", { name: "WhatsApp activity", exact: true });
      const before = data.homeRequests.length;
      await activity.getByRole("button", { name: "Refresh WhatsApp activity", exact: true }).click();
      await expect.poll(() => data.homeRequests.length).toBeGreaterThan(before);
      await expect(activity).toHaveAttribute("aria-busy", "false");
      await assertSingleHealth();
      await page.getByRole("banner").getByRole("button", { name: "WhatsApp numbers", exact: true }).click();
      await page.getByRole("dialog", { name: "WhatsApp numbers", exact: true }).getByRole("link", { name: "All numbers", exact: true }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(warning).toHaveCount(1);
      await assertSingleHealth();
    }
    await health.getByRole("button", { name: "Check Meta health", exact: true }).click();
    await expect.poll(() => data.healthRequests.length).toBe(1);
    await expect(health.getByRole("button", { name: "Recheck now", exact: true })).toBeEnabled();
    await assertSingleHealth();
    expect(duplicateKeys).toEqual([]);
  });
}

test("Home prioritizes WhatsApp activity when only a secondary number is configured", async ({ page, baseURL }) => {
  const fixtureData = await fixture(page, baseURL!, { connected: true, primaryConfigured: false });
  fixtureData.restoreSetup();
  await page.goto("/dashboard");
  const main = page.getByRole("main");
  const activity = main.getByRole("region", { name: "WhatsApp activity" });
  await expect(main.getByRole("region", { name: "WhatsApp Business connected" })).toContainText("Support number");
  await expect(activity.getByText("Sent", { exact: true }).first()).toBeVisible();
  await expect(main.getByRole("link", { name: /^Connect (now|a number)$/ })).toHaveCount(0);
  const activityBox = await activity.boundingBox();
  const setupBox = await main.getByRole("region", { name: "Getting started" }).boundingBox();
  expect(setupBox?.y).toBeGreaterThan(activityBox?.y ?? Infinity);
});

test("Home offers verification when an active number has no credentials", async ({ page, baseURL }) => {
  const fixtureData = await fixture(page, baseURL!, { connected: true, primaryConfigured: false, ownsNumberToken: false });
  fixtureData.restoreSetup();
  await page.goto("/dashboard");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "WhatsApp number saved" })).toBeVisible();
  await expect(main.getByRole("link", { name: /^Connect (now|a number)$/ })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "WhatsApp Business connected" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Local preview" })).toHaveCount(0);
});

test("Home labels a local fixture and omits Meta setup and health for its sample number", async ({ page, baseURL }) => {
  const fixtureData = await fixture(page, baseURL!, { localPreview: true, metaBilling: "action_required" });
  fixtureData.restoreSetup();
  await page.goto("/dashboard?number=support");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Local preview" })).toContainText("Demo data");
  await expect(main.getByRole("region", { name: "WhatsApp activity" })).toContainText("Support number");
  await expect(main.getByRole("link", { name: /^Connect (now|a number)$/ })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "WhatsApp Business connected" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Selected number health" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Meta payment needs attention" })).toHaveCount(0);
});

test("Home renders selected-number rates, accessible 14-day values and workspace campaigns", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!, { connected: true });
  await page.goto("/dashboard?number=support");
  const home = page.getByRole("main");
  const activity = home.getByRole("region", { name: "WhatsApp activity" });
  await expect(activity.getByText(/Support number · \+12025550101 · Last 14 calendar days/)).toBeVisible();
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox?number=support");
  await expect(activity.getByText("80.0%", { exact: true })).toBeVisible();
  await expect(activity.getByText("60.0%", { exact: true })).toBeVisible();
  await expect(activity.getByText("Median first human reply")).toBeVisible();
  await expect(activity.getByText("1m 4s", { exact: true })).toBeVisible();
  await expect(activity.getByText("4 conversations measured")).toBeVisible();
  await expect(home.getByRole("region", { name: "Selected number health" }).getByText("Needs attention")).toBeVisible();
  await expect(home.getByRole("region", { name: "WhatsApp Business connected" })).toContainText("Support number");
  await expect(home.getByRole("link", { name: "Connect now" })).toHaveCount(0);
  await expect(activity.getByText(/Campaign sends count under All WhatsApp numbers/)).toBeVisible();
  const dailyValues = activity.locator("summary").filter({ hasText: "View daily values" });
  const dailyTable = activity.getByRole("table", { name: "Daily WhatsApp activity" });
  await expect(dailyValues).toHaveCSS("min-height", "44px");
  await dailyValues.click();
  await expect(dailyTable.getByRole("row")).toHaveCount(15);
  await dailyValues.press("Enter");
  await expect(dailyTable).toBeHidden();
  const campaigns = activity.getByRole("region", { name: "Recent campaigns" });
  await expect(campaigns.getByRole("link", { name: "Welcome campaign" })).toHaveAttribute("href", "/campaigns/campaign-1/report");
  await expect(home.getByRole("link", { name: "New campaign" })).toHaveAttribute("href", "/broadcast/create");
  await expect(campaigns.getByRole("table", { name: "Recent campaign progress" }).getByText("4 / 5 sent")).toBeVisible();
  expect(data.homeRequests).toContain("support");

  await page.goto("/dashboard");
  const warning = home.getByRole("region", { name: "Number needs attention" });
  await expect(warning.getByRole("link", { name: "Review number" })).toHaveAttribute("href", "/dashboard?number=support");
  const plan = home.getByRole("region", { name: "Plan usage and sending limits" });
  await expect(plan.getByText("WhatsApp numbers in use")).toBeVisible();
  await expect(plan.getByRole("link", { name: "Manage plan" })).toHaveAttribute("href", "/dashboard/billing");
  await expect(activity.getByText("No sending activity in this period.")).toBeVisible();
  await expect(activity.getByText("—", { exact: true })).toHaveCount(2);
  expect(data.homeRequests).toContain("");
});

test("Home opens Analytics with its selected number and matches its dark palette", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { products: { contacts: false }, features: { campaigns: false } });
  await page.goto("/dashboard?number=support");
  const home = page.getByRole("main");
  const tools = home.getByRole("region", { name: "Daily tools" });
  await expect(tools.getByRole("link", { name: /Contacts|Campaigns/ })).toHaveCount(0);
  await expect(tools.getByRole("link", { name: /Chatbots/ })).toHaveAttribute("href", "/chatbot");
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(tools.getByRole("link", { name: /Templates/ })).toHaveCSS("background-color", "rgb(20, 20, 22)");
  await expect(home.getByRole("link", { name: "New campaign" })).toHaveCount(0);
  const analytics = home.getByRole("link", { name: "Open analytics" });
  await expect(analytics).toHaveAttribute("href", "/dashboard/analytics?number=support");
  await analytics.hover();
  await page.mouse.down();
  try {
    await expect(analytics).toHaveCSS("background-color", "rgb(22, 48, 31)");
  } finally {
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
  await home.getByRole("link", { name: "Open analytics" }).click();
  await expect(page).toHaveURL(/\/dashboard\/analytics\?number=support$/);
});

test.describe("Home in a local time zone", () => {
  test.use({ timezoneId: "Asia/Kolkata" });

  test("greets using browser time and offers setup when the only number is disabled", async ({ page, baseURL }) => {
    await page.clock.setFixedTime(new Date("2026-11-14T13:00:00Z"));
    await fixture(page, baseURL!, { connected: true, numberStatus: "DISABLED" });
    await page.goto("/dashboard");
    const home = page.getByRole("main");
    await expect(home.getByRole("heading", { name: "Good evening, Test" })).toBeVisible();
    await expect(home.getByRole("region", { name: "Connect WhatsApp Business" }).getByRole("link", { name: "Connect now" })).toBeVisible();
    await expect(home.getByRole("region", { name: "WhatsApp Business connected" })).toHaveCount(0);
    await expect(home.getByRole("region", { name: "Number needs attention" })).toHaveCount(0);
  });
});

test("Super Admin Home can retry its summary and links to the operations and partner screens", async ({ page, baseURL }) => {
  const data = await fixture(page, baseURL!, { role: "SUPER_ADMIN", platformRole: "OPERATIONS", failSummary: true });
  await page.goto("/dashboard");
  const home = page.getByRole("main");
  await expect(home.getByText("Platform activity could not be loaded.")).toBeVisible();
  data.restoreSummary();
  await home.getByRole("button", { name: "Retry platform activity" }).click();
  await expect(home.getByText("82", { exact: true })).toBeVisible();
  await expect(home.getByRole("link", { name: /Partner health/ })).toHaveAttribute("href", "/partner-health");
  const navigation = page.getByRole("navigation", { name: "Super Admin navigation", exact: true });
  await navigation.getByRole("button", { name: /AI & Content/ }).click();
  await expect(navigation.getByRole("link", { name: "AI routing & defaults", exact: true })).toHaveAttribute("href", "/ai-routing");
  await expect(navigation.getByRole("link", { name: "AI providers", exact: true })).toHaveAttribute("href", "/ai-providers");
  await expect(navigation.getByRole("link", { name: "Payment gateways", exact: true })).toHaveCount(0);
  await home.getByRole("link", { name: /Backup & releases/ }).click();
  await expect(page).toHaveURL(/\/platform-operations$/);
});

test("Dark header popups keep green open and selected states with visible icons", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.goto("/dashboard");
  const appearance = page.getByRole("button", { name: "Appearance", exact: true });
  await appearance.click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();

  for (const control of [
    page.getByRole("button", { name: "Help for this page", exact: true }),
    page.getByRole("button", { name: "WhatsApp numbers", exact: true }),
    appearance,
    page.getByRole("link", { name: "Ask Nexadly", exact: true }),
  ]) {
    await control.hover();
    await expect(control).toHaveCSS("background-color", "rgb(27, 27, 31)");
    await expect(control.locator("svg").first()).toHaveCSS("color", "rgb(244, 244, 245)");
  }

  const numbers = page.getByRole("banner").getByRole("button", { name: "WhatsApp numbers", exact: true });
  await numbers.click();
  const popup = page.getByRole("dialog", { name: "WhatsApp numbers" });
  await expect(numbers).toHaveAttribute("aria-expanded", "true");
  await expect(numbers).toHaveCSS("background-color", "rgb(22, 48, 31)");
  await expect(numbers.locator("svg").first()).toHaveCSS("color", "rgb(134, 239, 172)");
  await expect(popup).toHaveCSS("background-color", "rgb(20, 20, 22)");
  await expect(popup.getByRole("link", { name: "All numbers" })).toHaveCSS("background-color", "rgb(22, 48, 31)");
  await page.keyboard.press("Escape");
  await expect(numbers).toBeFocused();
  await expect(popup).toBeHidden();

  await appearance.click();
  await expect(appearance).toHaveCSS("background-color", "rgb(22, 48, 31)");
  await expect(page.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("Reports Overview recovers its snapshot and identifies campaign and inbox destinations", async ({ page, baseURL }) => {
  const data = await fixture(page, baseURL!);
  await page.goto("/reports/overview");
  const main = page.getByRole("main");
  const snapshot = main.getByRole("region", { name: "Conversation snapshot" });
  await expect(snapshot.getByRole("alert")).toHaveText("Snapshot temporarily unavailable.");
  data.restoreOverview();
  await snapshot.getByRole("button", { name: "Retry snapshot" }).click();
  await expect(snapshot.getByText("Needs first reply")).toBeVisible();
  await expect(snapshot.getByText("8", { exact: true })).toBeVisible();
  await expect(snapshot.getByRole("status")).toContainText("Updated");
  await expect(main.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  const destinations = main.getByRole("region", { name: "Explore reports" });
  await expect(destinations.getByRole("link", { name: /Inbox activity/ })).toHaveAttribute("href", "/reports/inbox");
  await expect(destinations.getByRole("link", { name: /Campaign results/ })).toHaveAttribute("href", "/reports/campaigns");
});

test("Campaign Reports show an inspectable trend, 30 daily rows and a paginated funnel", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.goto("/reports/overview");
  await page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: "Campaigns", exact: true }).click();
  await expect(page).toHaveURL(/\/reports\/campaigns$/);
  const totals = page.getByRole("region", { name: "All-time campaign totals" });
  await expect(totals.getByText("23", { exact: true })).toBeVisible();
  await expect(totals.getByText("Failed", { exact: true })).toBeVisible();
  const trend = page.getByRole("region", { name: "Last 30 days" });
  const inspector = trend.getByRole("group", { name: "Inspect daily message counts" });
  const readings = trend.getByRole("status");
  await expect(inspector).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await inspector.focus();
  await inspector.press("Home");
  await expect(readings).toContainText(/Sent\s*0/i);
  await inspector.press("ArrowRight");
  await expect(readings).toContainText(/Sent\s*8/i);
  await expect(readings).toContainText(/Delivered\s*5/i);
  await expect(readings).toContainText(/Read\s*4/i);
  await expect(readings).not.toContainText("Failed");
  await inspector.press("End");
  await expect(readings).toContainText(/Read\s*1/i);
  await trend.locator('[data-chart-day="2026-10-17"]').hover();
  await expect(readings).toContainText(/Sent\s*8/i);
  await trend.getByText("View daily campaign counts").click();
  const daily = trend.getByRole("table", { name: "Daily campaign delivery" });
  await expect(daily.getByRole("row")).toHaveCount(31);
  await expect(daily.getByRole("row").filter({ hasText: "17 Oct" }).getByRole("cell").first()).toHaveText("8");
  const funnel = page.getByRole("table", { name: "Campaign delivery funnel" });
  await expect(funnel.getByRole("link", { name: "November offer" })).toHaveAttribute("href", "/campaigns/first/report");
  await expect(funnel.getByText("60.0%", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(funnel.getByRole("link", { name: "Older draft" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Per campaign" })).toBeFocused();
  await expect(funnel.getByText("—", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Previous page" }).click();
  await expect(funnel.getByRole("link", { name: "November offer" })).toBeVisible();
  expect(data.campaignRequests).toEqual(["", "first", ""]);
});

test("Inbox Report applies date and number to both table and actual CSV download", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!);
  await page.goto("/reports/inbox");
  const main = page.getByRole("main");
  const filters = main.getByRole("region", { name: "Inbox report filters" });
  const table = main.getByRole("table", { name: "Inbox activity by number and channel" });
  const hourly = main.getByRole("table", { name: "Incoming messages by weekday and hour (UTC)" });
  const exportButton = filters.getByRole("button", { name: "Export CSV" });
  await expect(table.getByText("Primary number")).toBeVisible();
  await expect(hourly.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Mon" }) }).getByRole("cell").nth(9)).toHaveText("12");
  await filters.getByRole("button", { name: "Last 30 days" }).click();
  await expect(filters.getByRole("button", { name: "Last 30 days" })).toHaveAttribute("aria-pressed", "true");
  await filters.getByRole("combobox", { name: "Report inbox" }).selectOption("support");
  await expect.poll(() => data.reportRequests.at(-1)).toBe("?days=30&wabaNumberId=support");
  await expect(exportButton).toBeDisabled();
  await expect(hourly).toHaveCount(0);
  data.finishReport();
  await expect(table.getByText("Support number")).toBeVisible();
  await expect(table.getByText("Primary number")).toHaveCount(0);
  await expect(hourly.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Mon" }) }).getByRole("cell").nth(9)).toHaveText("3");
  await expect(filters.getByRole("status")).toContainText("Support number · Last 30 days");
  const downloading = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("inbox-report-30-days.csv");
  expect(await readFile((await download.path())!, "utf8")).toContain("Support number,7");
  expect(data.exports).toEqual(["?days=30&wabaNumberId=support"]);
});

test("Customer navigation discovers existing modules and search respects disabled products", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { features: { aiAgents: false }, products: { social_scheduling: false } });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard");
  const navigation = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  await expect(navigation.getByRole("link", { name: "Connected channels", exact: true })).toHaveAttribute("href", "/channels");
  await expect(navigation.getByRole("link", { name: "Meta Ads", exact: true })).toHaveAttribute("href", "/meta-ads");
  await expect(navigation.getByRole("link", { name: "Knowledge bases", exact: true })).toHaveAttribute("href", "/knowledge-base");
  await expect(navigation.getByRole("link", { name: "Social publishing", exact: true })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "AI agents", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Search pages and tools", exact: true }).click();
  const search = page.getByRole("dialog", { name: "Search pages and tools", exact: true });
  await search.getByRole("searchbox").fill("Knowledge bases");
  await expect(search.getByRole("link", { name: /Knowledge bases/ })).toHaveAttribute("href", "/knowledge-base");
  await search.getByRole("searchbox").fill("Social publishing");
  // Only the information page may appear, never the disabled product itself.
  await expect(search.locator('a[href="/social"], a[href^="/social?"]')).toHaveCount(0);
});

test("Channels reads the connected Facebook page from the social accounts endpoint", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.route("**/api/v1/social/accounts", (route) => route.fulfill({
    headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" },
    json: { success: true, data: [{ platform: "FACEBOOK", handle: "Bloom Studio", status: "CONNECTED", externalId: "bloom-page", hasToken: true }] },
  }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/channels");
  const facebook = page.getByRole("region", { name: "Facebook Messenger", exact: true });
  await expect(facebook.getByText("Settings saved", { exact: true })).toBeVisible();
  await expect(facebook.getByText("Bloom Studio", { exact: true })).toBeVisible();
});
