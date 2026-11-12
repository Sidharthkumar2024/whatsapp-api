import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const reportRequests: string[] = [];
  const homeRequests: string[] = [];
  const campaignRequests: string[] = [];
  const exports: string[] = [];
  let failSetup = true;
  let failOverview = true;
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
        return success({ user: { id: "owner", tenantId: "fixture", role: "BUSINESS_ADMIN", name: "Test Owner", email: "owner@example.test" } });
      case "/api/v1/onboarding/status":
        if (failSetup) return error("Setup temporarily unavailable.");
        return success({
          completed: false, completedSteps: 1, totalSteps: 2,
          steps: [{ key: "connect_whatsapp", title: "Connect WhatsApp Business", done: false, ctaHref: "/whatsapp-settings", ctaLabel: "Connect now" }],
        });
      case "/api/v1/analytics/summary":
        return success({ scope: "tenant", totals: { activeConversations: 23, messagesToday: 82, messagesMonth: 227, contacts: 40 } });
      case "/api/v1/analytics/home": {
        const number = url.searchParams.get("wabaNumberId");
        homeRequests.push(number ?? "");
        const totals = number === "support" ? { sent: 10, delivered: 8, read: 6, received: 9 }
          : { sent: 0, delivered: 0, read: 0, received: 0 };
        return success({
          scope: number ? { numberId: number, label: "Support number", phone: "+12025550101" } : null,
          period: { from: "2026-11-01T00:00:00.000Z", through: "2026-11-14T08:00:00.000Z", timeZone: "UTC" },
          days: Array.from({ length: 14 }, (_, index) => ({
            day: `2026-11-${String(index + 1).padStart(2, "0")}`,
            ...(index === 13 ? totals : { sent: 0, delivered: 0, read: 0, received: 0 }),
          })),
          totals,
          conversations: { open: 6, unassigned: 2, started: 7, closed: 3, medianFirstResponseSeconds: 64 },
          recentCampaigns: [{ id: "campaign-1", name: "Welcome campaign", status: "COMPLETED", createdAt: "2026-11-14T00:00:00.000Z", sentCount: 4, deliveredCount: 3, readCount: 2 }],
        });
      }
      case "/api/v1/reports/overview":
        if (failOverview) return error("Snapshot temporarily unavailable.");
        return success({ open: 23, unattended: 8, unassigned: 5, pending: 2 });
      case "/api/v1/reports/inbox":
        reportRequests.push(url.search);
        if (url.searchParams.get("wabaNumberId") === "support") {
          await new Promise<void>((resolve) => { finishPendingReport = resolve; });
          return success({ days: Number(url.searchParams.get("days")), rows: [support] });
        }
        return success({ days: Number(url.searchParams.get("days")), rows: [primary, support] });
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
            sent: index === 29 ? 3 : 0, delivered: index === 29 ? 2 : 0, read: index === 29 ? 1 : 0,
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
    campaignRequests,
    exports,
    restoreSetup: () => { failSetup = false; },
    restoreOverview: () => { failOverview = false; },
    finishReport: () => finishPendingReport?.(),
  };
}

test("Home preserves Inbox access while retrying and minimizing setup", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!);
  await page.goto("/dashboard");
  const home = page.getByRole("main");
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox");
  await expect(home.getByText("Setup progress could not be loaded.")).toBeVisible();
  data.restoreSetup();
  await home.getByRole("button", { name: "Retry setup status" }).click();
  const setup = home.getByRole("region", { name: "Getting started" });
  const action = setup.getByRole("link", { name: "Connect now" });
  await expect(action).toHaveAttribute("href", "/whatsapp-settings");
  const toggle = setup.getByText("Getting started", { exact: false });
  await toggle.click();
  await expect(action).toBeHidden();
  await toggle.click();
  await expect(action).toBeVisible();

  const activity = home.getByRole("region", { name: "Workspace activity" });
  await expect(activity.getByText("Messages today")).toBeVisible();
  await expect(activity.getByText("82", { exact: true })).toBeVisible();
  await expect(activity.getByRole("link", { name: "Open reports" })).toHaveAttribute("href", "/reports/overview");
});

test("Home renders selected-number rates, accessible 14-day values and workspace campaigns", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!);
  await page.goto("/dashboard?number=support");
  const home = page.getByRole("main");
  const activity = home.getByRole("region", { name: "WhatsApp activity" });
  await expect(activity.getByText(/Support number · \+12025550101 · Last 14 calendar days/)).toBeVisible();
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox?number=support");
  await expect(activity.getByText("80.0%", { exact: true })).toBeVisible();
  await expect(activity.getByText("60.0%", { exact: true })).toBeVisible();
  await expect(activity.getByText("1m 4s", { exact: true })).toBeVisible();
  await expect(activity.getByText(/Campaign sends count under All WhatsApp numbers/)).toBeVisible();
  await activity.getByText("View daily values").click();
  await expect(activity.getByRole("table", { name: "Daily WhatsApp activity" }).getByRole("row")).toHaveCount(15);
  const campaigns = activity.getByRole("region", { name: "Recent campaigns" });
  await expect(campaigns.getByRole("link", { name: "Welcome campaign" })).toHaveAttribute("href", "/campaigns/campaign-1/report");
  await expect(campaigns.getByRole("link", { name: "New campaign" })).toHaveAttribute("href", "/broadcast/create");
  expect(data.homeRequests).toContain("support");

  await page.goto("/dashboard");
  await expect(activity.getByText("No sending activity in this period.")).toBeVisible();
  await expect(activity.getByText("—", { exact: true })).toHaveCount(2);
  expect(data.homeRequests).toContain("");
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

test("Campaign Reports show recorded totals, 30 daily rows and a paginated funnel", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await fixture(page, baseURL!);
  await page.goto("/reports/overview");
  await page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: "Campaigns", exact: true }).click();
  await expect(page).toHaveURL(/\/reports\/campaigns$/);
  const totals = page.getByRole("region", { name: "All-time campaign totals" });
  await expect(totals.getByText("23", { exact: true })).toBeVisible();
  await expect(totals.getByText("Failed", { exact: true })).toBeVisible();
  await page.getByText("View daily campaign counts").click();
  await expect(page.getByRole("table", { name: "Daily campaign delivery" }).getByRole("row")).toHaveCount(31);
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
  const exportButton = filters.getByRole("button", { name: "Export CSV" });
  await expect(table.getByText("Primary number")).toBeVisible();
  await filters.getByRole("button", { name: "Last 30 days" }).click();
  await expect(filters.getByRole("button", { name: "Last 30 days" })).toHaveAttribute("aria-pressed", "true");
  await filters.getByRole("combobox", { name: "Report inbox" }).selectOption("support");
  await expect.poll(() => data.reportRequests.at(-1)).toBe("?days=30&wabaNumberId=support");
  await expect(exportButton).toBeDisabled();
  data.finishReport();
  await expect(table.getByText("Support number")).toBeVisible();
  await expect(table.getByText("Primary number")).toHaveCount(0);
  await expect(filters.getByRole("status")).toContainText("Support number · Last 30 days");
  const downloading = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("inbox-report-30-days.csv");
  expect(await readFile((await download.path())!, "utf8")).toContain("Support number,7");
  expect(data.exports).toEqual(["?days=30&wabaNumberId=support"]);
});
