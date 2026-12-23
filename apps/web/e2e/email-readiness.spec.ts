import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, options: { configured?: boolean; fail?: boolean; hold?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const state = { configured: options.configured === true, fail: options.fail === true, holdStarted: false, holdCompleted: false, rejectQueue: false };
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [], readActors: string[] = [];
  let release = () => {}; const held = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(() => localStorage.setItem("nx_access", "email-readiness-owner"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const actor = request.headers().authorization === "Bearer email-readiness-replacement" ? "replacement" : "owner";
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") return ok({ user: { id: actor, tenantId: `${actor}-workspace`, role: "BUSINESS_ADMIN", name: actor, email: `${actor}@example.test` }, products: {}, features: { campaigns: true }, access: null });
    if (path === "/api/v1/email-marketing/readiness") {
      readActors.push(actor); const configured = actor === "owner" && state.configured;
      if (options.hold && actor === "owner") { state.holdStarted = true; await held; }
      if (state.fail) return route.fulfill({ headers, status: 503, json: { success: false, error: { code: "EMAIL_DELIVERY_UNAVAILABLE", message: "Sender settings temporarily unavailable." } } });
      await ok({ configured, transport: configured ? "PLATFORM_SMTP" : null, senderPolicy: "PLATFORM", reason: configured ? null : "TRANSPORT_NOT_CONFIGURED", deliveryVerified: false });
      if (options.hold && actor === "owner") state.holdCompleted = true; return;
    }
    if (path === "/api/v1/segments") return ok([{ id: "audience", name: "Saved audience", matchCount: 1 }]);
    if (path === "/api/v1/email-marketing/templates") return ok([]);
    if (path === "/api/v1/email-marketing/campaigns" && method === "GET") return ok([{ id: "saved-draft", subject: "Existing inactive draft", status: "DRAFT", scheduledAt: null, createdAt: "2026-12-05T00:00:00Z", _count: { deliveries: 1 } }]);
    if (method !== "GET") writes.push({ path, body: request.postDataJSON() });
    if (path === "/api/v1/email-marketing/campaigns" && method === "POST") {
      const body = request.postDataJSON();
      if (body.mode !== "DRAFT" && (!state.configured || state.rejectQueue)) return route.fulfill({ headers, status: 503, json: { success: false, error: { code: "EMAIL_DELIVERY_UNAVAILABLE", message: "Email sending is unavailable. Your draft can still be saved." } } });
      return ok({ id: "new-campaign", status: body.mode === "DRAFT" ? "DRAFT" : "SCHEDULED" });
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside email readiness fixture." } } });
  });
  return { state, writes, readActors, release };
}
async function draft(page: Page) {
  const compose = page.getByRole("region", { name: "Compose campaign", exact: true });
  await compose.getByRole("combobox", { name: "Segment", exact: true }).selectOption("audience");
  await compose.getByRole("textbox", { name: "Subject", exact: true }).fill("Unsent offer");
  await compose.getByRole("textbox", { name: "Message", exact: true }).fill("Keep this approved draft");
  return compose;
}
const view = (page: Page, name: string) => page.getByRole("navigation", { name: "Email marketing sections", exact: true }).getByRole("button", { name, exact: true });

test("unconfigured mail keeps inactive draft saves but blocks send, schedule and saved-draft activation", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/email-marketing"); const compose = await draft(page);
  const setup = page.getByRole("region", { name: "Email sender setup", exact: true });
  await expect(setup).toContainText("A mail transport is not configured"); await expect(setup.getByRole("link")).toHaveAttribute("href", "/dashboard/support");
  await expect(compose.getByRole("button", { name: "Send campaign", exact: true })).toBeDisabled();
  await compose.getByRole("combobox", { name: "Delivery time", exact: true }).selectOption("LATER");
  await compose.getByLabel("Email send at (local time)", { exact: true }).fill("2099-12-25T10:30");
  await expect(compose.getByRole("button", { name: "Schedule campaign", exact: true })).toBeDisabled();
  await compose.getByRole("button", { name: "Save campaign draft", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Campaign snapshot saved as a draft" })).toBeVisible();
  expect(f.writes).toEqual([{ path: "/api/v1/email-marketing/campaigns", body: { segmentId: "audience", subject: "Unsent offer", body: "Keep this approved draft", mode: "DRAFT", clientRequestId: expect.any(String) } }]);
  await view(page, "Campaign history").click(); await expect(page.getByRole("heading", { name: "Existing inactive draft", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start saved draft", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel remaining emails", exact: true })).toBeVisible();
});
test("configured metadata enables explicit queueing without claiming delivery or causing a provider test", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { configured: true }); await page.goto("/email-marketing"); const compose = await draft(page);
  await expect(page.getByRole("region", { name: "Email sender setup", exact: true })).toContainText("do not confirm provider acceptance or inbox delivery");
  expect(f.writes).toEqual([]); await compose.getByRole("button", { name: "Send campaign", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Campaign queued" })).toBeVisible();
  expect(f.writes).toEqual([{ path: "/api/v1/email-marketing/campaigns", body: { segmentId: "audience", subject: "Unsent offer", body: "Keep this approved draft", mode: "SEND", clientRequestId: expect.any(String) } }]);
});
test("failed readiness reads keep draft content and recover only through an explicit metadata recheck", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { fail: true }); await page.goto("/email-marketing"); const compose = await draft(page);
  const setup = page.getByRole("region", { name: "Email sender setup", exact: true }); await expect(setup.getByRole("alert")).toContainText("Sender settings temporarily unavailable");
  await expect(compose.getByRole("button", { name: "Send campaign", exact: true })).toBeDisabled();
  await expect(compose.getByRole("button", { name: "Save campaign draft", exact: true })).toBeEnabled();
  f.state.fail = false; f.state.configured = true; await setup.getByRole("button", { name: "Recheck sender setup", exact: true }).click();
  await expect(setup.getByRole("alert")).toHaveCount(0); await expect(compose.getByRole("button", { name: "Send campaign", exact: true })).toBeEnabled();
  await expect(compose.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue("Unsent offer"); await expect(compose.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Keep this approved draft"); expect(f.writes).toEqual([]);
});
test("fresh server readiness rejection preserves the composer and never retries queueing automatically", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { configured: true }); await page.goto("/email-marketing"); const compose = await draft(page); f.state.rejectQueue = true;
  await compose.getByRole("button", { name: "Send campaign", exact: true }).click(); await expect(compose.getByRole("alert")).toContainText("Email sending is unavailable");
  await expect(compose.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue("Unsent offer"); await expect(compose.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Keep this approved draft");
  f.state.configured = false; await page.getByRole("button", { name: "Recheck sender setup", exact: true }).click(); await expect(compose.getByRole("button", { name: "Send campaign", exact: true })).toBeDisabled(); expect(f.writes).toHaveLength(1);
});
test("a delayed old workspace readiness response cannot enable sends or restore its draft after account replacement", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { configured: true, hold: true }); await page.goto("/email-marketing"); await expect.poll(() => f.state.holdStarted).toBe(true); await draft(page);
  await page.evaluate(() => { localStorage.setItem("nx_access", "email-readiness-replacement"); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); });
  await expect(page.getByRole("region", { name: "Email sender setup", exact: true })).toContainText("A mail transport is not configured");
  f.release(); await expect.poll(() => f.state.holdCompleted).toBe(true);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByRole("textbox", { name: "Subject", exact: true })).toHaveValue(""); await expect(page.getByRole("button", { name: "Send campaign", exact: true })).toBeDisabled(); expect(f.readActors).toEqual(["owner", "replacement"]); expect(f.writes).toEqual([]);
});
for (const theme of ["light", "dark"]) test(`sender setup remains readable and contained in ${theme} mobile and desktop`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.context().addCookies([{ name: "nx-theme", value: theme, url: new URL(baseURL!).origin }]); await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme); await page.goto("/email-marketing");
  const setup = page.getByRole("region", { name: "Email sender setup", exact: true }); await expect(setup).toContainText("A mail transport is not configured");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(setup.getByRole("button")).toBeVisible(); await expect(setup.getByRole("link")).toBeVisible();
  }
  expect(f.writes).toEqual([]);
});
