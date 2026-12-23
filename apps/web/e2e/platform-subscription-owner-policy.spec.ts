import { expect, test, type Page } from "@playwright/test";

type Role = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR" | null;
async function fixture(page: Page, baseURL: string, initial: Role) {
  const origin = new URL(baseURL).origin;
  let role = initial, version = 1;
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: "operator", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  const state = { writes: [] as unknown[], reads: 0, tenantReads: 0, selectedMissing: false, requestOutsideDirectory: false, activated: false, superseded: false, failedRead: false, failedWrite: false, hold: false, arrived: false, completed: false, release: () => {} };
  const waiting = new Promise<void>(resolve => { state.release = resolve; });
  const plan = { id: "growth", name: "GROWTH", displayName: "Growth", description: null, priceInPaisa: 25050, billingCycle: "monthly", messageQuota: 100, contactLimit: 100, agentLimit: 2, aiCreditsPerMonth: 0, campaignLimit: 5, connectedNumberLimit: 1, chatbotEnabled: true, adsIntegrationEnabled: false, creativeStudioEnabled: false, apiAccessEnabled: false };
  const customer = { id: "customer", name: "Fixture workspace", type: "DIRECT", status: "ACTIVE" };
  const subscriptions: unknown[] = [];
  const requests = [{ id: "request", tenant: customer, user: { id: "requester", name: "Requester", email: "requester@example.test" }, currentPlan: null, requestedPlan: { requestedPlanId: plan.id, requestedDisplayName: plan.displayName, priceInPaisa: plan.priceInPaisa, billingCycle: "monthly" }, createdAt: "2026-12-01T00:00:00Z" }];
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token());
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    const fail = () => route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Billing temporarily unavailable." } } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Operator", email: "operator@example.test" } });
    if (path === "/api/v1/tenants") return ok([customer]);
    if (path === "/api/v1/tenants/c0000000000000000000000007") {
      state.tenantReads++;
      return state.selectedMissing ? route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Selected customer not found." } } }) : ok({ ...customer, id: "c0000000000000000000000007", name: "Selected older customer" });
    }
    if (path === "/api/v1/admin/billing") {
      state.reads++; if (state.failedRead) return fail();
      return ok({ plans: [plan], subscriptions, planRequests: requests.map(request => ({ ...request, tenant: state.requestOutsideDirectory ? { ...customer, id: "c0000000000000000000000007", name: "Selected older customer" } : request.tenant, activationStatus: state.superseded ? "SUPERSEDED" : state.activated ? "ACTIVE" : "REQUESTED", currentPlan: state.activated ? { displayName: plan.displayName } : request.currentPlan })), partnerSummaries: [], metrics: { activeSubscriptions: subscriptions.length, activeMrrInPaisa: 0, directMrrInPaisa: 0, partnerMrrInPaisa: 0, partnerAgencyProfitInPaisa: 0, planCount: 1 } });
    }
    if (path.endsWith("/entitlements")) return ok({ planId: plan.id, entitlements: null, invalid: false, revision: "r1", channels: ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"], connectors: [] });
    if (path === "/api/v1/admin/subscriptions") {
      const body = req.postDataJSON(); state.writes.push(body);
      if (state.hold) { state.arrived = true; await waiting; }
      if (state.failedWrite) return fail();
      subscriptions.push({ id: "subscription", status: body.status, tenant: customer, plan, currentPeriodStart: "2026-12-01T00:00:00Z", currentPeriodEnd: "2027-01-01T00:00:00Z" });
      state.activated = body.status === "ACTIVE"; await ok({ id: "subscription" }); state.completed = true; return;
    }
    return ok(null);
  });
  return { state, switchRole: async (next: Role) => { role = next; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
const assign = (page: Page) => page.locator("form").filter({ has: page.getByRole("heading", { name: "Assign Plan", exact: true }) });

for (const role of ["OWNER", null, "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"] as const) test(`${role ?? "legacy Owner"} sees subscription actions allowed by the effective Owner-only policy`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, role); await page.goto("/billing");
  const button = assign(page).getByRole("button", { name: "Create Subscription", exact: true }), activate = page.getByRole("button", { name: "Activate", exact: true });
  if (!role || role === "OWNER") { await expect(button).toBeEnabled(); await expect(activate).toBeEnabled(); }
  else { await expect(button).toBeDisabled(); await expect(activate).toBeDisabled(); }
  expect(f.state.writes).toEqual([]);
});

test("Owner assigns the exact plan/tenant/status and sees saved data after reload", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/billing");
  await assign(page).getByRole("combobox", { name: "Status", exact: true }).selectOption("PAST_DUE");
  await assign(page).getByRole("button", { name: "Create Subscription", exact: true }).click();
  await expect(page.getByText("Subscription created.", { exact: true })).toBeVisible();
  expect(f.state.writes).toEqual([{ tenantId: "customer", planId: "growth", status: "PAST_DUE" }]);
  await page.reload(); await expect(page.getByRole("cell", { name: "PAST_DUE", exact: true })).toBeVisible();
});

test("Owner activates the selected request without changing catalog prices", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/billing");
  await page.getByRole("button", { name: "Activate", exact: true }).click();
  await expect(page.getByText(/Fixture workspace is now on Growth/)).toBeVisible();
  expect(f.state.writes).toEqual([{ tenantId: "customer", planId: "growth", status: "ACTIVE", planRequestId: "request" }]);
  await expect(page.getByRole("button", { name: "Active", exact: true })).toBeDisabled();
  await page.reload(); await expect(page.getByRole("button", { name: "Active", exact: true })).toBeDisabled();
  await expect(page.getByRole("row").filter({ hasText: "Requester" }).getByRole("cell", { name: "Growth", exact: true })).toBeVisible();
});

test("the assignment shortcut retains a selected customer outside the first directory page", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/billing?tenant=c0000000000000000000000007#assign-plan");
  const form = assign(page); await expect(form.getByRole("combobox", { name: "Tenant", exact: true })).toHaveValue("c0000000000000000000000007");
  await page.getByRole("link", { name: "Assign plan", exact: true }).click();
  await form.getByRole("button", { name: "Create Subscription", exact: true }).click();
  await expect.poll(() => f.state.writes).toEqual([{ tenantId: "c0000000000000000000000007", planId: "growth", status: "ACTIVE" }]); expect(f.state.tenantReads).toBeGreaterThan(0);
});

test("a missing explicitly selected customer never falls back to another assignment", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.state.selectedMissing = true; await page.goto("/billing?tenant=c0000000000000000000000007#assign-plan");
  await expect(page.getByRole("alert").filter({ hasText: "Selected customer not found." })).toHaveText("Selected customer not found.");
  await expect(assign(page).getByRole("button", { name: "Create Subscription", exact: true })).toBeDisabled(); expect(f.state.writes).toEqual([]);
});

test("same-page customer navigation replaces the prior assignment selection", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/billing?tenant=customer#assign-plan");
  await expect(assign(page).getByRole("combobox", { name: "Tenant", exact: true })).toHaveValue("customer");
  await page.evaluate(() => window.history.pushState(null, "", "/billing?tenant=c0000000000000000000000007#assign-plan"));
  await expect(assign(page).getByRole("combobox", { name: "Tenant", exact: true })).toHaveValue("c0000000000000000000000007");
  await assign(page).getByRole("button", { name: "Create Subscription", exact: true }).click();
  expect(f.state.writes).toEqual([{ tenantId: "c0000000000000000000000007", planId: "growth", status: "ACTIVE" }]);
});

test("activating a request outside the directory page retains its visible exact assignment", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.state.requestOutsideDirectory = true; await page.goto("/billing");
  await page.getByRole("button", { name: "Activate", exact: true }).click();
  await expect(page.getByText(/Selected older customer is now on Growth/)).toBeVisible();
  const tenant = assign(page).getByRole("combobox", { name: "Tenant", exact: true });
  await expect(tenant).toHaveValue("c0000000000000000000000007");
  await expect(tenant.locator("option:checked")).toHaveText("Selected older customer");
  expect(f.state.tenantReads).toBeGreaterThan(0);
});

test("activation failure is shown at its request and a superseded request cannot be activated", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.state.failedWrite = true; await page.goto("/billing");
  await page.getByRole("button", { name: "Activate", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Activation failed:" })).toBeVisible();
  f.state.superseded = true; await page.reload(); await expect(page.getByRole("button", { name: "Superseded", exact: true })).toBeDisabled(); expect(f.state.writes).toHaveLength(1);
});

test("failed Billing read blocks blank writes and retry restores the loaded editor", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.state.failedRead = true; await page.goto("/billing");
  await expect(page.getByText("Billing temporarily unavailable.", { exact: true })).toBeVisible();
  await expect(assign(page).getByRole("button", { name: "Create Subscription", exact: true })).toBeDisabled();
  f.state.failedRead = false; await page.getByRole("button", { name: "Retry billing data", exact: true }).click();
  await expect(assign(page).getByRole("button", { name: "Create Subscription", exact: true })).toBeEnabled(); expect(f.state.writes).toEqual([]);
});

test("failed assignment keeps the selected status for an explicit retry", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.state.failedWrite = true; await page.goto("/billing");
  const form = assign(page); await form.getByRole("combobox", { name: "Status", exact: true }).selectOption("PAST_DUE");
  await form.getByRole("button", { name: "Create Subscription", exact: true }).click();
  await expect(page.getByText("Billing temporarily unavailable.", { exact: true })).toBeVisible();
  await expect(form.getByRole("combobox", { name: "Status", exact: true })).toHaveValue("PAST_DUE");
  f.state.failedWrite = false; await form.getByRole("button", { name: "Create Subscription", exact: true }).click();
  await expect(page.getByText("Subscription created.", { exact: true })).toBeVisible();
  expect(f.state.writes).toEqual([{ tenantId: "customer", planId: "growth", status: "PAST_DUE" }, { tenantId: "customer", planId: "growth", status: "PAST_DUE" }]);
});

test("late Owner activation cannot restore feedback or follow-up reads after Finance replaces the account", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.state.hold = true; await page.goto("/billing");
  await page.getByRole("button", { name: "Activate", exact: true }).click(); await expect.poll(() => f.state.arrived).toBe(true);
  await f.switchRole("FINANCE"); await expect(assign(page).getByRole("button", { name: "Create Subscription", exact: true })).toBeDisabled();
  await expect(assign(page).getByRole("combobox", { name: "Tenant", exact: true })).toHaveValue("customer");
  const reads = f.state.reads; f.state.release(); await expect.poll(() => f.state.completed).toBe(true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText(/Fixture workspace is now on Growth/)).toHaveCount(0); expect(f.state.reads).toBe(reads);
});
