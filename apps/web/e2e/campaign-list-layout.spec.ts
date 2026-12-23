import { expect, test } from "@playwright/test";

test("All Campaigns keeps its toolbar aligned and scrolls the table inside a narrow dark viewport", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "campaign-list-layout-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route(/https?:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") throw new Error(`Unexpected write to ${request.url()}`);
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/auth/me") return route.fulfill({ headers, json: { success: true, data: { user: {
      id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN",
    } } } });
    if (path === "/api/v1/campaigns") return route.fulfill({ headers, json: { success: true, data: [{
      id: "campaign-a", name: "Follow-up campaign", status: "SCHEDULED", type: "BROADCAST",
      sentCount: 0, deliveredCount: 0, readCount: 0, failedCount: 0, totalContacts: 12,
      createdAt: "2026-11-13T00:00:00Z", scheduledFor: "2099-11-13T00:00:00Z",
      template: { id: "template-a", name: "appointment_confirmation" },
    }] } });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "No fixture for this endpoint." } } });
  });

  await page.goto("/campaigns");
  const list = page.getByRole("region", { name: "Campaign list" });
  const results = page.getByRole("region", { name: "Campaign results" });
  const campaign = results.getByRole("row", { name: /Follow-up campaign/ });
  const search = list.getByRole("searchbox", { name: "Search campaigns" });
  const campaignType = list.getByRole("combobox", { name: "Campaign type" });
  const moreStatuses = list.getByRole("combobox", { name: "More campaign statuses" });
  await expect(campaign).toBeVisible();
  await expect(list.getByRole("button", { name: "Refresh" })).toHaveCSS("height", "44px");
  await expect(campaignType).toHaveCSS("height", "44px");
  expect((await campaignType.boundingBox())?.y).toBe((await moreStatuses.boundingBox())?.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await results.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);

  const statuses = list.getByRole("group", { name: "Campaign status" });
  const all = statuses.getByRole("button", { name: "All", exact: true });
  const scheduled = statuses.getByRole("button", { name: "Scheduled", exact: true });
  await expect(all).toHaveCSS("background-color", "rgb(22, 48, 31)");
  await scheduled.hover();
  await expect(scheduled).toHaveCSS("background-color", "rgb(20, 20, 22)");
  await scheduled.click();
  await expect(scheduled).toHaveAttribute("aria-pressed", "true");
  await expect(campaign).toBeVisible();

  await search.fill("missing");
  await expect(list.getByText("No campaigns match these filters.")).toBeVisible();
  await list.getByRole("button", { name: "Clear campaign search" }).click();
  await expect(search).toBeFocused();
  await expect(campaign).toBeVisible();
  await campaign.getByRole("link", { name: "Follow-up campaign" }).hover();
  await expect(campaign).toHaveCSS("background-color", "rgb(27, 27, 31)");

  await results.focus();
  await results.press("ArrowRight");
  await expect.poll(() => results.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const report = campaign.getByRole("link", { name: "View report" });
  await report.hover();
  await expect(report).toHaveCSS("background-color", "rgb(27, 27, 31)");
  await expect(report).toHaveAttribute("href", "/campaigns/campaign-a/report");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
