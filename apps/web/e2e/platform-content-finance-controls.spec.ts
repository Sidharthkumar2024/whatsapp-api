import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Role = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR";
type Row = { id: string; [key: string]: unknown };
type Write = { path: string; method: string; body: Record<string, unknown> };
const paths = { recharge: "/api/v1/admin/recharge-requests", currency: "/api/v1/admin/currency-rates", prompts: "/api/v1/admin/ai-prompts", categories: "/api/v1/admin/ai-template-categories", cms: "/api/v1/admin/cms", starters: "/api/v1/admin/template-starters", commissions: "/api/v1/partner-commissions" };
function savedSettlement(): Row { return { id: "settlement-one", partnerTenantId: "partner-one", partnerName: "Fixture partner", periodStart: "2026-11-01T00:00:00Z", periodEnd: "2026-11-30T23:59:59.999Z", currency: "INR", grossAmount: 10000, withholdingRate: 10, taxWithheldAmount: 1000, netAmount: 9000, commissionCount: 1, status: "DRAFT", payoutProvider: "MANUAL", payoutRef: null, paidAmount: null, discrepancyAmount: null, taxDocumentNumber: "FIX-1", reconciliationNote: null, createdAt: "2026-12-04T00:00:00Z" }; }
async function fixture(page: Page, baseURL: string, initialRole: Role = "OWNER", handler?: (route: Route, path: string) => Promise<boolean | void>) {
  const origin = new URL(baseURL).origin;
  let role = initialRole, version = 1;
  const state = { writes: [] as Write[], reads: [] as string[], fail: new Set<string>(), tables: {
    [paths.recharge]: [{ id: "recharge-one", tenantId: "fixture-customer", amount: 125000, currency: "INR", status: "PENDING", proofUrl: null, reference: "FIXTURE-REF", customerNote: "Fixture bank transfer", adminNotes: null, createdAt: "2026-12-04T00:00:00Z", approvedAt: null, rejectedAt: null, ledgerTransactionId: null }],
    [paths.currency]: [{ id: "fx-one", baseCurrency: "USD", quoteCurrency: "INR", rateMicros: "83000000", source: "manual", notes: "Fixture FX rate", isActive: true, effectiveFrom: "2026-12-01T00:00:00Z", effectiveTo: null, createdAt: "2026-12-01T00:00:00Z" }],
    [paths.prompts]: [{ id: "prompt-one", key: "fixture.prompt", name: "Fixture prompt", description: null, category: "Support", template: "Hello {{name}}", variables: ["name"], model: null, isActive: true, version: 1 }],
    [paths.categories]: [{ id: "category-one", key: "support", name: "Support", icon: null, description: "Fixture category", enabled: true, sortOrder: 1 }],
    [paths.cms]: [{ id: "content-one", type: "PAGE", slug: "fixture-page", locale: "en", title: "Fixture content", excerpt: "Fixture excerpt", body: "Fixture page body", metaTitle: null, metaDescription: null, status: "DRAFT", sortOrder: 0 }],
    [paths.starters]: [{ id: "starter-one", title: "Fixture starter", name: "fixture_starter", category: "UTILITY", language: "en_US", industry: "general", body: "Hello {{1}}", samples: { "1": "Customer" }, footer: "Fixture footer", quickReplies: ["Thanks"], authentication: null, published: false }],
    [`${paths.commissions}/partners`]: [{ id: "partner-one", partnerTenantId: "partner-one", name: "Fixture partner", commissionPercent: 5, accruedAmount: 10000, reservedAmount: 0, paidAmount: 0, currency: "INR", taxProfileStatus: "PENDING", withholdingRate: 10 }],
    [`${paths.commissions}/settlements`]: [],
  } as Record<string, Row[]> };
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: "content-owner", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature`;
  await page.addInitScript(value => { localStorage.setItem("nx_access", value); localStorage.setItem("nx-theme", "dark"); }, token());
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (method === "GET") state.reads.push(`${path}${url.search}`); else state.writes.push({ method, path, body: request.postData() ? request.postDataJSON() : {} });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (await handler?.(route, path)) return;
    if (state.fail.has(`${method} ${path}`)) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Temporary fixture failure. Your draft is kept." } } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "content-owner", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Fixture operator", email: "operator@example.test" }, features: {} });
    if (path.startsWith(paths.commissions)) {
      if (method === "GET" && path.endsWith("/tax-document")) return ok({ taxDocumentNumber: "FIX-1", taxDocument: { settlementId: "settlement-one", synthetic: true } });
      if (method === "GET") return ok(state.tables[path] ?? []);
      const body = request.postDataJSON() as Record<string, unknown>, partner = state.tables[`${paths.commissions}/partners`][0], settlements = state.tables[`${paths.commissions}/settlements`];
      if (path.endsWith("/rate")) partner.commissionPercent = body.percent;
      else if (path.includes("/tax-profile/")) { partner.taxProfileStatus = body.status; partner.withholdingRate = body.withholdingRate; }
      else if (path.endsWith("/generate")) settlements.push({ id: "settlement-one", partnerTenantId: "partner-one", partnerName: "Fixture partner", periodStart: body.periodStart, periodEnd: body.periodEnd, currency: body.currency, grossAmount: 10000, withholdingRate: 10, taxWithheldAmount: 1000, netAmount: 9000, commissionCount: 1, status: "DRAFT", payoutProvider: "MANUAL", payoutRef: null, paidAmount: null, discrepancyAmount: null, taxDocumentNumber: "FIX-1", reconciliationNote: null, createdAt: "2026-12-04T00:00:00Z" });
      else { const row = settlements.find(item => path.includes(`/settlements/${item.id}/`)); const action = path.split("/").at(-1); if (row) { row.status = ({ approve: "APPROVED", dispatch: "PROCESSING", paid: "PAID", reconcile: "RECONCILED", cancel: "CANCELLED" } as Record<string, string>)[action!] ?? row.status; Object.assign(row, body); } }
      return ok({});
    }
    const base = Object.values(paths).find(value => value !== paths.commissions && (path === value || path.startsWith(`${value}/`)));
    if (!base) return path.endsWith("/unread-count") ? ok({ count: 0 }) : ok(null);
    let rows = state.tables[base];
    if (method === "GET") { if (base === paths.recharge && url.searchParams.get("status")) rows = rows.filter(row => row.status === url.searchParams.get("status")); if (base === paths.cms && url.searchParams.get("type")) rows = rows.filter(row => row.type === url.searchParams.get("type")); return ok(rows); }
    const body = request.postData() ? request.postDataJSON() as Record<string, unknown> : {};
    const id = path.slice(base.length + 1).split("/")[0], row = rows.find(item => item.id === id);
    if (method === "DELETE") { state.tables[base] = rows.filter(item => item.id !== id); return ok({}); }
    if (base === paths.recharge && row) { row.status = path.endsWith("/approve") ? "APPROVED" : "REJECTED"; row.adminNotes = body.adminNotes ?? null; return ok(row); }
    if (base === paths.currency && row && path.endsWith("/deactivate")) { row.isActive = false; return ok(row); }
    if (base === paths.prompts && row && path.endsWith("/preview")) { const variables = body.variables as Record<string, string>; const missing: string[] = []; return ok({ text: String(row.template).replace(/\{\{(\w+)\}\}/g, (_, key: string) => variables[key] ?? (missing.push(key), `{{${key}}}`)), missing }); }
    if (row) { Object.assign(row, body); if (base === paths.prompts) row.version = Number(row.version) + 1; return ok(row); }
    const created: Row = { id: `${base.split("/").at(-1)}-created`, ...body };
    if (base === paths.currency) Object.assign(created, { rateMicros: String(body.rateMicros), isActive: true, effectiveFrom: body.effectiveFrom ?? "2026-12-04T00:00:00Z", effectiveTo: body.effectiveTo ?? null, createdAt: "2026-12-04T00:00:00Z" });
    if (base === paths.prompts) Object.assign(created, { variables: [], isActive: true, version: 1, description: null, category: body.category ?? null, model: body.model ?? null });
    if (base === paths.categories) Object.assign(created, { key: String(body.name).toLowerCase().replaceAll(" ", "_"), sortOrder: 2 });
    if (base === paths.cms) Object.assign(created, { slug: body.slug ?? "new-content", locale: body.locale ?? "en", status: "DRAFT", excerpt: body.excerpt ?? null, body: body.body ?? null, metaTitle: body.metaTitle ?? null, metaDescription: body.metaDescription ?? null });
    rows.push(created); return ok(created);
  });
  return { ...state, switchRole: async (next: Role) => { role = next; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}
const message = (page: Page, text: string) => page.getByText(text, { exact: true });
const namedRow = (page: Page, text: string) => page.getByRole("row").filter({ hasText: text });
async function capture(page: Page, name: string) { const directory = process.env.NEXAFLOW_UI_CAPTURE_DIR; if (directory) { mkdirSync(directory, { recursive: true }); await page.screenshot({ path: join(directory, name), fullPage: true }); } }

for (const role of ["OWNER", "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"] as const) test(`${role} retains reads and only its finance/content mutation controls across seven pages`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, role), finance = role === "OWNER" || role === "FINANCE", content = role === "OWNER" || role === "OPERATIONS";
  await page.goto("/recharge-requests"); await expect(message(page, "FIXTURE-REF")).toBeVisible(); await expect(page.getByRole("button", { name: "Approve & credit", exact: true })).toHaveCount(finance ? 1 : 0);
  await page.goto("/currency-rates"); const add = page.getByRole("button", { name: "Add rate", exact: true }); if (finance) await expect(add).toBeEnabled(); else await expect(add).toBeDisabled();
  await page.goto("/ai-prompts"); const create = page.getByRole("button", { name: "Create template", exact: true }); if (content) await expect(create).toBeEnabled(); else await expect(create).toBeDisabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click(); const render = page.getByRole("button", { name: "Render", exact: true }); if (content) await expect(render).toBeEnabled(); else await expect(render).toBeDisabled();
  if (role === "SUPPORT") await capture(page, "support-content-read-only.png");
  await page.goto("/ai-template-categories"); const category = page.getByRole("button", { name: "Create category", exact: true }); if (content) await expect(category).toBeEnabled(); else await expect(category).toBeDisabled();
  await page.goto("/cms"); const draft = page.getByRole("button", { name: "Create draft", exact: true }); if (content) await expect(draft).toBeEnabled(); else await expect(draft).toBeDisabled();
  await page.goto("/template-starters"); await expect(message(page, "Fixture starter")).toBeVisible(); await expect(page.getByRole("button", { name: "New starter", exact: true })).toHaveCount(content ? 1 : 0);
  await page.goto("/partner-commissions"); const save = namedRow(page, "Fixture partner").getByRole("button", { name: "Save", exact: true }); if (finance) await expect(save).toBeEnabled(); else await expect(save).toBeDisabled(); expect(state.writes).toEqual([]);
});

test("Finance approves the exact recharge with its audited note, reloads, and rejects another target", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "FINANCE"); await page.goto("/recharge-requests"); await page.getByPlaceholder("Admin note (optional — audited)", { exact: true }).fill("Verified fixture reference");
  await page.getByRole("button", { name: "Approve & credit", exact: true }).click(); await expect(page.getByText("Request approved. Wallet credited.", { exact: true })).toBeVisible();
  expect(state.writes[0]).toEqual({ method: "POST", path: `${paths.recharge}/recharge-one/approve`, body: { adminNotes: "Verified fixture reference" } });
  await page.getByRole("button", { name: /^Approved/ }).click(); await expect(message(page, "FIXTURE-REF")).toBeVisible(); await page.reload(); await page.getByRole("button", { name: /^Approved/ }).click(); await expect(message(page, "FIXTURE-REF")).toBeVisible();
  state.tables[paths.recharge].push({ ...state.tables[paths.recharge][0], id: "recharge-two", status: "PENDING", reference: "SECOND-REF" }); await page.getByRole("button", { name: /^Pending/ }).click(); await page.getByRole("button", { name: "Reject", exact: true }).click(); await expect(message(page, "Request rejected.")).toBeVisible(); expect(state.writes.at(-1)?.path).toBe(`${paths.recharge}/recharge-two/reject`);
});

test("Finance creates a precise FX rate, reloads it and deactivates the exact saved row", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "FINANCE"); await page.goto("/currency-rates"); await page.getByRole("button", { name: "Add rate", exact: true }).click();
  await page.getByLabel("Base currency", { exact: true }).fill("EUR"); await page.getByLabel("Quote currency", { exact: true }).fill("INR"); await page.getByPlaceholder("83.25", { exact: true }).fill("91.125"); await page.getByLabel("Notes", { exact: true }).fill("Reviewed fixture rate");
  await page.getByRole("button", { name: "Create rate", exact: true }).click(); await expect(message(page, "Currency rate created.")).toBeVisible(); expect(state.writes[0].body).toEqual({ baseCurrency: "EUR", quoteCurrency: "INR", rateMicros: 91125000, supersedePrevious: false, source: "manual", notes: "Reviewed fixture rate" });
  await page.reload(); const row = namedRow(page, "EUR"); await expect(row).toContainText("91.125"); await row.getByRole("button", { name: "Deactivate", exact: true }).click(); await expect(message(page, "Currency rate deactivated.")).toBeVisible(); expect(state.writes.at(-1)?.path).toBe(`${paths.currency}/currency-rates-created/deactivate`);
});

test("Owner edits and previews a prompt with exact variables, creates a draft, and confirms deletion", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/ai-prompts"); await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator("div.rounded-md.border.border-slate-200.bg-white.p-4").filter({ has: message(page, "Fixture prompt") }).locator("textarea").fill("Welcome {{name}}"); await page.getByRole("button", { name: "Save", exact: true }).click(); await expect(message(page, "Template updated (version bumped).")).toBeVisible();
  expect(state.writes[0]).toEqual({ method: "PATCH", path: `${paths.prompts}/prompt-one`, body: { template: "Welcome {{name}}" } });
  await page.getByRole("button", { name: "Preview", exact: true }).click(); await page.getByRole("textbox", { name: "Sample variables (JSON)", exact: true }).fill('{"name":"Customer"}'); await page.getByRole("button", { name: "Render", exact: true }).click(); await expect(message(page, "Welcome Customer")).toBeVisible();
  expect(state.writes.at(-1)).toEqual({ method: "POST", path: `${paths.prompts}/prompt-one/preview`, body: { variables: { name: "Customer" } } }); await page.reload(); await expect(message(page, "Welcome {{name}}")).toBeVisible();
  await page.getByLabel("Key", { exact: true }).fill("fixture.new"); await page.getByLabel("Name", { exact: true }).fill("New prompt"); await page.getByRole("textbox", { name: "Template", exact: true }).fill("New reviewed prompt"); await page.getByRole("button", { name: "Create template", exact: true }).click(); await expect(message(page, "Prompt template created.")).toBeVisible();
  expect(state.writes.at(-1)).toEqual({ method: "POST", path: paths.prompts, body: { key: "fixture.new", name: "New prompt", template: "New reviewed prompt" } });
  const card = page.locator("div.rounded-md.border.border-slate-200.bg-white.p-4").filter({ has: message(page, "Fixture prompt") }); await card.getByRole("button", { name: "active", exact: true }).click(); await expect(card.getByRole("button", { name: "inactive", exact: true })).toBeVisible(); await page.reload(); await expect(card.getByRole("button", { name: "inactive", exact: true })).toBeVisible();
  page.once("dialog", dialog => dialog.dismiss()); await card.getByRole("button", { name: "Delete", exact: true }).click(); expect(state.writes.filter(row => row.method === "DELETE")).toEqual([]);
  page.once("dialog", dialog => dialog.accept()); await card.getByRole("button", { name: "Delete", exact: true }).click(); await expect(message(page, "Fixture prompt")).toHaveCount(0); await expect(message(page, "New prompt")).toBeVisible();
});

test("Operations creates a category through its popup, reloads, edits and deletes the exact category", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "OPERATIONS"); await page.goto("/ai-template-categories"); await page.getByRole("button", { name: "Create category", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Appointments"); await page.getByRole("textbox", { name: "Description", exact: true }).fill("Fixture appointment prompts"); await page.getByRole("button", { name: "Save", exact: true }).click(); await expect(message(page, "Category created.")).toBeVisible();
  expect(state.writes[0].body).toEqual({ name: "Appointments", description: "Fixture appointment prompts", enabled: true }); await page.reload(); await expect(message(page, "Appointments")).toBeVisible();
  const card = page.locator("div.rounded-md.border.border-slate-200.bg-white.p-4").filter({ has: message(page, "Appointments") }); await card.getByRole("button", { name: "Edit", exact: true }).click(); await page.getByRole("textbox", { name: "Description", exact: true }).fill("Edited fixture category"); await page.getByRole("button", { name: "Save", exact: true }).click(); await expect(message(page, "Category updated.")).toBeVisible();
  expect(state.writes.at(-1)?.path).toBe(`${paths.categories}/ai-template-categories-created`); page.once("dialog", dialog => dialog.accept()); await card.getByRole("button", { name: "Delete", exact: true }).click(); await expect(message(page, "Appointments")).toHaveCount(0);
});

test("Operations creates CMS draft content, publishes/reloads it and edits without losing its identity", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "OPERATIONS"); await page.goto("/cms"); await page.getByLabel("Title", { exact: true }).fill("New fixture page"); await page.getByLabel("Slug (optional)", { exact: true }).fill("new-fixture-page"); await page.getByLabel("Body", { exact: true }).fill("Reviewed fixture content");
  await page.getByRole("button", { name: "Create draft", exact: true }).click(); await expect(message(page, "Content created (draft). Review it, then publish when ready.")).toBeVisible(); expect(state.writes[0].body).toEqual({ type: "PAGE", title: "New fixture page", slug: "new-fixture-page", locale: "en", body: "Reviewed fixture content", sortOrder: 0 });
  const card = page.locator("div.rounded-md.border.border-slate-200.bg-white.p-4").filter({ has: message(page, "New fixture page") }); await card.getByRole("button", { name: "Publish", exact: true }).click(); await expect(card).toContainText("PUBLISHED"); await page.reload(); await expect(card).toContainText("PUBLISHED");
  await card.getByRole("button", { name: "Edit", exact: true }).click(); await expect(page.getByRole("combobox", { name: "Type", exact: true })).toBeDisabled(); await page.getByLabel("Title", { exact: true }).fill("Edited fixture page"); await page.getByRole("button", { name: "Save changes", exact: true }).click(); expect(state.writes.at(-1)?.path).toBe(`${paths.cms}/cms-created`); await expect(message(page, "Edited fixture page")).toBeVisible();
  const edited = page.locator("div.rounded-md.border.border-slate-200.bg-white.p-4").filter({ has: message(page, "Edited fixture page") }); await edited.getByRole("button", { name: "Unpublish", exact: true }).click(); await expect(edited).toContainText("DRAFT"); await edited.getByRole("button", { name: "Archive", exact: true }).click(); await page.reload(); await expect(edited).toContainText("ARCHIVED");
  page.once("dialog", dialog => dialog.dismiss()); await edited.getByRole("button", { name: "Delete", exact: true }).click(); expect(state.writes.filter(row => row.method === "DELETE")).toEqual([]); page.once("dialog", dialog => dialog.accept()); await edited.getByRole("button", { name: "Delete", exact: true }).click(); await expect(message(page, "Edited fixture page")).toHaveCount(0);
});

test("Owner starter editor preserves variables/quick replies, publishes explicitly and reloads", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/template-starters"); await page.getByRole("button", { name: "New starter", exact: true }).click(); const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("New fixture starter"); await dialog.getByRole("textbox", { name: /^Template name/ }).fill("new_fixture_starter"); await dialog.getByRole("textbox", { name: /^Message body/ }).fill("Hello {{1}}, order {{2}} is ready.");
  await dialog.getByLabel("Sample for {{1}}", { exact: true }).fill("Customer"); await dialog.getByLabel("Sample for {{2}}", { exact: true }).fill("ORDER-1"); await dialog.getByRole("button", { name: "Add quick reply", exact: true }).click(); await dialog.getByRole("textbox", { name: "Quick reply 1", exact: true }).fill("Thanks"); await dialog.getByRole("button", { name: "Save draft", exact: true }).click(); await expect(dialog).not.toBeVisible();
  expect(state.writes[0].body).toMatchObject({ title: "New fixture starter", name: "new_fixture_starter", published: false, body: "Hello {{1}}, order {{2}} is ready.", samples: { "1": "Customer", "2": "ORDER-1" }, quickReplies: ["Thanks"] }); await page.reload();
  await page.getByRole("button", { name: "Publish New fixture starter", exact: true }).click(); await expect(message(page, "Starter published to customer libraries.")).toBeVisible(); expect(state.writes.at(-1)).toEqual({ path: `${paths.starters}/template-starters-created`, method: "PATCH", body: { published: true } });
  await page.reload(); await expect(page.getByRole("button", { name: "Unpublish New fixture starter", exact: true })).toBeVisible();
});

test("authentication starter uses native translated copy and publishes only after explicit submit", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/template-starters"); await page.getByRole("button", { name: "New starter", exact: true }).click(); const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Fixture OTP"); await dialog.getByRole("textbox", { name: /^Template name/ }).fill("fixture_otp"); await dialog.getByRole("combobox", { name: "Category", exact: true }).selectOption("AUTHENTICATION"); await dialog.getByRole("combobox", { name: "Language", exact: true }).selectOption("hi");
  await expect(dialog.getByRole("textbox", { name: /^Message body/ })).toHaveCount(0); await dialog.getByRole("checkbox", { name: "Include security notice", exact: true }).uncheck(); await dialog.getByLabel("Code expires in minutes", { exact: true }).fill("5"); await dialog.getByLabel("Copy code button", { exact: true }).fill("कोड कॉपी करें"); expect(state.writes).toEqual([]);
  await dialog.getByRole("button", { name: "Publish starter", exact: true }).click(); await expect(dialog).not.toBeVisible();
  expect(state.writes[0].body).toMatchObject({ title: "Fixture OTP", category: "AUTHENTICATION", language: "hi", published: true, body: "{{1}} आपका सत्यापन कोड है।", samples: { "1": "123456" }, footer: null, quickReplies: [], authentication: { addSecurityRecommendation: false, codeExpirationMinutes: 5, buttonText: "कोड कॉपी करें" } });
});

test("Finance records fixture settlement lifecycle with exact target, amount/reference and downloadable document", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "FINANCE"); await page.goto("/partner-commissions"); const row = namedRow(page, "Fixture partner"); await row.getByRole("spinbutton").first().fill("7.5"); await row.getByRole("button", { name: "Save", exact: true }).click(); await expect(message(page, "Commission rate updated.")).toBeVisible(); expect(state.writes[0]).toEqual({ path: `${paths.commissions}/partner-one/rate`, method: "PATCH", body: { percent: 7.5 } });
  await expect(page.getByRole("button", { name: "Generate batch", exact: true })).toBeDisabled(); await row.getByRole("button", { name: "Verify", exact: true }).click(); await expect(message(page, "Tax profile verified. Settlement generation is now enabled.")).toBeVisible();
  expect(state.writes.at(-1)).toEqual({ path: `${paths.commissions}/tax-profile/partner-one/review`, method: "PATCH", body: { status: "VERIFIED", withholdingRate: 10 } });
  await page.getByRole("button", { name: "Generate batch", exact: true }).click(); await expect(message(page, "Settlement draft generated for Fixture partner.")).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click(); await expect(page.getByRole("button", { name: "Dispatch", exact: true })).toBeVisible(); await page.getByRole("button", { name: "Dispatch", exact: true }).click();
  await page.getByPlaceholder("UTR / payout ref", { exact: true }).fill("FIXTURE-UTR"); await page.getByRole("button", { name: "Record paid", exact: true }).click(); await expect(message(page, "Settlement paid step completed and audited.")).toBeVisible(); expect(state.writes.at(-1)).toEqual({ path: `${paths.commissions}/settlements/settlement-one/paid`, method: "POST", body: { payoutRef: "FIXTURE-UTR", paidAmount: 9000 } });
  await page.getByPlaceholder("Reconciliation note", { exact: true }).fill("Fixture ledger matched"); await page.getByRole("button", { name: "Reconcile", exact: true }).click(); await expect(message(page, "reconciled")).toBeVisible(); await page.reload(); await expect(message(page, "reconciled")).toBeVisible();
  const downloadPromise = page.waitForEvent("download"); await page.getByRole("button", { name: "Tax document", exact: true }).click(); const download = await downloadPromise; expect(download.suggestedFilename()).toBe("FIX-1.json"); expect(JSON.parse(readFileSync((await download.path())!, "utf8"))).toEqual({ settlementId: "settlement-one", synthetic: true });
});

test("an explicitly edited paid amount takes precedence over the displayed settlement default", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "FINANCE"); state.tables[`${paths.commissions}/settlements`] = [{ ...savedSettlement(), status: "PROCESSING" }]; await page.goto("/partner-commissions");
  const settlement = page.getByRole("article").filter({ hasText: "FIX-1" }); const amount = settlement.getByRole("spinbutton"); await expect(amount).toHaveValue("90.00"); await amount.fill("65.25"); await settlement.getByPlaceholder("UTR / payout ref", { exact: true }).fill("FIXTURE-EDITED");
  await settlement.getByRole("button", { name: "Record paid", exact: true }).click(); await expect(message(page, "Settlement paid step completed and audited.")).toBeVisible();
  expect(state.writes).toEqual([{ method: "POST", path: `${paths.commissions}/settlements/settlement-one/paid`, body: { payoutRef: "FIXTURE-EDITED", paidAmount: 6525 } }]);
});

for (const target of [
  { route: "/recharge-requests", api: paths.recharge }, { route: "/currency-rates", api: paths.currency }, { route: "/ai-prompts", api: paths.prompts }, { route: "/ai-template-categories", api: paths.categories }, { route: "/cms", api: paths.cms },
]) test(`${target.route} failed initial read blocks mutations and allows deliberate retry`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.fail.add(`GET ${target.api}`); await page.goto(target.route); await expect(message(page, "Temporary fixture failure. Your draft is kept.").first()).toBeVisible();
  for (const control of await page.getByRole("button", { name: /^(Add rate|Create rate|Create category|Create template|Create draft)$/ }).all()) await expect(control).toBeDisabled(); expect(state.writes).toEqual([]);
  if (target.route === "/cms") await capture(page, "owner-cms-read-failure.png");
  state.fail.clear(); await page.getByRole("button", { name: "Retry page data", exact: true }).click(); await expect(page.getByRole("button", { name: "Retry page data", exact: true })).toHaveCount(0); expect(state.writes).toEqual([]);
  const restored = page.getByRole("button", { name: ({ "/recharge-requests": "Approve & credit", "/currency-rates": "Add rate", "/ai-prompts": "Create template", "/ai-template-categories": "Create category", "/cms": "Create draft" } as Record<string, string>)[target.route], exact: true }); await expect(restored).toBeEnabled();
  if (target.route === "/cms") await capture(page, "owner-cms-recovered.png");
});

test("failed recharge, currency, prompt, category and CMS writes retain their exact input for retry", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.fail.add(`POST ${paths.recharge}/recharge-one/approve`); await page.goto("/recharge-requests"); const note = page.getByPlaceholder("Admin note (optional — audited)", { exact: true }); await note.fill("Keep this decision note"); await page.getByRole("button", { name: "Approve & credit", exact: true }).click(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(note).toHaveValue("Keep this decision note");
  await page.goto("/currency-rates"); await page.getByRole("button", { name: "Add rate", exact: true }).click(); await page.getByLabel("Base currency", { exact: true }).fill("EUR"); await page.getByLabel("Quote currency", { exact: true }).fill("INR"); await page.getByPlaceholder("83.25", { exact: true }).fill("90.5"); state.fail.add(`POST ${paths.currency}`); await page.getByRole("button", { name: "Create rate", exact: true }).click(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(page.getByPlaceholder("83.25", { exact: true })).toHaveValue("90.5");
  await page.goto("/ai-prompts"); await page.getByLabel("Key", { exact: true }).fill("fixture.new"); await page.getByLabel("Name", { exact: true }).fill("Kept prompt"); await page.getByRole("textbox", { name: "Template", exact: true }).fill("Keep my prompt text"); state.fail.add(`POST ${paths.prompts}`); await page.getByRole("button", { name: "Create template", exact: true }).click(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(page.getByRole("textbox", { name: "Template", exact: true })).toHaveValue("Keep my prompt text");
  await page.goto("/ai-template-categories"); await page.getByRole("button", { name: "Create category", exact: true }).click(); await page.getByLabel("Name", { exact: true }).fill("Kept category"); state.fail.add(`POST ${paths.categories}`); await page.getByRole("button", { name: "Save", exact: true }).click(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Kept category");
  await page.goto("/cms"); await page.getByLabel("Title", { exact: true }).fill("Kept CMS draft"); state.fail.add(`POST ${paths.cms}`); await page.getByRole("button", { name: "Create draft", exact: true }).click(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Kept CMS draft");
});

test("starter failure keeps popup text and a failed finance rate write keeps its input", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/template-starters"); await page.getByRole("button", { name: "Edit Fixture starter", exact: true }).click(); const dialog = page.getByRole("dialog"); await dialog.getByRole("textbox", { name: /^Message body/ }).fill("Keep {{1}} draft text"); state.fail.add(`PATCH ${paths.starters}/starter-one`); await dialog.getByRole("button", { name: "Save draft", exact: true }).click(); await expect(dialog.getByRole("alert")).toContainText("Temporary fixture failure"); await expect(dialog.getByRole("textbox", { name: /^Message body/ })).toHaveValue("Keep {{1}} draft text");
  await page.goto("/partner-commissions"); const row = namedRow(page, "Fixture partner"); await row.getByRole("spinbutton").first().fill("8.25"); state.fail.add(`PATCH ${paths.commissions}/partner-one/rate`); await row.getByRole("button", { name: "Save", exact: true }).click(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(row.getByRole("spinbutton").first()).toHaveValue("8.25");
});

test("late commission rate feedback cannot issue follow-up reads or survive a role downgrade", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, "OWNER", async (route, path) => { if (!path.endsWith("/partner-one/rate")) return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: {} } }).catch(() => undefined); return true; });
  await page.goto("/partner-commissions"); await namedRow(page, "Fixture partner").getByRole("button", { name: "Save", exact: true }).click(); await expect.poll(() => arrived).toBe(true); await state.switchRole("AUDITOR"); await expect(namedRow(page, "Fixture partner").getByRole("button", { name: "Save", exact: true })).toBeDisabled(); const reads = state.reads.filter(path => path.startsWith(paths.commissions)).length; release(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); await expect(message(page, "Commission rate updated.")).toHaveCount(0); expect(state.reads.filter(path => path.startsWith(paths.commissions)).length).toBe(reads); expect(state.writes).toHaveLength(1);
});

test("a held old CMS failure cannot replace a newer successful filter read", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  await fixture(page, baseURL!, "OWNER", async (route, path) => {
    if (path !== paths.cms || route.request().method() !== "GET" || new URL(route.request().url()).search) return false;
    arrived = true; await gate; await route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: false, error: { message: "Old delayed CMS read failed" } } }).catch(() => undefined); return true;
  });
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === paths.cms && !new URL(response.url()).search);
  await page.goto("/cms"); await expect.poll(() => arrived).toBe(true);
  await page.getByRole("main").getByRole("combobox").last().selectOption("PAGE"); await expect(message(page, "Fixture content")).toBeVisible(); await expect(page.getByRole("button", { name: "Create draft", exact: true })).toBeEnabled();
  await page.getByLabel("Title", { exact: true }).fill("Keep the newer CMS draft");
  release(); await (await oldResponse).finished(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(message(page, "Old delayed CMS read failed")).toHaveCount(0); await expect(page.getByRole("button", { name: "Create draft", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Keep the newer CMS draft");
});

test("a held recharge decision refreshes the latest committed filter without retargeting its mutation", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, "FINANCE", async (route, path) => {
    if (path !== `${paths.recharge}/recharge-one/approve`) return false;
    arrived = true; await gate; state.tables[paths.recharge][0].status = "APPROVED";
    await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: {} } }).catch(() => undefined); return true;
  });
  const response = page.waitForResponse(item => new URL(item.url()).pathname.endsWith("/recharge-one/approve"));
  await page.goto("/recharge-requests"); await page.getByPlaceholder("Admin note (optional — audited)", { exact: true }).fill("Original exact target"); await page.getByRole("button", { name: "Approve & credit", exact: true }).click(); await expect.poll(() => arrived).toBe(true);
  await page.getByRole("button", { name: /^Approved/ }).click(); await expect(message(page, "No approved requests.")).toBeVisible();
  release(); await (await response).finished(); await expect(message(page, "FIXTURE-REF")).toBeVisible();
  const lastRead = state.reads.filter(path => path.startsWith(`${paths.recharge}?`)).at(-1)!; expect(new URL(lastRead, "http://fixture").searchParams.get("status")).toBe("APPROVED");
  expect(state.writes).toEqual([{ path: `${paths.recharge}/recharge-one/approve`, method: "POST", body: { adminNotes: "Original exact target" } }]);
});

test("late starter save cannot reopen its old editor or feedback after a role downgrade", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, "OWNER", async (route, path) => { if (path !== `${paths.starters}/starter-one` || route.request().method() !== "PATCH") return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { id: "starter-one", title: "Old saved result", published: false } } }).catch(() => undefined); return true; });
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === `${paths.starters}/starter-one`);
  await page.goto("/template-starters"); await page.getByRole("button", { name: "Edit Fixture starter", exact: true }).click(); await page.getByRole("dialog").getByRole("button", { name: "Save draft", exact: true }).click(); await expect.poll(() => arrived).toBe(true);
  await state.switchRole("AUDITOR"); await expect(message(page, "Fixture starter")).toBeVisible(); await expect(page.getByRole("button", { name: "New starter", exact: true })).toHaveCount(0); release(); await (await oldResponse).finished(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByRole("dialog")).toHaveCount(0); await expect(message(page, "Old saved result")).toHaveCount(0); await expect(message(page, "Starter saved as a draft.")).toHaveCount(0); expect(state.writes).toHaveLength(1);
});

test("a tax-document response from the prior actor cannot start a download after role change", async ({ page, baseURL }) => {
  let arrived = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; }), downloads: string[] = [];
  const state = await fixture(page, baseURL!, "OWNER", async (route, path) => { if (!path.endsWith("/tax-document")) return false; arrived = true; await gate; await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { taxDocumentNumber: "OLD-RESULT", taxDocument: { synthetic: true } } } }).catch(() => undefined); return true; });
  state.tables[`${paths.commissions}/settlements`] = [savedSettlement()]; page.on("download", download => downloads.push(download.suggestedFilename()));
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/tax-document")); await page.goto("/partner-commissions"); await page.getByRole("button", { name: "Tax document", exact: true }).click(); await expect.poll(() => arrived).toBe(true);
  await state.switchRole("AUDITOR"); await expect(namedRow(page, "Fixture partner").getByRole("button", { name: "Save", exact: true })).toBeDisabled(); release(); await (await oldResponse).finished(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); expect(downloads).toEqual([]); expect(state.writes).toEqual([]);
});

for (const target of [
  { route: "/cms", api: paths.cms, action: "Create draft", value: "Held CMS draft", success: "Content created (draft). Review it, then publish when ready." },
  { route: "/ai-prompts", api: paths.prompts, action: "Create template", value: "Held prompt text", success: "Prompt template created." },
  { route: "/currency-rates", api: paths.currency, action: "Create rate", value: "90.5", success: "Currency rate created." },
]) test(`${target.route} locks its editor during a held create and keeps input after failure until explicit retry`, async ({ page, baseURL }) => {
  let arrived = false, intercepted = false, release = () => undefined as void; const gate = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, baseURL!, "OWNER", async (route, path) => {
    if (path !== target.api || route.request().method() !== "POST" || intercepted) return false;
    intercepted = true; arrived = true; await gate; await route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: false, error: { message: "Temporary fixture failure. Your draft is kept." } } }); return true;
  });
  await page.goto(target.route);
  if (target.route === "/currency-rates") { await page.getByRole("button", { name: "Add rate", exact: true }).click(); await page.getByLabel("Base currency", { exact: true }).fill("EUR"); await page.getByLabel("Quote currency", { exact: true }).fill("INR"); }
  if (target.route === "/ai-prompts") { await page.getByLabel("Key", { exact: true }).fill("fixture.held"); await page.getByLabel("Name", { exact: true }).fill("Held prompt"); }
  const input = target.route === "/currency-rates" ? page.getByPlaceholder("83.25", { exact: true }) : page.getByRole("textbox", { name: target.route === "/cms" ? "Title" : "Template", exact: true });
  await input.fill(target.value); const submit = page.getByRole("button", { name: target.action, exact: true }); await submit.click(); await expect.poll(() => arrived).toBe(true);
  await expect(input).toBeDisabled(); await expect(target.route === "/currency-rates" ? page.getByRole("button", { name: "Saving…", exact: true }) : submit).toBeDisabled(); expect(state.writes).toHaveLength(1);
  release(); await expect(message(page, "Temporary fixture failure. Your draft is kept.")).toBeVisible(); await expect(input).toBeEnabled(); await expect(input).toHaveValue(target.value);
  await submit.click(); await expect(message(page, target.success)).toBeVisible(); expect(state.writes).toHaveLength(2);
  if (target.route === "/currency-rates") await expect(input).toHaveCount(0); else await expect(input).toHaveValue("");
});
