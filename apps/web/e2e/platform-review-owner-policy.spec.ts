import { expect, test, type Page, type Route } from "@playwright/test";
type Role = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR" | null;
async function fixture(page: Page, baseURL: string, initial: Role, handle?: (route: Route, path: string) => Promise<boolean>) {
  const origin = new URL(baseURL).origin, writes: Array<{ path: string; body: any }> = [], failures = new Set<string>();
  let role = initial, version = 1, status = "PENDING", earningStatus = "ACCRUED";
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: "operator", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token());
  const application = () => ({ id: "application", name: "Fixture applicant", email: "applicant@example.test", phone: "+12025550101", company: "Fixture agency", city: null, website: null, tierCode: null, expectedCustomers: 3, message: "Local controlled fixture", status, reviewNote: null, reviewedAt: null, partnerTenantId: null, createdAt: "2026-12-04T10:00:00Z" });
  const referrer = () => ({ tenantId: "referrer", name: "Fixture referrer", status: "ACTIVE", referred: 1, totals: { INR: { accrued: earningStatus === "ACCRUED" ? 10000 : 0, paid: earningStatus === "PAID" ? 10000 : 0, void: earningStatus === "VOID" ? 10000 : 0 } } });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (req.method() !== "GET") writes.push({ path, body: req.postDataJSON() });
    if (handle && await handle(route, path)) return;
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Operator", email: "operator@example.test" } });
    if (failures.has(path)) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Review data unavailable; retry." } } });
    if (path === "/api/v1/admin/partner-applications") return ok({ applications: (url.searchParams.get("status") ?? "PENDING") === status ? [application()] : [], counts: { PENDING: status === "PENDING" ? 1 : 0, APPROVED: status === "APPROVED" ? 1 : 0, REJECTED: status === "REJECTED" ? 1 : 0 } });
    if (path === "/api/v1/admin/partner-tiers") return ok({ tiers: [] });
    if (path.endsWith("/application/approve")) { status = "APPROVED"; return ok({ partnerTenantId: "partner", ownerEmail: "applicant@example.test", inviteUrl: "https://example.test/fixture-invite", emailed: true }); }
    if (path.endsWith("/application/reject")) { status = "REJECTED"; return ok({ id: "application" }); }
    if (path === "/api/v1/admin/customer-referrals") return ok([referrer()]);
    if (path === "/api/v1/admin/customer-referrals/referrer/earnings") return ok([{ id: "earning", referredTenantId: "customer", amount: 100000, currency: "INR", commissionPercent: 10, commissionAmount: 10000, status: earningStatus, payoutMethod: earningStatus === "PAID" ? "BANK" : null, payoutRef: null, paidAt: null, voidReason: null, createdAt: "2026-12-04T10:00:00Z" }]);
    if (path.endsWith("/referrer/pay")) { earningStatus = "PAID"; return ok({ paid: 1, total: 10000 }); }
    if (path.endsWith("/earning/void")) { earningStatus = "VOID"; return ok({ id: "earning" }); }
    return ok(null);
  });
  return { writes, fail: (path: string, on = true) => on ? failures.add(path) : failures.delete(path), switchRole: async (next: Role) => { role = next; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
for (const role of ["OWNER", null, "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"] as const) test(`${role ?? "legacy Owner"} gets exact Owner-only application and referral controls`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, role), owner = role === null || role === "OWNER";
  await page.goto("/partner-applications"); await expect(page.getByText("Fixture agency", { exact: true })).toBeVisible();
  for (const control of [page.getByRole("button", { name: "Approve", exact: true }), page.getByRole("button", { name: "Reject", exact: true }), page.getByRole("combobox", { name: "WhatsApp setup", exact: true }), page.getByRole("textbox", { name: "Note (internal)", exact: true })]) {
    if (owner) await expect(control).toBeEnabled(); else await expect(control).toBeDisabled();
  }
  await expect(page.getByRole("tab", { name: /^Approved/ })).toBeEnabled();
  await page.goto("/customer-referrals"); await page.getByRole("button", { name: "Open", exact: true }).click();
  const credit = page.getByRole("button", { name: "Pay as wallet credit", exact: true }), cancel = page.getByRole("button", { name: "Cancel", exact: true });
  if (owner) { await expect(credit).toBeEnabled(); await expect(cancel).toBeEnabled(); } else { await expect(credit).toBeDisabled(); await expect(cancel).toBeDisabled(); }
  await expect(page.getByRole("button", { name: "Refresh earnings", exact: true })).toBeEnabled(); expect(f.writes).toEqual([]);
});
for (const operation of ["approve", "reject"] as const) test(`Owner explicitly ${operation}s one synthetic application`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/partner-applications");
  await page.getByRole("textbox", { name: "Note (internal)", exact: true }).fill("Reviewed fixture");
  if (operation === "reject") page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: operation === "approve" ? "Approve" : "Reject", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1); expect(f.writes[0]).toEqual({ path: `/api/v1/admin/partner-applications/application/${operation}`, body: operation === "approve" ? { tierCode: null, partnerModel: "RESELLER", note: "Reviewed fixture" } : { note: "Reviewed fixture" } });
});
for (const operation of ["WALLET_CREDIT", "BANK", "VOID"] as const) test(`Owner explicitly records synthetic referral ${operation}`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/customer-referrals"); await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pay as wallet credit", exact: true })).toBeEnabled();
  if (operation === "BANK") await page.getByPlaceholder("Bank transfer reference", { exact: true }).fill("fixture-bank-ref");
  page.once("dialog", dialog => operation === "VOID" ? dialog.accept("Fixture refund") : dialog.accept());
  await page.getByRole("button", { name: operation === "VOID" ? "Cancel" : operation === "BANK" ? "Mark paid by bank" : "Pay as wallet credit", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toEqual(operation === "VOID" ? { path: "/api/v1/admin/customer-referrals/earnings/earning/void", body: { reason: "Fixture refund" } } : { path: "/api/v1/admin/customer-referrals/referrer/pay", body: { currency: "INR", method: operation, ...(operation === "BANK" && { payoutRef: "fixture-bank-ref" }) } });
  await expect(page.getByRole("button", { name: "Pay as wallet credit", exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: operation === "VOID" ? /^Cancelled/ : /^Paid/ })).toBeVisible();
});
test("application refresh failure blocks review until the latest read succeeds", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/partner-applications"); await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeEnabled();
  f.fail("/api/v1/admin/partner-applications"); await page.getByRole("button", { name: "Refresh applications", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Review data unavailable" })).toBeVisible(); await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  f.fail("/api/v1/admin/partner-applications", false); await page.getByRole("button", { name: "Refresh applications", exact: true }).click(); await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeEnabled(); expect(f.writes).toEqual([]);
});
test("failed referral earnings read keeps payout and cancellation disabled until retry", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); f.fail("/api/v1/admin/customer-referrals/referrer/earnings"); await page.goto("/customer-referrals"); await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Review data unavailable" })).toBeVisible(); await expect(page.getByRole("button", { name: "Pay as wallet credit", exact: true })).toBeDisabled();
  f.fail("/api/v1/admin/customer-referrals/referrer/earnings", false); await page.getByRole("button", { name: "Refresh earnings", exact: true }).click(); await expect(page.getByRole("button", { name: "Pay as wallet credit", exact: true })).toBeEnabled(); expect(f.writes).toEqual([]);
});
test("failed referral list refresh blocks a previously opened payout", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/customer-referrals"); await page.getByRole("button", { name: "Open", exact: true }).click(); await expect(page.getByRole("button", { name: "Pay as wallet credit", exact: true })).toBeEnabled();
  f.fail("/api/v1/admin/customer-referrals"); await page.getByRole("button", { name: "Refresh referrers", exact: true }).click(); await expect(page.getByRole("alert").filter({ hasText: "Review data unavailable" })).toBeVisible(); await expect(page.getByRole("button", { name: "Pay as wallet credit", exact: true })).toBeDisabled(); expect(f.writes).toEqual([]);
});
for (const target of ["approval", "payout"] as const) test(`late Owner ${target} result cannot reappear after Finance replaces the session`, async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const pending = new Promise<void>(resolve => { release = resolve; });
  const f = await fixture(page, baseURL!, "OWNER", async (route, path) => {
    if (!path.endsWith(target === "approval" ? "/application/approve" : "/referrer/pay")) return false;
    arrived = true; await pending; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: target === "approval" ? { partnerTenantId: "partner", ownerEmail: "late-invite-only@example.test", inviteUrl: "https://example.test/late-invite-only", emailed: false } : { paid: 1, total: 99999 } } }).catch(() => undefined); return true;
  });
  if (target === "approval") { await page.goto("/partner-applications"); await page.getByRole("button", { name: "Approve", exact: true }).click(); }
  else { await page.goto("/customer-referrals"); await page.getByRole("button", { name: "Open", exact: true }).click(); page.once("dialog", dialog => dialog.accept()); await page.getByRole("button", { name: "Pay as wallet credit", exact: true }).click(); }
  await expect.poll(() => arrived).toBe(true); await f.switchRole("FINANCE"); await expect(page.getByRole("status").filter({ hasText: "Only a platform owner" })).toBeVisible(); release(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText(/late-invite-only|Paid 1 earning/)).toHaveCount(0); expect(f.writes).toHaveLength(1);
});
test("an existing synthetic invite result is removed when the Owner session changes", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, "OWNER"); await page.goto("/partner-applications");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("https://example.test/fixture-invite", { exact: true })).toBeVisible();
  await f.switchRole("FINANCE"); await expect(page.getByText("https://example.test/fixture-invite", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy", exact: true })).toHaveCount(0); expect(f.writes).toHaveLength(1);
});
