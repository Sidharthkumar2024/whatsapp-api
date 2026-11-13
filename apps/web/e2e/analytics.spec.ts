import { expect, test } from "@playwright/test";

test("WhatsApp analytics keeps dates when switching numbers and exports the visible daily table", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const requests: string[] = [];
  const exported: string[] = [];
  const numbers = [{ id: "support", label: "Support line", status: "ACTIVE", displayPhoneNumber: "+12025550101" }];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "analytics-owner-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    switch (url.pathname) {
      case "/api/v1/auth/me": return success({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
      case "/api/v1/analytics/summary": return success({ scope: "tenant", totals: { contacts: 1 } });
      case "/api/v1/analytics/report-schedule": return success(null);
      case "/api/v1/whatsapp/numbers": return success(numbers);
      case "/api/v1/analytics/activity": {
        requests.push(url.search);
        const totals = { sent: url.searchParams.has("wabaNumberId") ? 8 : 9, delivered: 7, read: 5, failed: 1, received: 3 };
        return success({ days: [{ day: url.searchParams.get("to"), ...totals }], totals, conversations: { started: 2, open: 1, unassigned: 0, closed: 0, medianFirstResponseSeconds: 10, firstResponseSamples: 2, medianFirstHumanReplySeconds: null, firstHumanReplySamples: 0 } });
      }
      case "/api/v1/analytics/activity.csv":
        exported.push(url.search);
        return route.fulfill({ headers, contentType: "text/csv", body: `Date (UTC),Sent,Delivered,Read,Failed,Received\n${url.searchParams.get("to")},8,7,5,1,3` });
      default: return route.fulfill({ headers, status: 404, json: { success: false } });
    }
  });

  await page.goto("/dashboard/analytics");
  const activity = page.getByRole("region", { name: "WhatsApp activity", exact: true });
  const reportSections = page.getByRole("navigation", { name: "Report sections" });
  await expect(reportSections.getByRole("link", { name: "Analytics", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(reportSections.getByRole("link", { name: "Agents", exact: true })).toHaveAttribute("href", "/reports/agents");
  await expect(activity.getByRole("link", { name: "Click-to-WhatsApp ads" })).toHaveAttribute("href", "/meta-ads#click-to-whatsapp-attribution");
  await activity.getByRole("button", { name: "7 days", exact: true }).click();
  const from = await activity.getByLabel("From").inputValue();
  const to = await activity.getByLabel("To").inputValue();
  expect(Date.parse(to) - Date.parse(from)).toBe(6 * 86_400_000);
  await page.getByRole("button", { name: "WhatsApp numbers", exact: true }).click();
  await page.getByRole("dialog", { name: "WhatsApp numbers" }).getByRole("link", { name: /Support line/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/analytics\?number=support$/);
  await expect(activity.getByLabel("From")).toHaveValue(from);
  await expect(activity.getByText("New conversations with a recorded Inbox reply")).toBeVisible();
  const chart = activity.getByRole("region", { name: "Messages over time" });
  await chart.locator("[aria-hidden='true'].h-36 > div").first().hover();
  await expect(chart.getByRole("status")).toContainText("Failed1");
  await page.setViewportSize({ width: 1440, height: 900 });
  const controls = [
    activity.getByRole("button", { name: "7 days", exact: true }),
    activity.getByLabel("From"),
    activity.getByLabel("To"),
    activity.getByRole("button", { name: "Export activity CSV" }),
  ];
  const boxes = await Promise.all(controls.map((control) => control.boundingBox()));
  expect(boxes.map((box) => [box?.y, box?.height])).toEqual(Array(controls.length).fill([boxes[0]?.y, 40]));
  await activity.getByRole("button", { name: "Table", exact: true }).click();
  const table = activity.getByRole("table", { name: "Daily WhatsApp activity" });
  await expect(table.getByRole("cell", { name: "8", exact: true })).toBeVisible();
  const pending = page.waitForEvent("download");
  await activity.getByRole("button", { name: "Export activity CSV" }).click();
  expect((await pending).suggestedFilename()).toBe(`whatsapp-activity-${from}-to-${to}.csv`);
  expect(exported).toEqual([requests.at(-1)]);
  await activity.getByLabel("From").fill("2000-01-01");
  await expect(activity.getByRole("button", { name: "Export activity CSV" })).toBeDisabled();
});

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

test("report scheduling has one rounded focus ring and keeps the scroll position while saving", async ({ page, baseURL }) => {
  type FixtureSchedule = {
    id: string; recipientEmail: string; frequency: string; format: string; enabled: boolean;
    nextRunAt: string; lastSentAt?: string; lastStatus: string; lastError?: string | null;
  };
  let schedule: FixtureSchedule | null = null;
  let attempts = 0;
  const writes: unknown[] = [];
  const origin = new URL(baseURL!).origin;
  await page.setViewportSize({ width: 1150, height: 640 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "analytics-schedule-fixture");
    localStorage.setItem("nx-theme", "light");
  });
  await page.route(/https?:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
    };
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/api/v1/auth/me") return success({
      user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" },
    });
    if (path === "/api/v1/analytics/summary") return success({ scope: "tenant", totals: { contacts: 1 } });
    if (path === "/api/v1/analytics/report-schedule") {
      if (request.method() === "PUT") {
        const update = request.postDataJSON() as Pick<FixtureSchedule, "enabled" | "frequency" | "format" | "recipientEmail">;
        writes.push(update);
        schedule = { ...schedule, ...update, id: "schedule", nextRunAt: "2099-11-16T09:00:00Z", lastStatus: schedule?.lastStatus ?? "NEVER_RUN" };
      }
      return success(schedule);
    }
    if (path === "/api/v1/analytics/report-schedule/run-now" && schedule) {
      attempts += 1;
      if (attempts === 1) {
        schedule = { ...schedule, lastStatus: "FAILED", lastError: "Email provider temporarily unavailable." };
        return route.fulfill({ headers, status: 503, json: { success: false, error: { message: schedule.lastError } } });
      }
      schedule = { ...schedule, lastStatus: "SENT", lastSentAt: "2099-11-15T09:00:00Z", lastError: null };
      return success(schedule);
    }
    if (path === "/api/v1/whatsapp/numbers") return success([]);
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });

  await page.goto("/dashboard/analytics", { waitUntil: "domcontentloaded" });
  const panel = page.getByRole("region", { name: "Scheduled report delivery" });
  const email = panel.getByLabel("Recipient email");
  const field = email.locator("..");
  const format = panel.getByLabel("Format");
  const save = panel.getByRole("button", { name: "Save schedule" });
  const send = panel.getByRole("button", { name: "Send now" });
  await expect(panel.getByText("Not scheduled", { exact: true })).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(panel).not.toContainText("NEVER_RUN");
  await expect(panel).not.toContainText("Awaiting first send");

  await panel.scrollIntoViewIfNeeded();
  await panel.getByLabel("Auto-send").scrollIntoViewIfNeeded();
  await email.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(email).toBeFocused();
  await expect(email).toHaveCSS("outline-style", "none");
  expect(await field.evaluate((element) => parseFloat(getComputedStyle(element).borderRadius))).toBeGreaterThan(0);
  await expect(field).toHaveCSS("border-top-color", "rgb(15, 111, 80)");
  await expect(field).not.toHaveCSS("box-shadow", "none");
  await page.evaluate(() => {
    localStorage.setItem("nx-theme", "dark");
    window.dispatchEvent(new Event("nx-theme-changed"));
  });
  await expect(email).toHaveCSS("outline-style", "none");
  await expect(field).toHaveCSS("border-top-color", "rgb(141, 217, 183)");
  await expect(field).toHaveCSS("background-color", "rgb(27, 41, 35)");

  await email.fill("reports@example.test");
  await format.selectOption("CSV");
  await save.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  expect(scrollBefore).toBeGreaterThan(0);
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Schedule saved.");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(scrollBefore - 8);
  await expect(panel.getByText("Disabled", { exact: true })).toBeVisible();
  await expect(panel.getByText("Awaiting first send", { exact: true })).toHaveCount(0);

  await panel.getByLabel("Auto-send").check();
  await save.click();
  await expect(panel.getByText("Enabled", { exact: true })).toBeVisible();
  await expect(panel.getByText("Awaiting first send", { exact: true })).toBeVisible();
  await format.selectOption("PDF");
  await expect(format).toHaveValue("PDF");
  await send.click();
  await expect(panel.getByRole("alert")).toHaveText("Email provider temporarily unavailable.");
  await expect(panel.getByText("Delivery failed", { exact: true })).toBeVisible();
  await expect(format).toHaveValue("PDF");
  await send.click();
  await expect(panel.getByText("Sent", { exact: true })).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(writes).toEqual([
    { enabled: false, recipientEmail: "reports@example.test", frequency: "WEEKLY", format: "CSV" },
    { enabled: true, recipientEmail: "reports@example.test", frequency: "WEEKLY", format: "CSV" },
  ]);
  expect(attempts).toBe(2);
});
