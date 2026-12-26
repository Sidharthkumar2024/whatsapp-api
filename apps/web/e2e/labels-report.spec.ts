import { expect, test } from "@playwright/test";

test("Labels report preserves configured colors, readable mobile chips and recoverable date ranges", async ({ page, baseURL }) => {
  test.setTimeout(70_000);
  const origin = new URL(baseURL!).origin;
  const requests: string[] = [];
  let fail = true;
  await page.setViewportSize({ width: 320, height: 780 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "labels-report-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (url.pathname === "/api/v1/labels") return ok([{ name: "High priority", color: "#fd0" }]);
    if (url.pathname === "/api/v1/reports/labels") {
      const days = url.searchParams.get("days")!;
      requests.push(days);
      if (days === "30" && fail) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Labels report unavailable." } } });
      return ok({ days: Number(days), labels: days === "7" ? [
        { label: "High priority", conversations: 12 },
        { label: "LongUnbrokenLegacyLabel1234567890WithNoConfiguredColor", conversations: 2 },
      ] : [] });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.goto("/reports/labels", { waitUntil: "domcontentloaded", timeout: 55_000 });
  const report = page.getByRole("region", { name: "Conversations by label" });
  await expect(report).toBeVisible({ timeout: 30_000 });
  const label = report.getByRole("rowheader", { name: "High priority" });
  const chip = label.locator("span").first();
  const swatch = chip.locator("span[aria-hidden='true']");
  await expect(swatch).toHaveCSS("background-color", "rgb(255, 221, 0)");
  await expect(chip).toHaveCSS("background-color", "rgb(27, 27, 31)");
  await expect(chip).toHaveCSS("color", "rgb(244, 244, 245)");
  await expect(report.getByRole("cell", { name: "12", exact: true })).toBeVisible();
  await expect(report.getByRole("rowheader", { name: /LongUnbrokenLegacyLabel/ })).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await page.getByRole("switch", { name: "Dark mode", exact: true }).filter({ visible: true }).last().setChecked(false);
  await page.getByRole("button", { name: "Close menu", exact: true }).click();
  await expect(chip).toHaveCSS("background-color", "rgb(250, 250, 250)");
  await expect(swatch).toHaveCSS("background-color", "rgb(255, 221, 0)");

  const range = report.getByRole("combobox", { name: "Report date range" });
  await range.selectOption("30");
  await expect(report.getByRole("alert")).toContainText("Labels report unavailable.");
  await expect(label).toHaveCount(0);
  fail = false;
  await report.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(report.getByRole("status")).toHaveText("No labelled conversations in this window.");
  expect(requests).toEqual(["7", "30", "30"]);
});
