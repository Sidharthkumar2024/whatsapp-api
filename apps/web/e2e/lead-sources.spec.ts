import { expect, test } from "@playwright/test";

const actions = { tag: null, template: null, agentIds: [], dealStageId: null, flowId: null, notify: true, remindHours: null, agentAlert: null };
const source = (over = {}) => ({ id: "s1", kind: "99ACRES", name: "99acres", wabaNumberId: null, enabled: true, fieldPaths: {}, actions, dedupeDays: 7, consent: false, lastLeadAt: null, pull: { keyHint: null, status: null }, ...over });

test("add a lead source, copy its URL, choose actions and read the leads", async ({ page, baseURL }) => {
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  let sources: Array<ReturnType<typeof source>> = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "lead-sources-fixture"));
  await page.route("**/api/v1/**", (route) => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS" };
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") writes.push({ path, method: request.method(), body: request.postDataJSON() });
    if (path.endsWith("/auth/me")) return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/lead-sources" && request.method() === "POST") { sources = [source()]; return ok(sources[0]); }
    if (path === "/api/v1/lead-sources") return ok({ sources, limit: 25 });
    if (path === "/api/v1/lead-sources/summary") return ok({ sources: [{ sourceId: "s1", today: 2, week: 5, month: 9, duplicates: 1, unusable: 1 }], response: { median: 240, p90: 3600, waiting: 1 } });
    if (path === "/api/v1/lead-sources/leads") return ok([{ id: "l1", status: "PARTIAL", isTest: false, name: "Asha", phone: "+919810000000", detail: "Contact has opted out; cannot send.", createdAt: "2026-12-23T05:00:00Z", conversationId: "c1", fields: {}, raw: { mobile: "9810000000" }, results: [{ step: "template", ok: false, detail: "Contact has opted out; cannot send." }], source: { name: "99acres", kind: "99ACRES" } }]);
    if (path === "/api/v1/lead-sources/s1/url") return ok({ url: "https://api.example.test/webhooks/leads/private" });
    if (path === "/api/v1/lead-sources/s1" && request.method() === "PUT") return ok(source({ ...request.postDataJSON() }));
    if (path === "/api/v1/templates") return ok([{ id: "t1", name: "welcome", status: "APPROVED", bodyText: "Hi {{1}}, about {{2}}", category: "UTILITY" }, { id: "t2", name: "draft", status: "DRAFT", bodyText: "x", category: "UTILITY" }]);
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.goto("/lead-sources");
  await page.getByRole("button", { name: "Add lead source" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a lead source" });
  await dialog.getByRole("radio", { name: "99acres" }).check();
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("99acres");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  await page.getByRole("button", { name: "Show URL" }).click();
  await expect(page.getByText("https://api.example.test/webhooks/leads/private")).toBeVisible();
  await page.getByRole("checkbox", { name: /Send a WhatsApp template/ }).check();
  const template = page.getByRole("combobox", { name: "Template for the lead" });
  await expect(template.getByRole("option")).toHaveCount(2);
  await template.selectOption("t1");
  await page.getByRole("combobox", { name: "Variable 2" }).selectOption("city");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  expect(writes.map(({ path, method }) => `${method} ${path}`)).toEqual(["POST /api/v1/lead-sources", "POST /api/v1/lead-sources/s1/url", "PUT /api/v1/lead-sources/s1"]);
  expect(writes[2].body).toMatchObject({ name: "99acres", consent: false, actions: { template: { templateId: "t1", params: ["name", "city"], dailyLimit: 200 }, notify: true } });

  await page.getByRole("button", { name: "All lead sources" }).click();
  await expect(page.getByRole("row", { name: /99acres.*2 5 9 1 1/ })).toBeVisible();
  await page.getByText("Asha").click();
  await expect(page.getByText("Not done: Contact has opted out; cannot send.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
