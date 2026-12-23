import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

async function fixture(page: Page, baseURL: string, theme = "light") {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  let historyReads = 0;
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "sms-layout-fixture"); localStorage.setItem("nx-theme", theme); }, theme);
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() !== "GET") { writes.push(url.pathname); return route.fulfill({ status: 405, headers, json: { success: false } }); }
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "fixture", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (url.pathname === "/api/v1/sms/config") return ok({ provider: "GENERIC", senderId: "SAVED", baseUrl: "https://gateway.example.test/send", enabled: false, hasApiKey: true, hasApiSecret: true });
    if (url.pathname === "/api/v1/segments") return ok([{ id: "audience", name: "Recorded consent", matchCount: 12 }]);
    if (url.pathname === "/api/v1/sms/templates") return ok([{ id: "reminder", name: "Reminder", body: "Saved reminder", updatedAt: "2026-12-04T00:00:00Z" }]);
    if (url.pathname === "/api/v1/sms/schedules") return ok([]);
    if (url.pathname === "/api/v1/sms/messages") { historyReads += 1; return ok([
      { id: "sent", to: "+919900000001", body: "Accepted reminder", segments: 1, status: "SENT", error: null, createdAt: "2026-12-04T00:00:00Z" },
      { id: "failed", to: "+919900000002", body: "Retained message " + "long ".repeat(25), segments: 2, status: "FAILED", error: "Gateway rejected the request", createdAt: "2026-12-03T00:00:00Z" },
    ]); }
    return ok(null);
  });
  return { writes, historyReads: () => historyReads };
}

test("SMS section changes preserve independent drafts and never save or send", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/sms");
  const nav = page.getByRole("navigation", { name: "SMS sections" });
  const testDraft = page.getByRole("textbox", { name: "Test message", exact: true });
  await testDraft.fill("Keep this test draft");
  await page.getByRole("textbox", { name: "Broadcast message", exact: true }).fill("Keep this broadcast draft");
  await nav.getByRole("button", { name: "Provider settings", exact: true }).click();
  const sender = page.getByLabel("SMS sender ID", { exact: true });
  await expect(sender).toHaveValue("SAVED");
  await sender.fill("UNSAVED");
  await page.getByLabel("SMS API key", { exact: true }).fill("private-draft-key");
  await nav.getByRole("button", { name: "Templates & schedule", exact: true }).click();
  await page.getByRole("textbox", { name: "Scheduled message", exact: true }).fill("Keep scheduled draft");
  await nav.getByRole("button", { name: "Compose SMS", exact: true }).click();
  await expect(testDraft).toHaveValue("Keep this test draft");
  await expect(page.getByRole("textbox", { name: "Broadcast message", exact: true })).toHaveValue("Keep this broadcast draft");
  await expect(page.getByRole("button", { name: "Send SMS", exact: true })).toBeDisabled();
  await nav.getByRole("button", { name: "Provider settings", exact: true }).click();
  await expect(sender).toHaveValue("UNSAVED");
  await expect(page.getByLabel("SMS API key", { exact: true })).toHaveValue("private-draft-key");
  await nav.getByRole("button", { name: "Templates & schedule", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Scheduled message", exact: true })).toHaveValue("Keep scheduled draft");
  expect(state.writes).toEqual([]);
});

test("SMS history filters only loaded records and refresh leaves the compose draft alone", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/sms");
  await page.getByRole("textbox", { name: "Test message", exact: true }).fill("Unsent message");
  await page.getByRole("button", { name: "Message history", exact: true }).click();
  const history = page.getByRole("region", { name: "Recent messages", exact: true });
  await expect(history.getByRole("region", { name: "SMS message records", exact: true }).getByText("SENT", { exact: true })).toBeVisible();
  await history.getByRole("combobox", { name: "Recorded status", exact: true }).selectOption("FAILED");
  await expect(history.getByRole("region", { name: "SMS message records", exact: true }).getByText("SENT", { exact: true })).toHaveCount(0);
  await expect(history.getByText("Gateway rejected the request", { exact: true })).toBeVisible();
  await history.getByLabel("Search recipient or message", { exact: true }).fill("000001");
  await expect(history.getByText("No messages match these filters.", { exact: true })).toBeVisible();
  const before = state.historyReads();
  await history.getByRole("button", { name: "Refresh message history", exact: true }).click();
  await expect.poll(state.historyReads).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Compose SMS", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Test message", exact: true })).toHaveValue("Unsent message");
  expect(state.writes).toEqual([]);
});

test("SMS settings cannot overwrite an unread configuration and can recover without a save", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  let reads = 0;
  await page.route("**/api/v1/sms/config", async route => {
    reads += 1;
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin };
    await route.fulfill(reads === 1 ? { status: 503, headers, json: { success: false, error: { message: "Saved settings unavailable" } } } : { headers, json: { success: true, data: { provider: "GENERIC", senderId: "SAVED", baseUrl: null, enabled: false, hasApiKey: false, hasApiSecret: false } } });
  });
  await page.goto("/sms");
  await page.getByRole("button", { name: "Provider settings", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save settings", exact: true })).toBeDisabled();
  await expect(page.getByRole("alert").filter({ hasText: "Settings cannot be saved until they load." })).toBeVisible();
  await page.getByRole("button", { name: "Retry SMS settings", exact: true }).click();
  await expect(page.getByLabel("SMS sender ID", { exact: true })).toHaveValue("SAVED");
  await expect(page.getByRole("button", { name: "Save settings", exact: true })).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: "Settings cannot be saved until they load." })).toHaveCount(0);
  expect(reads).toBe(2); expect(state.writes).toEqual([]);
});

test("a partially accepted SMS broadcast requires explicit duplicate-send review before another attempt", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  let broadcasts = 0;
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" };
  await page.route("**/api/v1/sms/config", route => route.fulfill({ headers, json: { success: true, data: { provider: "GENERIC", enabled: true } } }));
  await page.route("**/api/v1/sms/broadcast", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    broadcasts += 1;
    await route.fulfill({ headers, json: { success: true, data: { total: 2, sent: 1, failed: 1 } } });
  });
  await page.goto("/sms");
  await page.getByLabel("Audience segment", { exact: true }).selectOption("audience");
  const body = page.getByLabel("Broadcast message", { exact: true }); await body.fill("Partial broadcast");
  const send = page.getByRole("button", { name: "Send broadcast", exact: true });
  await send.click();
  await expect(page.getByText("2 recipients · 1 accepted by gateway · 1 failed or unconfirmed", { exact: true })).toBeVisible();
  await expect(body).toHaveValue("Partial broadcast"); await expect(send).toBeDisabled();
  const review = page.getByRole("button", { name: "Review recipients and prepare another broadcast", exact: true });
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("send duplicates"); await dialog.dismiss(); });
  await review.click(); await expect(send).toBeDisabled();
  page.once("dialog", dialog => dialog.accept());
  await review.click(); await expect(send).toBeEnabled();
  expect(broadcasts).toBe(1); expect(state.writes).toEqual([]);
});

for (const theme of ["light", "dark"]) for (const width of [390, 1440]) {
  test(`SMS views contain long content at ${width}px in ${theme}`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, theme);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/sms");
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
    for (const label of ["Compose SMS", "Templates & schedule", "Provider settings", "Message history"]) {
      await page.getByRole("navigation", { name: "SMS sections" }).getByRole("button", { name: label, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await expect(page.getByRole("region", { name: "SMS message records", exact: true })).toBeVisible();
    expect(state.writes).toEqual([]);
    await mkdir("../../outputs/commerce-layout-2026-12-05", { recursive: true });
    await page.screenshot({ path: `../../outputs/commerce-layout-2026-12-05/sms-history-${theme}-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Compose SMS", exact: true }).click();
    await page.screenshot({ path: `../../outputs/commerce-layout-2026-12-05/sms-compose-${theme}-${width}.png`, fullPage: true });
  });
}
