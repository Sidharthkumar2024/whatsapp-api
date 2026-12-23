import { expect, test } from "@playwright/test";

test("sales pipeline views use saved stage settings and report values", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const stage = { id: "new", name: "New enquiry", color: "#0ea5e9", winPercent: 25, kind: "OPEN", sortOrder: 0 };
  const pipeline = { id: "sales", name: "Sales", isDefault: true, stages: [stage] };
  const deal = {
    id: "demo-deal", title: "Annual renewal", value: 1000, stageId: stage.id, status: "NEW", assigneeId: null,
    expectedCloseAt: null, dealTags: ["Renewal"], lostReason: null, createdAt: "2026-11-13T00:00:00Z", stageEnteredAt: null,
    contact: { id: "contact-1", name: "Asha", phoneNumber: "+12025550101" }, assignee: null,
  };
  let savedStage: unknown;
  let reportPeriod: string | null = null;
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "pipeline-operator");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return ok({ user: { id: "operator", tenantId: "tenant-a", name: "Operator", email: "operator@example.test", role: "BUSINESS_ADMIN" } });
      case "/api/v1/pipelines": return ok([pipeline]);
      case "/api/v1/pipelines/deal-fields": return ok([]);
      case "/api/v1/teams/members": return ok({ members: [] });
      case "/api/v1/pipelines/sales/board": return ok({ pipeline, stages: [{ ...stage, count: 1, totalValue: 1000, deals: [deal] }], truncated: false });
      case "/api/v1/pipelines/sales/stages": {
        const { stages } = request.postDataJSON();
        savedStage = stages[0];
        Object.assign(stage, savedStage);
        return ok(pipeline);
      }
      case "/api/v1/pipelines/sales/reports": {
        reportPeriod = url.searchParams.get("days");
        return ok({
          days: Number(reportPeriod), openValue: 1000, weightedValue: 1000 * stage.winPercent / 100,
          wonValue: 0, wonCount: 0, lostCount: 0, winRate: null, avgDaysToWin: null,
          byStage: [{ stageId: stage.id, name: stage.name, kind: stage.kind, count: 1, value: 1000, avgDaysInStage: null }],
          perAgent: [], lostReasons: [], agents: [],
        });
      }
      default: return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
    }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pipelines");
  await expect(page.getByRole("tabpanel", { name: "Board" })).toContainText("25% win probability");
  const tabs = page.getByRole("tablist", { name: "Pipeline view" });
  await tabs.getByRole("tab", { name: "Board" }).press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "List" })).toBeFocused();
  await expect(page.getByRole("table", { name: "Deal list" }).getByRole("button", { name: "Annual renewal" })).toBeVisible();
  await page.getByRole("button", { name: "New deal" }).click();
  await expect(page.getByRole("dialog", { name: "New deal" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "New deal" })).toHaveCount(0);
  await page.getByRole("table", { name: "Deal list" }).getByRole("button", { name: "Annual renewal" }).click();
  await expect(page.getByRole("dialog", { name: "Deal", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Deal", exact: true })).toHaveCount(0);
  await tabs.getByRole("tab", { name: "Reports" }).click();
  await expect(page.getByRole("tabpanel", { name: "Reports" })).toContainText("₹250");
  await page.getByRole("combobox", { name: "Period" }).selectOption("30");
  await expect.poll(() => reportPeriod).toBe("30");

  const settings = page.getByRole("button", { name: "Pipeline settings" });
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Pipeline settings" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await settings.click();
  await dialog.getByLabel("Stage 1 color").fill("#087456");
  await dialog.getByRole("spinbutton", { name: "Stage 1 win probability" }).fill("65");
  await dialog.getByRole("button", { name: "Save stages" }).click();
  await expect(dialog).toHaveCount(0);
  expect(savedStage).toEqual(expect.objectContaining({ id: stage.id, color: "#087456", winPercent: 65 }));
  await expect(page.getByRole("tabpanel", { name: "Reports" })).toContainText("₹650");
  await tabs.getByRole("tab", { name: "Board" }).click();
  await expect(page.getByRole("tabpanel", { name: "Board" })).toContainText("65% win probability");
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
});
