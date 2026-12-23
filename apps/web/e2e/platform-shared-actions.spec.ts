import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
type PlatformRole = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR" | null;
async function fixture(page: Page, baseURL: string, initialRole: PlatformRole, options: { accountRole?: string; tenantType?: string; permissions?: string[]; handle?: (route: Route, path: string) => Promise<boolean | void> } = {}) {
  const origin = new URL(baseURL).origin, writes: Array<{ method: string; path: string }> = [], reads: string[] = [];
  let platformRole = initialRole, version = 1;
  const role = options.accountRole ?? "SUPER_ADMIN";
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: "operator", tenantId: "platform", role, authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  await page.addInitScript(access => { localStorage.setItem("nx_access", access); localStorage.setItem("nx-theme", "dark"); }, token());
  let provider = { id: "provider-one", provider: "OPENAI", kind: "TEXT", label: "Fixture provider", defaultModel: "fixture-model", baseUrl: null, priority: 100, isDefault: false, status: "ACTIVE", hasKey: true, modules: ["AI_AGENTS"] };
  const secret = { id: "secret-one", scope: "PLATFORM", provider: "OPENAI", label: "Fixture secret", last4: "DEMO", status: "ACTIVE", lastTestedAt: null, lastTestOk: null };
  let domain = { id: "domain-one", tenantId: "customer", tenant: { id: "customer", name: "Fixture customer", type: "BUSINESS" }, domain: "customer.example.test", portalType: "CUSTOMER", status: "PENDING_DNS", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", isPrimary: false, lastCheckedAt: null, lastError: null, records: [{ type: "CNAME", host: "app", value: "portal.example.test", purpose: "Customer portal" }], createdAt: "2026-12-04T00:00:00Z" };
  const tenant = { id: "customer", name: "Fixture customer", type: options.tenantType ?? "BUSINESS", status: "ACTIVE", customerScope: "direct", partnerModel: null, partnerMarginEnabled: false, domain: null, logoUrl: null, brandColors: null, customCss: null, messageQuotaPerMonth: 1000000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 1000, createdAt: "2026-12-04T00:00:00Z", _count: { users: 1, contacts: 0, campaigns: 0, conversations: 0 }, subscriptions: [] };
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (req.method() === "GET") reads.push(path);
    if (req.method() !== "GET") writes.push({ method: req.method(), path });
    if (await options.handle?.(route, path)) return;
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "platform", role, platformRole, partnerRole: "OWNER", name: "Fixture operator", email: "operator@example.test" }, access: options.permissions ? { permissions: options.permissions } : null, features: { aiStudio: true } });
    if (path === "/api/v1/ai-providers") return ok([provider]);
    if (path === "/api/v1/ai-providers/provider-one" && req.method() === "PATCH") { provider = { ...provider, ...req.postDataJSON() }; return ok(provider); }
    if (path.endsWith("/test")) return ok({ ok: true, message: "Fixture test accepted" });
    if (path === "/api/v1/ai-providers/usage") return ok({ totalEvents: 0, totalCostCents: 0, byModel: [] });
    if (path.endsWith("/activity")) return ok([]);
    if (path === "/api/v1/secret-vault") return ok([secret]);
    if (path.endsWith("/reveal")) return ok({ value: "dummy-local-reveal-only" });
    if (path.endsWith("/rotate")) return ok(secret);
    if (path === "/api/v1/domains") return ok([domain]);
    if (path === "/api/v1/domains/domain-one/check") return ok(domain);
    if (path === "/api/v1/domains/domain-one" && req.method() === "PATCH") { domain = { ...domain, ...req.postDataJSON() }; return ok(domain); }
    if (path === "/api/v1/tenants") return ok([tenant]);
    if (path === "/api/v1/tenants/customer") return ok(tenant);
    if (path === "/api/v1/admin/features/registry") return ok([{ key: "aiStudio", label: "AI Studio" }]);
    if (path === "/api/v1/admin/tenants/customer/features") return ok({ features: { aiStudio: true } });
    if (path === "/api/v1/admin/tenants/customer/templates") return ok({ templates: [] });
    if (path === "/api/v1/admin/credit-lines") return ok([]);
    if (path === "/api/v1/tenants/customer/whatsapp-connection") return ok({ connected: true, phoneNumber: null, status: "CONNECTED", revision: "fixture", canReset: platformRole === "OWNER" || platformRole === "OPERATIONS" });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this controlled fixture" } } });
  });
  return { writes, reads, switchRole: async (next: PlatformRole) => { platformRole = next; version += 1; await page.evaluate(access => { localStorage.setItem("nx_access", access); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}

for (const row of [
  { role: "OWNER", edit: true, finance: true, support: true, owner: true },
  { role: "OPERATIONS", edit: true, finance: false, support: true, owner: false },
  { role: "FINANCE", edit: false, finance: true, support: false, owner: false },
  { role: "SUPPORT", edit: false, finance: false, support: true, owner: false },
  { role: "AUDITOR", edit: false, finance: false, support: false, owner: false },
] as const) test(`${row.role} action groups match provider, vault, DNS, tenant and creation policies`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, row.role);
  await page.goto("/ai-providers");
  const provider = page.getByRole("row").filter({ hasText: "Fixture provider" }); await expect(provider).toBeVisible();
  for (const name of ["Edit", "Test", "Set default", "Delete"]) await expect(provider.getByRole("button", { name, exact: true })).toHaveCount(row.edit ? 1 : 0);
  await provider.getByRole("button", { name: "Activity", exact: true }).click();
  await page.goto("/secret-vault"); await expect(page.getByText("Fixture secret", { exact: true })).toBeVisible();
  for (const name of ["Store secret", "Test", "Rotate", "Delete"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(row.edit ? 1 : 0);
  await expect(page.getByRole("button", { name: "Reveal", exact: true })).toHaveCount(row.owner ? 1 : 0);
  if (row.role === "AUDITOR" && process.env.NEXAFLOW_UI_CAPTURE_DIR) { mkdirSync(process.env.NEXAFLOW_UI_CAPTURE_DIR, { recursive: true }); await page.screenshot({ path: join(process.env.NEXAFLOW_UI_CAPTURE_DIR, "super-admin-auditor-read-only-vault.png"), fullPage: true }); }
  await page.goto("/domains"); await expect(page.getByText("customer.example.test", { exact: true })).toBeVisible();
  const generate = page.getByRole("button", { name: "Generate DNS records", exact: true });
  if (row.edit) await expect(generate).toBeEnabled(); else await expect(generate).toBeDisabled();
  for (const name of ["Verify DNS", "Make primary", "Mark live", "Remove"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(row.edit ? 1 : 0);
  await page.goto("/tenants/customer"); await expect(page.getByRole("heading", { name: "Fixture customer", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(row.edit ? 1 : 0);
  const flag = page.getByRole("checkbox", { name: /AI Studio/ }); if (row.owner) await expect(flag).toBeEnabled(); else await expect(flag).toBeDisabled();
  const limit = page.getByLabel(/Limit \(credits\)/i); if (row.finance) { await expect(limit).toBeEnabled(); await limit.fill("50"); await expect(page.getByRole("button", { name: "Open credit line", exact: true })).toBeEnabled(); } else await expect(limit).toBeDisabled();
  const pin = page.getByRole("button", { name: "Open with customer PIN", exact: true }); await expect(pin).toHaveCount(row.support ? 1 : 0);
  if (row.support) { await pin.click(); await expect(page.getByRole("dialog", { name: "Open Fixture customer", exact: true })).toBeVisible(); await page.getByRole("button", { name: "Close customer access dialog", exact: true }).click(); }
  await page.getByRole("button", { name: "WhatsApp connection", exact: true }).click(); await expect(page.getByRole("dialog")).toBeVisible();
  await page.goto("/tenants/new"); await expect(page.getByRole("button", { name: "Create tenant", exact: true })).toHaveCount(row.edit ? 1 : 0);
  expect(state.writes).toEqual([]);
});

for (const role of ["OWNER", "FINANCE", "OPERATIONS", null] as const) test(`${role ?? "legacy Owner"} customer plan assignment shortcut keeps Owner-only access`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, role); await page.goto("/tenants/customer");
  await expect(page.getByRole("heading", { name: "Fixture customer", exact: true })).toBeVisible();
  const link = page.getByRole("link", { name: "Assign/change plan", exact: true });
  if (role === "OWNER" || role === null) await expect(link).toHaveAttribute("href", "/billing?tenant=customer#assign-plan");
  else await expect(link).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

for (const role of ["OWNER", "OPERATIONS"] as const) test(`${role} explicitly saves/tests provider config and verifies DNS`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, role); await page.goto("/ai-providers");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "OpenAI", exact: true }); await expect(dialog.getByLabel("API key", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Save & test", exact: true }).click(); await expect(dialog).not.toBeVisible();
  await page.goto("/domains"); await page.getByRole("button", { name: "Verify DNS", exact: true }).click(); await expect(page.getByText("DNS verification checked.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Make primary", exact: true }).click(); await expect(page.getByRole("button", { name: "Make primary", exact: true })).toHaveCount(0);
  expect(state.writes.map(write => write.path)).toEqual(["/api/v1/ai-providers/provider-one", "/api/v1/ai-providers/provider-one/test", "/api/v1/domains/domain-one/check", "/api/v1/domains/domain-one"]);
});

test("a late owner reveal cannot display plaintext after role downgrade", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; }); const dialogs: string[] = [];
  const state = await fixture(page, baseURL!, "OWNER", { handle: async (route, path) => { if (!path.endsWith("/reveal")) return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { value: "late-dummy-value" } } }).catch(() => undefined); return true; } });
  page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
  const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/reveal"));
  await page.goto("/secret-vault"); await page.getByRole("button", { name: "Reveal", exact: true }).click(); await expect.poll(() => arrived).toBe(true);
  await state.switchRole("AUDITOR"); await expect(page.getByRole("button", { name: "Reveal", exact: true })).toHaveCount(0); release(); await (await lateResponse).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText("Fixture secret", { exact: true })).toBeVisible(); expect(dialogs.some(message => message.includes("late-dummy-value"))).toBe(false); expect(state.writes).toHaveLength(1);
});

test("role downgrade closes a provider-key draft before another test or save", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "OWNER"); await page.goto("/ai-providers"); await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "OpenAI", exact: true }); await dialog.getByLabel("API key", { exact: true }).fill("dummy-local-draft-only");
  await state.switchRole("SUPPORT"); await expect(dialog).toHaveCount(0); await expect(page.getByLabel("API key", { exact: true })).toHaveCount(0); await expect(page.getByRole("button", { name: "Test", exact: true })).toHaveCount(0); expect(state.writes).toEqual([]);
});

test("late DNS verification feedback is discarded after a role downgrade", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, "OPERATIONS", { handle: async (route, path) => { if (!path.endsWith("/domain-one/check")) return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: {} } }).catch(() => undefined); return true; } });
  const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/domain-one/check"));
  await page.goto("/domains"); await page.getByRole("button", { name: "Verify DNS", exact: true }).click(); await expect.poll(() => arrived).toBe(true);
  await state.switchRole("AUDITOR"); await expect(page.getByRole("button", { name: "Verify DNS", exact: true })).toHaveCount(0); release(); await (await lateResponse).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText("DNS verification checked.", { exact: true })).toHaveCount(0); expect(state.writes).toHaveLength(1);
});

test("support PIN is not offered for DIRECT targets", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "SUPPORT", { tenantType: "DIRECT" }); await page.goto("/tenants/customer"); await expect(page.getByRole("heading", { name: "Fixture customer", exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "Open with customer PIN", exact: true })).toHaveCount(0);
});

for (const accountRole of ["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN"]) test(`${accountRole} vault permissions retain normal actions without platform role restrictions`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, null, { accountRole }); await page.goto("/secret-vault"); await expect(page.getByRole("button", { name: "Store secret", exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "Reveal", exact: true })).toBeVisible(); expect(state.writes).toEqual([]);
});


test("trimmed workspace permissions prevent vault reads and actions", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, null, { accountRole: "BUSINESS_ADMIN", permissions: [] });
  await page.goto("/secret-vault"); await expect(page.getByRole("status").filter({ hasText: "Secret vault requires permission" })).toBeVisible();
  expect(state.reads.filter(path => path.startsWith("/api/v1/secret-vault"))).toEqual([]); expect(state.writes).toEqual([]);
});

test("late provider test feedback is discarded after role downgrade", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, "OPERATIONS", { handle: async (route, path) => {
    if (!path.endsWith("/provider-one/test")) return false;
    arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { ok: true, message: "Late protected provider feedback" } } }).catch(() => undefined); return true;
  } });
  const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/provider-one/test"));
  await page.goto("/ai-providers"); await page.getByRole("button", { name: "Test", exact: true }).click(); await expect.poll(() => arrived).toBe(true);
  await state.switchRole("AUDITOR"); await expect(page.getByRole("button", { name: "Test", exact: true })).toHaveCount(0); release(); await (await lateResponse).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText("OK: Late protected provider feedback", { exact: true })).toHaveCount(0); expect(state.writes).toHaveLength(1);
});
