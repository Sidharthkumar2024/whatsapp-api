import { expect, test } from "@playwright/test";

test("Analytics keeps the saved report schedule safe when the first load fails", async ({ page, baseURL }) => {
  let scheduleReads = 0;
  const scheduleWrites: unknown[] = [];
  const origin = new URL(baseURL!).origin;
  const schedule = {
    id: "platform-report", recipientEmail: "saved@example.test", frequency: "WEEKLY",
    format: "CSV", enabled: true, nextRunAt: "2026-11-16T09:00:00Z", lastStatus: "NEVER_RUN",
  };
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-analytics-token"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
    };
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/api/v1/auth/me") return success({
      user: { id: "platform-owner", tenantId: null, name: "Owner", email: "owner@example.test", role: "SUPER_ADMIN", platformRole: "OWNER" },
    });
    if (path === "/api/v1/analytics/summary") return success({
      scope: "platform", totals: { activeTenants: 2, mrrInPaisa: 43_225, aiCostInCentsThisMonth: 1234 },
    });
    if (path === "/api/v1/analytics/report-schedule") {
      if (request.method() === "PUT") {
        const update = request.postDataJSON();
        scheduleWrites.push(update);
        return success({ ...schedule, ...update });
      }
      if (++scheduleReads > 1) return success(schedule);
      return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Could not load the schedule." } } });
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside fixture scope." } } });
  });

  await page.goto("/dashboard/analytics");
  await expect(page.getByText("$12.34", { exact: true })).toBeVisible();
  const save = page.getByRole("button", { name: "Save schedule" });
  const send = page.getByRole("button", { name: "Send now" });
  await expect(page.getByText("Could not load the schedule.")).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(send).toBeDisabled();
  expect(scheduleWrites).toEqual([]);

  await page.getByRole("button", { name: "Retry loading" }).click();
  await expect(page.getByLabel("Recipient email")).toHaveValue("saved@example.test");
  await expect(save).toBeEnabled();
  await page.getByLabel("Frequency").selectOption("DAILY");
  await save.click();
  await expect.poll(() => scheduleWrites).toEqual([
    { enabled: true, recipientEmail: "saved@example.test", frequency: "DAILY", format: "CSV" },
  ]);
});
