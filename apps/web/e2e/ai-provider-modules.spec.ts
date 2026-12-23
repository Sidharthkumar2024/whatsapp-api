import { expect, test, type Page } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";

async function fixture(page: Page, baseURL: string, role = "BUSINESS_ADMIN") {
  const origin = new URL(baseURL).origin;
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  let provider = { id: "provider-one", provider: "OPENAI", kind: "TEXT", label: "Fixture provider", defaultModel: "gpt-4o-mini", baseUrl: null, priority: 100, isDefault: true, status: "ACTIVE", hasKey: true, modules: ["AI_AGENTS"] };
  const reads: string[] = [];
  await page.addInitScript(() => { localStorage.setItem("nx_access", "module-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PATCH, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "GET") reads.push(url.pathname);
    else writes.push({ path: url.pathname, body: request.postDataJSON() });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "account", role, name: "Fixture owner", email: "owner@example.test" }, features: { aiStudio: true } });
    if (url.pathname === "/api/v1/ai-providers") return ok([provider]);
    if (url.pathname === "/api/v1/ai-providers/provider-one" && request.method() === "PATCH") { provider = { ...provider, ...request.postDataJSON() }; return ok(provider); }
    if (url.pathname === "/api/v1/ai-providers/provider-one/test") return ok({ ok: true, message: "Fixture accepted" });
    if (url.pathname === "/api/v1/ai-providers/usage") return ok({ totalEvents: 0, totalCostCents: 0, byModel: [] });
    if (url.pathname === "/api/v1/ai-providers/activity") return ok([]);
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });
  return { writes, reads };
}

test("customer module choices persist only after an explicit save and retain the current provider UI", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ai-providers");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "OpenAI", exact: true });
  await expect(dialog.getByRole("checkbox", { name: "AI Agents", exact: true })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Voice Preview", exact: true })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: "Voice Preview", exact: true }).check();
  expect(writes).toHaveLength(0);
  await dialog.getByRole("button", { name: "Save & test", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(writes.map(write => write.path)).toEqual(["/api/v1/ai-providers/provider-one", "/api/v1/ai-providers/provider-one/test"]);
  expect(writes[0].body).toMatchObject({ modules: ["AI_AGENTS", "VOICE_PREVIEW"] });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Voice Preview", exact: true })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a browser account change clears the provider key draft and prevents submission", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!);
  const replacement = await holdReplacementAccount(page, baseURL!);
  await page.goto("/ai-providers");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "OpenAI", exact: true });
  await dialog.getByLabel("API key", { exact: true }).fill("private-local-fixture-key");
  await page.evaluate(token => { localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, replacement.token);
  await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("API key", { exact: true })).toHaveCount(0);
  expect(replacement.state.resourceRequests).toEqual([]);
  expect(writes).toHaveLength(0);
});

test("an Agent cannot load provider keys or module editors", async ({ page, baseURL }) => {
  const { reads, writes } = await fixture(page, baseURL!, "AGENT");
  await page.goto("/ai-providers");
  await expect(page.getByRole("status").filter({ hasText: "AI provider setup requires permission" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  expect(reads.filter(path => path.startsWith("/api/v1/ai-providers"))).toHaveLength(0);
  expect(writes).toHaveLength(0);
});
