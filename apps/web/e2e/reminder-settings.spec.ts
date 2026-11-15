import { expect, test } from "@playwright/test";

const owner = { user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } };

test("Abandoned cart deep link opens the recovery recipe without creating a rule", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
  const writes: unknown[] = [];
  const recipe = {
    id: "abandoned_cart", name: "Abandoned cart", description: "Recover a checkout that is still open.", kind: "event",
    config: { event: "cart_abandoned", offsetsMinutes: [60, 1440], stopOnEvents: ["order_placed"] },
    bodyParams: ["{{first_name}}", "{{checkout_url}}"],
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "reminder-cart-fixture"));
  await page.route(/https?:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (new URL(request.url()).pathname) {
      case "/api/v1/auth/me": return ok(owner);
      case "/api/v1/auto-reminders/rules":
        if (request.method() === "POST") writes.push(request.postDataJSON());
        return ok([]);
      case "/api/v1/auto-reminders/settings": return ok({ enabled: true, timezone: "Asia/Kolkata", sendFrom: "09:00", sendUntil: "18:00", maxPerContactPerDay: 2, skipIfLateMinutes: 60, testMode: false, testNumber: null });
      case "/api/v1/auto-reminders/recipes": return ok([recipe]);
      case "/api/v1/templates": return ok([
        { id: "order-status", name: "order_status", language: "en_US", status: "APPROVED", category: "UTILITY" },
        { id: "cart", name: "recover_your_cart", language: "en_US", status: "APPROVED", category: "MARKETING" },
      ]);
      default: return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });

  await page.goto("/auto-reminders?recipe=abandoned-cart", { waitUntil: "domcontentloaded" });
  const dialog = page.getByRole("dialog", { name: "New auto reminder" });
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Abandoned cart");
  await expect(dialog.getByLabel("Event name", { exact: true })).toHaveValue("cart_abandoned");
  await expect(dialog.getByLabel("Variable 2", { exact: true })).toHaveValue("{{checkout_url}}");
  await expect(dialog.getByRole("button", { name: "Create reminder" })).toBeDisabled();
  const template = dialog.getByLabel("Approved marketing template");
  await expect(template.getByRole("option", { name: /order_status/ })).toHaveCount(0);
  await expect(template.getByRole("option", { name: /recover_your_cart/ })).toHaveCount(1);
  expect(writes).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "New reminder", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Abandoned cart", exact: true })).toBeVisible();
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: "Abandoned cart", exact: true }).click();
  await template.selectOption("recover_your_cart|en_US");
  await dialog.getByRole("button", { name: "Create reminder" }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([{ name: recipe.name, kind: recipe.kind, recipe: recipe.id, config: recipe.config, templateName: "recover_your_cart", languageCode: "en_US", bodyParams: recipe.bodyParams }]);
});

test("Welcome and away messages have independent switches and saves", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  };
  const writes: Array<Record<string, unknown>> = [];
  let settings = {
    welcomeEnabled: false, welcomeText: "Original welcome", welcomeFlowId: null,
    awayEnabled: false, awayText: "Original away", awayEveryHours: 4,
  };

  await page.setViewportSize({ width: 320, height: 780 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "reminder-owner-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok(owner);
    if (path === "/api/v1/flows") return ok([{ id: "booking", name: "Booking bot" }]);
    if (path === "/api/v1/business-hours") return ok({ enabled: false, openNow: true });
    if (path === "/api/v1/inbox-auto-reply") {
      if (request.method() === "PUT") {
        const update = request.postDataJSON();
        writes.push(update);
        settings = { ...settings, ...update };
      }
      return ok(settings);
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.goto("/settings/auto-replies");
  const welcome = page.getByRole("form", { name: "Welcome message" });
  const away = page.getByRole("form", { name: "Away message" });
  await expect(away.getByRole("link", { name: "Set business hours" })).toBeVisible();
  await away.getByRole("textbox", { name: "Message" }).fill("Edited away");
  await away.getByRole("switch", { name: "Away message" }).check();
  await welcome.getByRole("textbox", { name: "Message" }).fill("Edited welcome");
  await welcome.getByRole("switch", { name: "Welcome message" }).check();
  await welcome.getByRole("combobox").selectOption("booking");
  await welcome.getByRole("button", { name: "Save welcome message" }).click();
  await expect(welcome.getByRole("status")).toHaveText("Saved");
  await expect(away.getByRole("textbox", { name: "Message" })).toHaveValue("Edited away");
  await expect(away.getByRole("switch", { name: "Away message" })).toBeChecked();
  expect(writes).toEqual([{ welcomeEnabled: true, welcomeText: "Edited welcome", welcomeFlowId: "booking" }]);

  await away.getByRole("spinbutton").fill("6");
  await away.getByRole("button", { name: "Save away message" }).click();
  await expect(away.getByRole("status")).toHaveText("Saved");
  expect(writes[1]).toEqual({ awayEnabled: true, awayText: "Edited away", awayEveryHours: 6 });
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(320);

  await page.reload();
  await expect(welcome.getByRole("switch", { name: "Welcome message" })).toBeChecked();
  await expect(away.getByRole("switch", { name: "Away message" })).toBeChecked();
  await expect(away.getByRole("spinbutton")).toHaveValue("6");
});

test("Reminder tabs reset transient editors, respect reduced motion and use live report counts", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
  };
  const rules = [
    { id: "appointment", name: "Appointment reminder", kind: "appointment", recipe: "appointment", enabled: true, config: { offsetsMinutes: [-120] }, templateName: "appt", languageCode: "en_US", bodyParams: [], last30Days: { sent: 9, skipped: 2, failed: 1 } },
    { id: "follow-up", name: "No-reply follow-up", kind: "no_reply", recipe: "no_reply", enabled: false, config: { hours: [24] }, templateName: "follow_up", languageCode: "en_US", bodyParams: [], last30Days: { sent: 3, skipped: 0, failed: 2 } },
  ];

  await page.setViewportSize({ width: 320, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("nx_access", "reminder-owner-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok(owner);
    if (path === "/api/v1/auto-reminders/rules") return ok(rules);
    if (path === "/api/v1/auto-reminders/settings") return ok({ enabled: true, timezone: "Asia/Kolkata", sendFrom: "09:00", sendUntil: "18:00", maxPerContactPerDay: 2, skipIfLateMinutes: 60, testMode: false, testNumber: null });
    if (path === "/api/v1/auto-reminders/recipes") return ok([{ id: "appointment", name: "Appointment reminder", description: "Send before the appointment.", kind: "appointment", config: { offsetsMinutes: [-120], statuses: ["CONFIRMED"] }, bodyParams: [] }]);
    if (path === "/api/v1/auto-reminders/log" || path === "/api/v1/auto-reminders/claims" || path === "/api/v1/templates") return ok([]);
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.goto("/auto-reminders");
  const newReminder = page.getByRole("button", { name: "New reminder", exact: true });
  const settings = page.getByRole("dialog", { name: "Reminder settings" });
  const recipeDialog = page.getByRole("dialog", { name: "New auto reminder" });
  await newReminder.click();
  await recipeDialog.getByRole("button", { name: "Appointment reminder", exact: true }).click();
  await recipeDialog.getByLabel("Name", { exact: true }).fill("Discard this draft");
  await page.keyboard.press("Escape");
  await expect(recipeDialog).toBeHidden();
  await expect(newReminder).toBeFocused();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settings.getByRole("heading", { name: "Sending window" })).toBeVisible();
  await settings.getByRole("switch", { name: "Test mode" }).check();
  await expect(settings.getByRole("textbox", { name: "Your WhatsApp number", exact: false })).toBeVisible();
  await settings.getByRole("button", { name: "Cancel" }).click();
  const tablist = page.getByRole("tablist", { name: "Auto reminders views" });
  const reminders = tablist.getByRole("tab", { name: /Reminders/ });
  const log = tablist.getByRole("tab", { name: "Log" });
  const reports = tablist.getByRole("tab", { name: "Reports" });
  await reminders.focus();
  await page.keyboard.press("ArrowRight");
  await expect(log).toBeFocused();
  await expect(log).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(reports).toBeFocused();
  const panel = page.getByRole("tabpanel", { name: "Reports" });
  await expect(panel).toHaveCSS("animation-name", "none");
  await expect(panel.getByText("12", { exact: true })).toBeVisible();
  await expect(panel.getByRole("row", { name: "Appointment reminder 9 2 1" })).toBeVisible();
  await expect(tablist.getByRole("tab", { name: "Payment claims" })).toBeVisible();

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await log.click();
  await expect(page.getByRole("tabpanel", { name: "Log" })).not.toHaveCSS("animation-name", "none");
  await newReminder.click();
  await expect(recipeDialog.getByRole("button", { name: "Appointment reminder", exact: true })).toBeVisible();
  await expect(recipeDialog.getByLabel("Name", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settings.getByRole("switch", { name: "Test mode" })).not.toBeChecked();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(320);
});
