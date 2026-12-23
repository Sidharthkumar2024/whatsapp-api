import { expect, test, type Page, type Route } from "@playwright/test";

type Role = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR" | null;
type Scope = "PARTNER" | "SELF";
interface PricingRow { planName: string; sortOrder: number; monthlyPaisa: number; quarterlyPaisa: number; yearlyPaisa: number; addLocationMonthlyPaisa: number; addLocationQuarterlyPaisa: number; addLocationYearlyPaisa: number }
const endpoint = "/api/v1/admin/plan-pricing";
const row = (scope: Scope): PricingRow => ({ planName: `Fixture ${scope}`, sortOrder: 0, monthlyPaisa: scope === "PARTNER" ? 25050 : 10075, quarterlyPaisa: 75125, yearlyPaisa: 0, addLocationMonthlyPaisa: 299, addLocationQuarterlyPaisa: 0, addLocationYearlyPaisa: 10001 });
async function fixture(page: Page, baseURL: string, initial: Role = "OWNER", handler?: (route: Route) => Promise<boolean | void>) {
  const origin = new URL(baseURL).origin; let role = initial, version = 1;
  const state = { tables: { PARTNER: [row("PARTNER")], SELF: [row("SELF")] }, failGet: false, failSave: false, reads: [] as string[], writes: [] as Array<{ scope: Scope; plans: PricingRow[] }> };
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: "pricing-operator", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature`;
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token());
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "pricing-operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Fixture operator", email: "operator@example.test" }, features: {} });
    if (path !== endpoint) return ok(path.endsWith("/unread-count") ? { count: 0 } : null);
    const scope = (url.searchParams.get("scope") || "PARTNER") as Scope;
    if (request.method() === "GET") state.reads.push(request.url()); else state.writes.push(request.postDataJSON());
    if (await handler?.(route)) return;
    if (request.method() === "GET") return state.failGet ? route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Planning data unavailable. Retry safely." } } }) : ok(state.tables[scope]);
    if (state.failSave) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Planning save unavailable. Your draft is kept." } } });
    const input = request.postDataJSON() as { scope: Scope; plans: PricingRow[] }; state.tables[input.scope] = input.plans; return ok(input.plans);
  });
  return { state, switchRole: async (next: Role) => { role = next; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
async function open(page: Page) { await page.goto("/plan-pricing"); await page.getByText("Legacy planning defaults", { exact: true }).click(); }

for (const role of ["OWNER", "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR", null] as const) test(`${role ?? "legacy Owner"} planning matrix gates edits while preserving scope reads and published-catalog links`, async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!, role); await open(page); const name = page.getByRole("textbox", { name: "Planning plan name 1", exact: true }); await expect(name).toHaveValue("Fixture PARTNER");
  const writable = role === "OWNER" || role === "FINANCE" || role === null;
  for (const control of [name, page.getByRole("button", { name: "+ Add plan", exact: true }), page.getByRole("button", { name: "Save planning defaults", exact: true })]) if (writable) await expect(control).toBeEnabled(); else await expect(control).toBeDisabled();
  await expect(page.getByRole("link", { name: "Manage customer plans", exact: true })).toHaveAttribute("href", "/billing"); await expect(page.getByRole("link", { name: "Manage partner tiers", exact: true })).toHaveAttribute("href", "/partner-tiers");
  await page.getByRole("button", { name: "Direct customer planning", exact: true }).click(); await expect(name).toHaveValue("Fixture SELF"); expect(state.writes).toEqual([]);
});

test("Finance preserves every fractional planning price on untouched save/reload and adds only the requested row", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!, "FINANCE"); await open(page); await expect(page.getByRole("spinbutton", { name: "Fixture PARTNER Monthly", exact: true })).toHaveValue("250.5"); await page.getByRole("button", { name: "Save planning defaults", exact: true }).click(); await expect(page.getByText("Planning defaults saved. Published prices are unchanged.", { exact: true })).toBeVisible();
  expect(state.writes[0]).toEqual({ scope: "PARTNER", plans: [row("PARTNER")] }); await page.reload(); await page.getByText("Legacy planning defaults", { exact: true }).click(); await expect(page.getByRole("spinbutton", { name: "Fixture PARTNER Monthly", exact: true })).toHaveValue("250.5");
  await page.getByRole("button", { name: "+ Add plan", exact: true }).click(); await page.getByRole("textbox", { name: "Planning plan name 2", exact: true }).fill("Explicit planning row"); await page.getByRole("spinbutton", { name: "Explicit planning row Monthly", exact: true }).fill("12.34"); await page.getByRole("button", { name: "Save planning defaults", exact: true }).click(); await expect(page.getByText("Planning defaults saved. Published prices are unchanged.", { exact: true })).toBeVisible();
  expect(state.writes.at(-1)).toEqual({ scope: "PARTNER", plans: [row("PARTNER"), { planName: "Explicit planning row", sortOrder: 1, monthlyPaisa: 1234, quarterlyPaisa: 0, yearlyPaisa: 0, addLocationMonthlyPaisa: 0, addLocationQuarterlyPaisa: 0, addLocationYearlyPaisa: 0 }] });
  await page.getByRole("button", { name: "Direct customer planning", exact: true }).click(); await expect(page.getByRole("spinbutton", { name: "Fixture SELF Monthly", exact: true })).toHaveValue("100.75"); await page.getByRole("button", { name: "Save planning defaults", exact: true }).click(); await expect(page.getByText("Planning defaults saved. Published prices are unchanged.", { exact: true })).toBeVisible(); expect(state.writes.at(-1)).toEqual({ scope: "SELF", plans: [row("SELF")] });
});

test("a failed planning read cannot enable blank overwrites and explicit retry restores the same scope", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!); state.failGet = true; await open(page); await expect(page.getByText("Planning data unavailable. Retry safely.", { exact: false })).toBeVisible(); await expect(page.getByRole("button", { name: "+ Add plan", exact: true })).toBeDisabled(); await expect(page.getByRole("button", { name: "Save planning defaults", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
  state.failGet = false; await page.getByRole("button", { name: "Retry planning data", exact: true }).click(); await expect(page.getByRole("spinbutton", { name: "Fixture PARTNER Monthly", exact: true })).toHaveValue("250.5"); await expect(page.getByRole("button", { name: "Save planning defaults", exact: true })).toBeEnabled();
});

test("failed planning save retains explicit numeric edits and succeeds only on an intentional retry", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!); await open(page); const amount = page.getByRole("spinbutton", { name: "Fixture PARTNER Monthly", exact: true }); await amount.fill("333.45"); state.failSave = true; const reads = state.reads.length; await page.getByRole("button", { name: "Save planning defaults", exact: true }).click(); await expect(page.getByText("Planning save unavailable. Your draft is kept.", { exact: true })).toBeVisible(); await expect(amount).toHaveValue("333.45"); expect(state.reads).toHaveLength(reads);
  state.failSave = false; await page.getByRole("button", { name: "Save planning defaults", exact: true }).click(); await expect(page.getByText("Planning defaults saved. Published prices are unchanged.", { exact: true })).toBeVisible(); expect(state.writes.at(-1)?.plans[0].monthlyPaisa).toBe(33345);
});

test("a prior Owner planning save cannot reload or show success after an Auditor session replaces it", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const { state, switchRole } = await fixture(page, baseURL!, "OWNER", async route => { if (route.request().method() !== "PUT") return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: [] } }).catch(() => undefined); return true; });
  const response = page.waitForResponse(item => new URL(item.url()).pathname === endpoint && item.request().method() === "PUT"); await open(page); await page.getByRole("button", { name: "Save planning defaults", exact: true }).click(); await expect.poll(() => arrived).toBe(true); await switchRole("AUDITOR"); await expect(page.getByText("Your role can read planning prices. Changes require Owner or Finance.", { exact: true })).toBeVisible(); await page.getByText("Legacy planning defaults", { exact: true }).click(); await expect(page.getByRole("textbox", { name: "Planning plan name 1", exact: true })).toBeDisabled(); const reads = state.reads.length;
  release(); await (await response).finished(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); await expect(page.getByText("Planning defaults saved. Published prices are unchanged.", { exact: true })).toHaveCount(0); expect(state.reads).toHaveLength(reads); expect(state.writes).toHaveLength(1);
});
