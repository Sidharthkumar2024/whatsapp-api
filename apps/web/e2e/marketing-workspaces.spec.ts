import { expect, test, type Page } from "@playwright/test";
import { Permissions } from "@nexaflow/shared";
import { mkdir } from "node:fs/promises";

type Options = { restricted?: boolean; campaigns?: boolean; historyFails?: boolean; audiencesFail?: boolean; theme?: string; teamLead?: boolean };
async function fixture(page: Page, baseURL: string, options: Options = {}) {
  const origin = new URL(baseURL).origin;
  const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
  const reads: string[] = [];
  let historyReads = 0, audienceReads = 0;
  let smsStatus = "SCHEDULED", emailStatus = "DRAFT";
  const emailTemplates = [{ id: "email-template", name: "Saved offer", subject: "Saved offer subject", body: "Saved offer message", updatedAt: "2026-12-05T00:00:00Z" }];
  const smsTemplates = [{ id: "sms-template", name: "Appointment", body: "Your appointment is tomorrow", updatedAt: "2026-12-05T00:00:00Z" }];
  const campaign = () => ({ id: "email-campaign", subject: "Recorded email campaign", status: emailStatus, body: "Saved campaign body", createdAt: "2026-12-05T00:00:00Z", scheduledAt: null, _count: { deliveries: 2 }, deliveries: [{ id: "uncertain", email: "recipient@example.test", status: "UNKNOWN", error: "Transport confirmation was interrupted" }] });
  await page.context().addCookies([{ name: "nx-theme", value: options.theme ?? "light", url: origin }]);
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "marketing-workspace-fixture"); localStorage.setItem("nx-theme", theme); }, options.theme ?? "light");
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const fail = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { message } } });
    if (method === "GET") reads.push(path);
    if (method !== "GET") writes.push({ path, data: request.postData() ? request.postDataJSON() : {} });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "marketing-operator", tenantId: "marketing-workspace", role: options.teamLead ? "TEAM_LEAD" : "BUSINESS_ADMIN", name: "Marketing operator", email: "operator@example.test" }, access: options.restricted ? { permissions: [Permissions.TEAM_MANAGE] } : null, features: { campaigns: options.campaigns !== false }, products: {} });
    if (path === "/api/v1/segments") { audienceReads++; return options.audiencesFail && audienceReads === 1 ? fail("Audience service unavailable") : ok([{ id: "audience", name: "Saved audience", matchCount: 2 }]); }
    if (path === "/api/v1/email-marketing/readiness") return ok({ configured: true, transport: "PLATFORM_SMTP", senderPolicy: "PLATFORM", reason: null, deliveryVerified: false });
    if (path === "/api/v1/sms/config") return ok({ provider: "GENERIC", senderId: "SAVED", enabled: true, baseUrl: "https://gateway.example.test/send", hasApiKey: true, hasApiSecret: false });
    if (path === "/api/v1/sms/messages") return ok([]);
    if (path === "/api/v1/sms/templates") {
      if (method === "POST") { const content = request.postDataJSON(); const saved = { id: "new-sms", updatedAt: "2026-12-05T00:00:00Z", ...content }; smsTemplates.push(saved); return ok(saved); }
      return ok(smsTemplates);
    }
    if (path === "/api/v1/sms/schedules") return ok([{ id: "scheduled-sms", to: "+919900000001", body: "Previously scheduled text", scheduledAt: "2099-12-25T10:30:00Z", status: smsStatus, error: null }]);
    if (path === "/api/v1/sms/messages/scheduled-sms/cancel") { smsStatus = "CANCELLED"; return ok(null); }
    if (path === "/api/v1/email-marketing/templates") {
      if (method === "POST") { const saved = { id: "new-email", updatedAt: "2026-12-05T00:00:00Z", ...request.postDataJSON() }; emailTemplates.push(saved); return ok(saved); }
      return ok(emailTemplates);
    }
    if (path === "/api/v1/email-marketing/templates/email-template") return ok(emailTemplates[0]);
    if (path === "/api/v1/email-marketing/campaigns") { historyReads++; return options.historyFails && historyReads === 1 ? fail("Campaign history unavailable") : ok([campaign()]); }
    if (path === "/api/v1/email-marketing/campaigns/email-campaign") return ok(campaign());
    if (path === "/api/v1/email-marketing/campaigns/email-campaign/cancel") { emailStatus = "CANCELLED"; return ok(null); }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return { writes, reads, historyReads: () => historyReads, audienceReads: () => audienceReads };
}
const emailView = (page: Page, name: string) => page.getByRole("navigation", { name: "Email marketing sections", exact: true }).getByRole("button", { name, exact: true });
const smsView = (page: Page, name: string) => page.getByRole("navigation", { name: "SMS sections", exact: true }).getByRole("button", { name, exact: true });

test("Email views retain campaign content, visual choice, audience and local schedule without writes", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/email-marketing");
  const compose = page.getByRole("region", { name: "Compose campaign", exact: true });
  await compose.getByRole("combobox", { name: "Segment", exact: true }).selectOption("audience");
  await compose.getByLabel("Subject", { exact: true }).fill("Unsent subject");
  await compose.getByLabel("Message", { exact: true }).fill("Unsent body");
  await compose.getByRole("combobox", { name: "Campaign format", exact: true }).selectOption("VISUAL");
  await expect(compose.getByRole("textbox", { name: "Block text 1", exact: true })).toHaveValue("Unsent body");
  await expect(compose.getByRole("list", { name: "Email design blocks", exact: true }).getByRole("listitem")).toHaveCount(1);
  await compose.getByRole("combobox", { name: "Delivery time", exact: true }).selectOption("LATER");
  await compose.getByLabel("Email send at (local time)", { exact: true }).fill("2099-12-25T10:30");
  await emailView(page, "Templates").click();
  await page.getByLabel("Search email templates", { exact: true }).fill("does not exist");
  await expect(page.getByText("No saved email templates match your search.")).toBeVisible();
  await emailView(page, "Campaign history").click();
  await page.getByLabel("Search campaigns", { exact: true }).fill("no result");
  await expect(page.getByText("No saved campaigns match these filters.")).toBeVisible();
  await emailView(page, "Compose").click();
  await expect(compose.getByLabel("Subject", { exact: true })).toHaveValue("Unsent subject");
  await expect(compose.getByRole("combobox", { name: "Campaign format", exact: true })).toHaveValue("VISUAL");
  await expect(compose.getByRole("list", { name: "Email design blocks", exact: true }).getByRole("listitem")).toHaveCount(1);
  await expect(compose.getByRole("textbox", { name: "Block text 1", exact: true })).toHaveValue("Unsent body");
  await expect(compose.getByRole("combobox", { name: "Segment", exact: true })).toHaveValue("audience");
  await expect(compose.getByLabel("Email send at (local time)", { exact: true })).toHaveValue("2099-12-25T10:30");
  await expect(page.getByRole("complementary", { name: "Campaign draft summary" })).toContainText("Unsent subject");
  expect(state.writes).toEqual([]);
});

test("Email history failure is unavailable rather than empty or indefinitely loading, and refresh recovers true outcomes", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { historyFails: true }); await page.goto("/email-marketing");
  await emailView(page, "Campaign history").click();
  const history = page.getByRole("region", { name: "Email campaign history", exact: true });
  await expect(history.getByRole("alert")).toContainText("Campaign history unavailable");
  await expect(history.getByText("No email campaigns yet.")).toHaveCount(0);
  await expect(history.getByText("Loading email campaigns…")).toHaveCount(0);
  await history.getByRole("button", { name: "Refresh campaigns", exact: true }).click();
  await expect(history.getByRole("heading", { name: "Recorded email campaign", exact: true })).toBeVisible();
  await expect(history.getByRole("alert")).toHaveCount(0);
  await history.getByRole("button", { name: "Open campaign Recorded email campaign", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Recorded email campaign", exact: true });
  await expect(dialog.getByRole("list", { name: "Email delivery outcomes" })).toContainText("Needs provider review");
  await expect(dialog).not.toContainText("Delivered");
  expect(state.historyReads()).toBe(2); expect(state.writes).toEqual([]);
});

test("TEAM_MANAGE-only SMS can save reusable content and cancel old work but cannot send or schedule", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { restricted: true }); await page.goto("/sms");
  await page.getByLabel("SMS recipient", { exact: true }).fill("+919900000001");
  await page.getByLabel("Test message", { exact: true }).fill("Do not send");
  await expect(page.getByRole("button", { name: "Send SMS", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send broadcast", exact: true })).toBeDisabled();
  await smsView(page, "Templates & schedule").click();
  await expect(page.getByRole("button", { name: "Schedule SMS", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "New SMS template", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("SMS template name", { exact: true }).fill("Allowed reusable content");
  await dialog.getByLabel("SMS template message", { exact: true }).fill("Saved without sending");
  await dialog.getByRole("button", { name: "Save SMS template", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Allowed reusable content", exact: true })).toBeVisible();
  page.once("dialog", prompt => prompt.accept());
  await page.getByRole("button", { name: "Cancel scheduled SMS to +919900000001", exact: true }).click();
  await expect(page.getByRole("list", { name: "SMS schedule history" })).toContainText("Cancelled");
  expect(state.writes.map(item => item.path)).toEqual(["/api/v1/sms/templates", "/api/v1/sms/messages/scheduled-sms/cancel"]);
});

test("TEAM_MANAGE-only Email keeps template management and history but no campaign effects", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { restricted: true }); await page.goto("/email-marketing");
  await expect(page.getByRole("button", { name: "Send campaign", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save campaign draft", exact: true })).toBeDisabled();
  await emailView(page, "Templates").click();
  await page.getByRole("button", { name: "New email template", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Template name", { exact: true }).fill("Allowed template");
  await dialog.getByLabel("Template subject", { exact: true }).fill("Saved subject");
  await dialog.getByLabel("Template message", { exact: true }).fill("Saved message");
  await dialog.getByRole("button", { name: "Save template", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Allowed template", exact: true })).toBeVisible();
  await emailView(page, "Campaign history").click();
  await expect(page.getByRole("button", { name: "Start saved draft", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel remaining emails", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Open campaign Recorded email campaign", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(state.writes.map(item => item.path)).toEqual(["/api/v1/email-marketing/templates"]);
});

test("Campaigns-disabled Email allows cancellation of existing work without allowing a new campaign", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { campaigns: false }); await page.goto("/email-marketing");
  await expect(page.getByRole("button", { name: "Send campaign", exact: true })).toBeDisabled();
  await emailView(page, "Campaign history").click();
  await expect(page.getByRole("button", { name: "Start saved draft", exact: true })).toHaveCount(0);
  page.once("dialog", prompt => prompt.accept());
  await page.getByRole("button", { name: "Cancel remaining emails", exact: true }).click();
  await expect(page.getByRole("list", { name: "Saved email campaigns" })).toContainText("Cancelled");
  expect(state.writes.map(item => item.path)).toEqual(["/api/v1/email-marketing/campaigns/email-campaign/cancel"]);
});

test("Campaigns-disabled SMS keeps cancellation but refuses new manual and scheduled effects", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { campaigns: false }); await page.goto("/sms");
  await expect(page.getByRole("button", { name: "Send SMS", exact: true })).toBeDisabled();
  await smsView(page, "Templates & schedule").click();
  await expect(page.getByRole("button", { name: "Schedule SMS", exact: true })).toBeDisabled();
  page.once("dialog", prompt => prompt.accept());
  await page.getByRole("button", { name: "Cancel scheduled SMS to +919900000001", exact: true }).click();
  await expect(page.getByRole("list", { name: "SMS schedule history" })).toContainText("Cancelled");
  expect(state.writes.map(item => item.path)).toEqual(["/api/v1/sms/messages/scheduled-sms/cancel"]);
});

test("SMS audience failure recovers without overwriting gateway fields or the unsent text", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { audiencesFail: true }); await page.goto("/sms");
  await page.getByLabel("Test message", { exact: true }).fill("Keep this unsent test");
  await smsView(page, "Provider settings").click();
  await page.getByLabel("SMS sender ID", { exact: true }).fill("UNSAVED");
  await smsView(page, "Compose SMS").click();
  await expect(page.getByRole("alert").filter({ hasText: "Saved audiences could not load" })).toBeVisible();
  await page.getByRole("button", { name: "Retry SMS audiences", exact: true }).click();
  await expect(page.getByLabel("Audience segment", { exact: true })).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: "Saved audiences could not load" })).toHaveCount(0);
  await expect(page.getByLabel("Test message", { exact: true })).toHaveValue("Keep this unsent test");
  await smsView(page, "Provider settings").click();
  await expect(page.getByLabel("SMS sender ID", { exact: true })).toHaveValue("UNSAVED");
  expect(state.audienceReads()).toBe(2); expect(state.writes).toEqual([]);
});

for (const theme of ["light", "dark"]) for (const width of [390, 1440]) test(`Fresh marketing views remain usable without effects at ${width}px in ${theme}`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { theme }); await page.setViewportSize({ width, height: 1000 });
  await page.goto("/sms");
  await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
  await page.getByLabel("Test message", { exact: true }).fill("Current SMS draft " + "message ".repeat(80));
  await expect(page.getByRole("complementary", { name: "SMS draft preview" })).toContainText("Current SMS draft");
  for (const name of ["Compose SMS", "Templates & schedule", "Message history", "Provider settings"]) {
    await smsView(page, name).click(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.goto("/email-marketing");
  await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
  await page.getByLabel("Subject", { exact: true }).fill("Current email draft " + "subject ".repeat(12));
  await page.getByLabel("Message", { exact: true }).fill("Current email content " + "message ".repeat(60));
  for (const name of ["Compose", "Templates", "Campaign history"]) {
    await emailView(page, name).click(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await emailView(page, "Compose").click();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue("Current email draft " + "subject ".repeat(12));
  expect(state.writes).toEqual([]);
  if (process.env.NEXAFLOW_MARKETING_SCREENSHOTS) { await mkdir(process.env.NEXAFLOW_MARKETING_SCREENSHOTS, { recursive: true }); await page.screenshot({ path: `${process.env.NEXAFLOW_MARKETING_SCREENSHOTS}/email-compose-${theme}-${width}.png`, fullPage: true }); }
});

for (const path of ["/sms", "/email-marketing"]) test(`Base Team Lead cannot enter ${path} without TEAM_MANAGE`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { teamLead: true });
  await page.goto(path);
  await expect(page.getByText(path === "/sms" ? "Your role does not have access to manage SMS." : "Your role does not have access to manage email marketing.", { exact: true })).toBeVisible();
  expect(state.reads.filter(read => read.startsWith("/api/v1/sms/") || read.startsWith("/api/v1/email-marketing/"))).toEqual([]);
  expect(state.writes).toEqual([]);
});
