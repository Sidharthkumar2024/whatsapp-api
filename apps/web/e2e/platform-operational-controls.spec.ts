import { expect, test, type Page, type Route } from "@playwright/test";

type Role = "OWNER" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "AUDITOR";
const stamp = "2026-12-04T08:00:00.000Z";
type Reply = (data: unknown, status?: number) => Promise<void>;
async function setup(page: Page, baseURL: string, role: Role, handle: (route: Route, path: string, reply: Reply) => Promise<void>, identity?: { role: Role; version: number }) {
  const origin = new URL(baseURL).origin;
  const token = `fixture.${Buffer.from(JSON.stringify({ userId: "operator", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: 1, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  const writes: Array<{ method: string; path: string; body: unknown }> = [];
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token);
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply: Reply = (data, status = 200) => route.fulfill({ status, headers, json: status < 400 ? { success: true, data } : { success: false, error: { code: "FIXTURE", message: data } } });
    if (url.pathname === "/api/v1/auth/me") return reply({ user: { id: "operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole: identity?.role ?? role, name: "Fixture operator", email: "operator@example.invalid" } });
    if (method !== "GET") writes.push({ method, path: url.pathname, body: request.postData() ? request.postDataJSON() : null });
    if (url.pathname === "/api/v1/admin/storage-config/usage") return reply({ files: 0, bytes: 0, workspaces: 0, top: [] });
    if (url.pathname.startsWith("/api/v1/admin/") || url.pathname === "/api/v1/tenants") return handle(route, url.pathname, reply);
    return reply("Outside isolated fixture", 404);
  });
  return writes;
}
const display = (name: string, connected = true) => ({ tenantId: name.toLowerCase(), tenantName: name, tenantType: "BUSINESS", tenantStatus: "ACTIVE", connected, wabaId: connected ? "fixture-waba" : null, phoneNumberId: connected ? "fixture-phone" : null, displayPhoneNumber: "+910000000000", verifiedName: name, displayNameStatus: "PENDING_REVIEW", state: connected ? "PENDING" : "NOT_CONNECTED", lastSyncedAt: null as string | null, lastSyncError: null });
const displayList = (items: ReturnType<typeof display>[]) => ({ items, summary: { total: items.length, approved: 0, pending: items.filter(row => row.connected).length, actionRequired: 0, notConnected: items.filter(row => !row.connected).length, unknown: 0 } });

test("Display names combines search/state, retains failed sync and reloads the exact successful case", async ({ page, baseURL }) => {
  const items = [display("Alpha"), display("Beta"), display("Offline", false)]; let fail = true;
  const writes = await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (path.endsWith("/display-name-cases") && route.request().method() === "GET") return reply(displayList(items));
    if (path.endsWith("/alpha/sync")) { if (fail) { fail = false; return reply("Fixture Meta sync unavailable", 503); } items[0] = { ...items[0], verifiedName: "Alpha confirmed", displayNameStatus: "APPROVED", state: "APPROVED", lastSyncedAt: stamp }; return reply(items[0]); }
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/display-name-status"); await expect(page.getByRole("heading", { name: "WhatsApp display names" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Offline" }).getByRole("button", { name: "Sync Meta" })).toBeDisabled();
  await page.getByPlaceholder("Search account, number, WABA or name").fill("Alpha"); await page.locator("select").filter({ has: page.locator("option[value=\"PENDING\"]") }).selectOption("PENDING");
  await expect(page.getByRole("row").filter({ hasText: "Beta" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sync Meta", exact: true }).click(); await expect(page.getByText("Fixture Meta sync unavailable", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sync Meta", exact: true }).click(); await page.locator("select").filter({ has: page.locator("option[value=\"PENDING\"]") }).selectOption("ALL");
  await expect(page.getByRole("row").filter({ hasText: "Alpha confirmed" })).toContainText("Approved");
  expect(writes).toEqual([{ method: "POST", path: "/api/v1/admin/platform-settings/display-name-cases/alpha/sync", body: {} }, { method: "POST", path: "/api/v1/admin/platform-settings/display-name-cases/alpha/sync", body: {} }]);
});

test("Number migrations persists exact manual transitions, retry failure, OTP record and cancellation", async ({ page, baseURL }) => {
  let status = "PENDING_ELIGIBILITY", fail = true;
  const migration = () => ({ id: "migration-one", tenantId: "customer-a", tenant: { id: "customer-a", name: "Fixture customer" }, phoneNumber: "+910000000000", targetWabaId: "fixture-waba", status, statusReason: null, eligibilityCheckedAt: null, otpRequestedAt: null, otpVerifiedAt: null, releasedAt: null, webhookUpdatedAt: null, templatesSyncedAt: null, completedAt: null, createdAt: stamp, updatedAt: stamp });
  const statuses = [ { status: "PENDING_ELIGIBILITY", nextActionLabel: "Check eligibility", allowedNextStatuses: ["ELIGIBLE", "FAILED", "CANCELLED"], cancellable: true, live: true }, { status: "ELIGIBLE", nextActionLabel: "Request OTP", allowedNextStatuses: ["OTP_REQUESTED", "FAILED", "CANCELLED"], cancellable: true, live: true }, { status: "OTP_REQUESTED", nextActionLabel: "Verify OTP", allowedNextStatuses: ["OTP_VERIFIED", "FAILED", "CANCELLED"], cancellable: true, live: true }, { status: "CANCELLED", nextActionLabel: null, allowedNextStatuses: [], cancellable: false, live: false } ];
  const writes = await setup(page, baseURL!, "SUPPORT", async (route, path, reply) => {
    if (path === "/api/v1/tenants") return reply([{ id: "customer-a", name: "Fixture customer" }]);
    if (path.endsWith("/statuses")) return reply(statuses);
    if (route.request().method() === "GET") return reply({ items: [migration()], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } });
    if (path.endsWith("/transition")) { if (fail) { fail = false; return reply("Fixture transition conflict", 409); } status = route.request().postDataJSON().status; return reply(migration()); }
    if (path.endsWith("/resend-otp")) return reply(migration());
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/number-migrations"); await page.getByRole("button", { name: "Check eligibility", exact: true }).click(); await expect(page.getByText("Fixture transition conflict", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Check eligibility", exact: true }).click(); await page.getByRole("button", { name: "Request OTP", exact: true }).click();
  await page.getByRole("button", { name: "Resend OTP", exact: true }).click(); await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Cancelled", { exact: true }).last()).toBeVisible();
  expect(writes.map(row => row.body)).toEqual([{ status: "ELIGIBLE", reason: null }, { status: "ELIGIBLE", reason: null }, { status: "OTP_REQUESTED", reason: null }, { reason: "Operator resent OTP" }, { status: "CANCELLED", reason: "Cancelled by operator" }]);
});

test("Number migration account-load failure is visible and retries without submitting a blank target", async ({ page, baseURL }) => {
  let fail = true;
  const writes = await setup(page, baseURL!, "OWNER", async (_route, path, reply) => {
    if (path === "/api/v1/tenants") { if (fail) { fail = false; return reply("Fixture customer directory unavailable", 503); } return reply([{ id: "customer-a", name: "Fixture customer" }]); }
    if (path.endsWith("/statuses")) return reply([]);
    return reply({ items: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });
  await page.goto("/number-migrations"); await expect(page.getByText("Fixture customer directory unavailable", { exact: false })).toBeVisible(); await expect(page.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Retry customer accounts" }).click(); await expect(page.getByRole("combobox", { name: /^Tenant(?:\s|$)/ })).toHaveValue("customer-a"); expect(writes).toEqual([]);
});

const monitorItem = (status = "OPEN") => ({ id: "item-one", code: "PROVIDER_FAILURE", severity: "HIGH", title: "Fixture provider attention", body: "Review this isolated signal", status, targetTenantId: "customer-a", targetTenant: { id: "customer-a", name: "Fixture customer" }, context: {}, createdAt: stamp, updatedAt: stamp, resolvedAt: null, snoozedUntil: null });
test("Platform monitor acknowledges, resolves and summarizes exact fixture state without provider work", async ({ page, baseURL }) => {
  let status = "OPEN", fail = true;
  const writes = await setup(page, baseURL!, "OPERATIONS", async (route, path, reply) => {
    if (path.endsWith("/summary/last-run")) return reply(null);
    if (path.endsWith("/items") && route.request().method() === "GET") { const filter = new URL(route.request().url()).searchParams.get("status"); return reply(!filter || filter === status ? [monitorItem(status)] : []); }
    if (path.endsWith("/items/item-one")) { if (fail) { fail = false; return reply("Fixture status conflict", 409); } status = route.request().postDataJSON().status; return reply(monitorItem(status)); }
    if (path.endsWith("/summary")) return reply({ headline: "Fixture summary", actions: [{ title: "Review provider", rationale: "One fixture issue", itemIds: ["item-one"] }], totals: { URGENT: 0, HIGH: 1, MEDIUM: 0, LOW: 0 }, totalOpen: 1, source: "fallback" });
    if (path.endsWith("/refresh")) return reply({ total: 1 });
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/platform-monitor"); await page.getByRole("button", { name: "Ack", exact: true }).click(); await expect(page.getByText("Failed to load items: Fixture status conflict", { exact: true })).toHaveCount(0); await expect(page.getByText("Fixture status conflict", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Ack", exact: true }).click(); await page.getByRole("button", { name: "All", exact: true }).click(); await expect(page.getByRole("listitem").getByText("Acknowledged", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resolve", exact: true }).click(); await expect(page.getByRole("listitem").getByText("Resolved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Daily summary/ }).click(); await expect(page.getByText("Fixture summary", { exact: true })).toBeVisible(); await page.getByRole("button", { name: "Dismiss summary" }).click(); await expect(page.getByText("Fixture summary", { exact: true })).toHaveCount(0);
  expect(writes.slice(0, 3).map(row => row.body)).toEqual([{ status: "ACKED" }, { status: "ACKED" }, { status: "RESOLVED" }]);
});

for (const role of ["FINANCE", "AUDITOR"] as const) test(`${role} reads migration/display/monitor state without operational mutations`, async ({ page, baseURL }) => {
  const writes = await setup(page, baseURL!, role, async (_route, path, reply) => {
    if (path.endsWith("display-name-cases")) return reply(displayList([display("Alpha")]));
    if (path === "/api/v1/tenants") return reply([{ id: "customer-a", name: "Fixture customer" }]);
    if (path.endsWith("/statuses")) return reply([{ status: "PENDING_ELIGIBILITY", nextActionLabel: "Check eligibility", allowedNextStatuses: ["ELIGIBLE"], cancellable: true, live: true }]);
    if (path.includes("number-migrations")) return reply({ items: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } });
    if (path.endsWith("last-run")) return reply(null);
    if (path.endsWith("/compliance-escalations")) return reply([]);
    return reply([monitorItem()]);
  });
  await page.goto("/display-name-status"); await expect(page.getByRole("button", { name: "Sync Meta", exact: true })).toBeDisabled();
  await page.goto("/number-migrations"); await expect(page.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
  await page.goto("/platform-monitor"); for (const name of [/Daily summary/, /Send me one now/, "Refresh now", "Ack", "Resolve"]) await expect(page.getByRole("button", { name, exact: typeof name === "string" })).toBeDisabled();
  expect(writes).toEqual([]);
});

const storage = { bucket: "fixture-assets", region: "auto", endpoint: "https://r2.example.invalid", publicBaseUrl: "https://media.example.invalid", forcePathStyle: false, accessKeyId: "fixture-key-id", enabled: true, hasSecret: true, secretLast4: "DEMO", usable: true };
test("Storage keeps a saved secret when blank, saves exact media provider and reloads settings", async ({ page, baseURL }) => {
  let saved = { ...storage }, media = { provider: "LOCAL", cloudName: "", cloudinaryApiKey: "", hasCloudinarySecret: false };
  const writes = await setup(page, baseURL!, "OPERATIONS", async (route, path, reply) => {
    if (path.endsWith("/storage-config/chat-media")) { if (route.request().method() === "PUT") media = { ...media, ...route.request().postDataJSON() }; return reply(media); }
    if (path.endsWith("/storage-config")) { if (route.request().method() === "PUT") saved = { ...saved, ...route.request().postDataJSON() }; return reply(saved); }
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/storage-config"); await expect(page.getByLabel("Bucket name", { exact: true })).toHaveValue("fixture-assets");
  await page.getByLabel("Region", { exact: true }).fill("ap-south-1"); await page.getByRole("button", { name: "Save configuration", exact: true }).click(); await expect(page.getByText("Configuration saved.", { exact: true })).toBeVisible();
  expect(writes[0]).toMatchObject({ method: "PUT", path: "/api/v1/admin/storage-config", body: { bucket: "fixture-assets", region: "ap-south-1", enabled: true, accessKeyId: "fixture-key-id" } }); expect(writes[0].body).not.toHaveProperty("secretAccessKey");
  await page.getByRole("radio", { name: /Amazon S3/ }).check(); await page.getByRole("button", { name: "Save upload provider", exact: true }).click();
  await expect.poll(() => writes[1]).toEqual({ method: "PUT", path: "/api/v1/admin/storage-config/chat-media", body: { provider: "S3" } });
  await page.reload(); await expect(page.getByLabel("Region", { exact: true })).toHaveValue("ap-south-1"); await expect(page.getByRole("radio", { name: /Amazon S3/ })).toBeChecked();
});
test("Storage retries its failed independent settings read while blank writes remain blocked", async ({ page, baseURL }) => {
  let fail = true;
  const writes = await setup(page, baseURL!, "OWNER", async (_route, path, reply) => {
    if (path.endsWith("/chat-media")) return reply({ provider: "LOCAL", cloudName: "", cloudinaryApiKey: "", hasCloudinarySecret: false });
    if (fail) { fail = false; return reply("Fixture storage unavailable", 503); } return reply(storage);
  });
  await page.goto("/storage-config"); await expect(page.getByText("Fixture storage unavailable", { exact: false })).toBeVisible(); await expect(page.getByRole("button", { name: "Save configuration", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Retry storage settings" }).click(); await expect(page.getByLabel("Bucket name", { exact: true })).toHaveValue("fixture-assets"); expect(writes).toEqual([]);
});

test("Provider routes creates exact tenant intent, toggles saved state, and cancels then confirms deletion", async ({ page, baseURL }) => {
  let routes: Array<Record<string, unknown>> = [];
  const writes = await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (path.endsWith("/incidents")) return reply([]);
    const method = route.request().method();
    if (method === "GET") return reply(routes);
    if (method === "POST") { const body = route.request().postDataJSON(); routes = [{ id: "route-one", ...body, isActive: true, configPreview: null, fallbackProviderKey: null, fallbackConfigPreview: null, createdAt: stamp, updatedAt: stamp }]; return reply(routes[0]); }
    if (method === "PATCH") { routes[0] = { ...routes[0], ...route.request().postDataJSON() }; return reply(routes[0]); }
    if (method === "DELETE") { routes = []; return reply({}); }
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/provider-routes"); await page.getByRole("button", { name: /New route/ }).click(); await page.getByLabel("Tenant ID *", { exact: true }).fill("customer-a");
  await page.getByLabel("Phone number ID (optional)", { exact: true }).fill("phone-a"); await page.getByRole("button", { name: "Create route", exact: true }).click();
  await expect.poll(() => writes[0]).toEqual({ method: "POST", path: "/api/v1/admin/provider-routes", body: { tenantId: "customer-a", providerKey: "META", phoneNumberId: "phone-a", config: null } });
  const row = page.getByRole("row").filter({ hasText: "customer-a" }); await row.getByRole("button", { name: "Active", exact: true }).click(); await expect(row.getByRole("button", { name: "Disabled", exact: true })).toBeVisible();
  page.once("dialog", dialog => dialog.dismiss()); await row.getByRole("button", { name: "Delete", exact: true }).click(); expect(writes).toHaveLength(2);
  page.once("dialog", dialog => dialog.accept()); await row.getByRole("button", { name: "Delete", exact: true }).click(); await expect(page.getByRole("row").filter({ hasText: "customer-a" })).toHaveCount(0); expect(writes[2].method).toBe("DELETE");
});

const language = (code: string, name: string) => ({ code, name, nativeName: name, direction: "LTR", isActive: true, isLaunchLanguage: true, displayOrder: 100, updatedAt: stamp });
test("Languages saves master/default/job payloads with failure retention and persisted reload", async ({ page, baseURL }) => {
  const languages = [language("en", "English"), language("hi", "Hindi")]; let fail = true; const jobs: Array<Record<string, unknown>> = [];
  const writes = await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    const method = route.request().method();
    if (path.endsWith("/languages/jobs")) { if (method === "POST") { jobs.push({ id: "job-one", ...route.request().postDataJSON(), status: "PENDING", error: null, createdAt: stamp, updatedAt: stamp }); return reply(jobs[0]); } return reply({ items: jobs, total: jobs.length, limit: 12, offset: 0 }); }
    if (path === "/api/v1/admin/languages") { if (method === "POST") { if (fail) { fail = false; return reply("Fixture language save unavailable", 503); } languages.push(route.request().postDataJSON()); return reply(languages.at(-1)); } return reply(languages); }
    if (path.includes("/settings/customer/")) return reply(route.request().postDataJSON());
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/languages"); await expect(page.getByRole("row").filter({ hasText: "English" })).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill("fr"); await page.getByLabel("English name", { exact: true }).fill("French"); await page.getByLabel("Native name", { exact: true }).fill("Français");
  await page.getByRole("button", { name: "Save language", exact: true }).click(); await expect(page.getByText("Fixture language save unavailable", { exact: true })).toBeVisible(); await expect(page.getByLabel("English name", { exact: true })).toHaveValue("French");
  await page.getByRole("button", { name: "Save language", exact: true }).click(); await expect(page.getByRole("row").filter({ hasText: "French" })).toBeVisible();
  await page.getByLabel("Customer tenant ID", { exact: true }).fill("customer-a"); await page.getByRole("button", { name: "Save customer defaults", exact: true }).click();
  await expect.poll(() => writes[2]).toEqual({ method: "PATCH", path: "/api/v1/admin/languages/settings/customer/customer-a", body: { languageCode: "en", locale: "en-IN", allowAutoTranslate: true, requireApprovalForSensitive: true } });
  await page.getByLabel("Tenant ID", { exact: true }).fill("customer-a"); await page.getByLabel("Source ID", { exact: true }).fill("template-one"); await page.getByRole("button", { name: "Queue translation job", exact: true }).click();
  await expect.poll(() => writes[3]).toEqual({ method: "POST", path: "/api/v1/admin/languages/jobs", body: { tenantId: "customer-a", sourceType: "TEMPLATE", sourceId: "template-one", sourceLanguageCode: "en", targetLanguageCode: "hi" } });
  await page.reload(); await expect(page.getByRole("row").filter({ hasText: "French" })).toBeVisible(); await expect(page.getByText("template-one", { exact: true })).toBeVisible();
});

for (const role of ["FINANCE", "AUDITOR"] as const) test(`${role} retains storage/provider/language reads without setup effects`, async ({ page, baseURL }) => {
  const writes = await setup(page, baseURL!, role, async (_route, path, reply) => {
    if (path.endsWith("/storage-config/chat-media")) return reply({ provider: "LOCAL", cloudName: "", cloudinaryApiKey: "", hasCloudinarySecret: false });
    if (path.endsWith("/storage-config")) return reply(storage);
    if (path.endsWith("/languages/jobs")) return reply({ items: [], total: 0, limit: 12, offset: 0 });
    if (path.endsWith("/languages")) return reply([language("en", "English")]);
    return reply([]);
  });
  await page.goto("/storage-config"); await expect(page.getByLabel("Bucket name", { exact: true })).toHaveValue("fixture-assets"); await expect(page.getByLabel("Bucket name", { exact: true })).toBeDisabled(); await expect(page.getByRole("button", { name: "Save configuration", exact: true })).toHaveCount(0);
  await page.goto("/provider-routes"); await expect(page.getByRole("heading", { name: "WhatsApp provider routes" })).toBeVisible(); await expect(page.getByRole("button", { name: /New route/ })).toHaveCount(0); await expect(page.getByRole("button", { name: "Scan provider health", exact: true })).toHaveCount(0);
  await page.goto("/languages"); await expect(page.getByRole("row").filter({ hasText: "English" })).toBeVisible(); for (const name of ["Seed launch set", "Save language", "Save customer defaults", "Save partner policy", "Queue translation job"]) await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  expect(writes).toEqual([]);
});

async function downgrade(page: Page, identity: { role: Role; version: number }) {
  identity.role = "AUDITOR"; identity.version += 1;
  const token = `fixture.${Buffer.from(JSON.stringify({ userId: "operator", tenantId: "platform", role: "SUPER_ADMIN", authSessionVersion: identity.version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  await page.evaluate(access => { localStorage.setItem("nx_access", access); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token);
}
test("A late storage save cannot overwrite fields after the verified operator role changes", async ({ page, baseURL }) => {
  const identity = { role: "OWNER" as Role, version: 1 }; let release: (() => Promise<void>) | undefined;
  await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (path.endsWith("/chat-media")) return reply({ provider: "LOCAL", cloudName: "", cloudinaryApiKey: "", hasCloudinarySecret: false });
    if (route.request().method() === "PUT") { release = () => reply({ ...storage, region: "obsolete-owner-result" }); return; }
    return reply(storage);
  }, identity);
  await page.goto("/storage-config"); await expect(page.getByLabel("Bucket name", { exact: true })).toHaveValue("fixture-assets"); await page.getByLabel("Region", { exact: true }).fill("owner-draft"); await page.getByRole("button", { name: "Save configuration", exact: true }).click();
  await expect.poll(() => Boolean(release)).toBe(true); await downgrade(page, identity); await expect(page.getByRole("button", { name: "Save configuration", exact: true })).toHaveCount(0); await release!();
  await expect(page.getByLabel("Region", { exact: true })).toHaveValue("auto"); await expect(page.getByText("Configuration saved.", { exact: true })).toHaveCount(0);
});
test("A late monitor enqueue cannot schedule a refresh after the verified role changes", async ({ page, baseURL }) => {
  const identity = { role: "OWNER" as Role, version: 1 }; let release: (() => Promise<void>) | undefined, reads = 0;
  await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (path.endsWith("/summary/last-run")) { reads += 1; return reply(null); }
    if (path.endsWith("/summary/send-now")) { release = () => reply({ jobId: "fixture-only-no-job" }); return; }
    if (path.endsWith("/items")) return reply([monitorItem()]);
    return reply("Unexpected endpoint", 404);
  }, identity);
  await page.goto("/platform-monitor"); await page.getByRole("button", { name: /Send me one now/ }).click(); await expect.poll(() => Boolean(release)).toBe(true); await downgrade(page, identity);
  await expect(page.getByRole("button", { name: /Send me one now/ })).toBeDisabled(); await expect.poll(() => reads).toBe(2); const before = reads; await release!(); await page.waitForTimeout(1750); expect(reads).toBe(before);
});

test("Provider incident actions require a note, preserve it on failure, and bind scan/ack/recovery to the selected route", async ({ page, baseURL }) => {
  let status = "OPEN", fail = true;
  const incident = () => ({ id: "incident-one", tenantId: "customer-a", tenantName: "Fixture customer", routeId: "route-one", providerKey: "META", status, severity: "WARNING", summary: "Fixture failed delivery signal", snapshot: { totalSamples: 10, failureCount: 5, failureRate: 0.5, windowMinutes: 30 }, acknowledgment: null, recoveryAction: null, recoveryNote: null, lastObservedAt: stamp, resolvedAt: null, createdAt: stamp, route: { phoneNumberId: "phone-a", providerKey: "META", fallbackProviderKey: null, isActive: true } });
  const writes = await setup(page, baseURL!, "OPERATIONS", async (route, path, reply) => {
    if (route.request().method() === "GET") return reply(path.endsWith("/incidents") ? [incident()] : []);
    if (path.endsWith("/scan")) return reply({ checked: 1, opened: 0, resolved: 0 });
    if (path.endsWith("/acknowledge")) { if (fail) { fail = false; return reply("Fixture incident update conflict", 409); } status = "ACKNOWLEDGED"; return reply(incident()); }
    if (path.endsWith("/recover")) { status = "RESOLVED"; return reply(incident()); }
    return reply("Unexpected endpoint", 404);
  });
  await page.goto("/provider-routes"); await expect(page.getByText("Fixture failed delivery signal", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Acknowledge", exact: true }).click(); await expect(page.getByText("Add an operator note before acknowledging the incident.", { exact: true })).toBeVisible(); expect(writes).toEqual([]);
  await page.getByPlaceholder("Required operator note…").fill("Fixture investigated"); await page.getByRole("button", { name: "Acknowledge", exact: true }).click(); await expect(page.getByText("Fixture incident update conflict", { exact: true })).toBeVisible(); await expect(page.getByPlaceholder("Required operator note…")).toHaveValue("Fixture investigated");
  await page.getByRole("button", { name: "Acknowledge", exact: true }).click(); await page.getByRole("button", { name: "Run recovery", exact: true }).click(); await expect(page.getByText("resolved", { exact: true })).toBeVisible();
  expect(writes.map(row => ({ path: row.path, body: row.body }))).toEqual([{ path: "/api/v1/admin/provider-routes/incidents/incident-one/acknowledge", body: { note: "Fixture investigated" } }, { path: "/api/v1/admin/provider-routes/incidents/incident-one/acknowledge", body: { note: "Fixture investigated" } }, { path: "/api/v1/admin/provider-routes/incidents/incident-one/recover", body: { action: "RECHECK", note: "Fixture investigated" } }]);
});

test("Provider tenant Apply retains the latest filter when an earlier response arrives late", async ({ page, baseURL }) => {
  let release: (() => Promise<void>) | undefined;
  const row = (id: string) => ({ id: `route-${id}`, tenantId: id, providerKey: "META", phoneNumberId: null, isActive: true, configPreview: null, fallbackProviderKey: null, fallbackConfigPreview: null, createdAt: stamp, updatedAt: stamp });
  await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (path.endsWith("/incidents")) return reply([]);
    const tenantId = new URL(route.request().url()).searchParams.get("tenantId");
    if (tenantId === "customer-a") { release = () => reply([row("customer-a")]); return; }
    return reply(tenantId ? [row(tenantId)] : [row("initial-customer")]);
  });
  await page.goto("/provider-routes"); await expect(page.getByRole("row").filter({ hasText: "initial-customer" })).toBeVisible();
  await page.getByLabel("Filter by tenant", { exact: true }).fill("customer-a"); await page.getByRole("button", { name: "Apply", exact: true }).click(); await expect.poll(() => Boolean(release)).toBe(true);
  await page.getByLabel("Filter by tenant", { exact: true }).fill("customer-b"); await page.getByRole("button", { name: "Apply", exact: true }).click(); await expect(page.getByRole("row").filter({ hasText: "customer-b" })).toBeVisible();
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/admin/provider-routes" && new URL(response.url()).searchParams.get("tenantId") === "customer-a");
  await release!(); await (await oldResponse).finished(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByRole("row").filter({ hasText: "customer-a" })).toHaveCount(0); await expect(page.getByRole("row").filter({ hasText: "customer-b" })).toBeVisible();
});
test("Languages Active-only keeps its latest results when an earlier all-language read arrives late", async ({ page, baseURL }) => {
  let release: (() => Promise<void>) | undefined;
  const rows = [language("en", "English"), { ...language("fr", "Inactive French"), isActive: false }];
  await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (path.endsWith("/jobs")) return reply({ items: [], total: 0, limit: 12, offset: 0 });
    if (!new URL(route.request().url()).searchParams.has("activeOnly")) { release = () => reply(rows); return; }
    return reply([rows[0]]);
  });
  await page.goto("/languages"); await expect.poll(() => Boolean(release)).toBe(true); await page.getByRole("checkbox", { name: "Active only", exact: true }).check(); await expect(page.getByRole("row").filter({ hasText: "English" })).toBeVisible();
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/admin/languages" && !new URL(response.url()).searchParams.has("activeOnly"));
  await release!(); await (await oldResponse).finished(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByRole("row").filter({ hasText: "Inactive French" })).toHaveCount(0); await expect(page.getByRole("checkbox", { name: "Active only", exact: true })).toBeChecked();
});

test("Accounts under a safety limit can be suspended or cleared, and wallets checked", async ({ page, baseURL }) => {
  const row = { id: "e1", tenantId: "customer-a", stage: "BLOCK", reason: "Many messages were blocked.", pendingSuspendConfirmation: true, autoManaged: true, stageChangedAt: "2026-12-24T08:00:00Z", tenant: { id: "customer-a", name: "Fixture customer", status: "ACTIVE" } };
  let rows = [row, { ...row, id: "e2", tenantId: "customer-b", stage: "THROTTLE", pendingSuspendConfirmation: false, tenant: { ...row.tenant, id: "customer-b", name: "Second customer" } }];
  const posts: string[] = [];
  await setup(page, baseURL!, "OWNER", async (route, path, reply) => {
    if (route.request().method() === "POST") posts.push(path);
    if (path.endsWith("/compliance-escalations")) return reply(rows);
    if (path.endsWith("/confirm-suspend")) { rows = rows.map(item => item.id === "e1" ? { ...item, stage: "SUSPEND", pendingSuspendConfirmation: false } : item); return reply({}); }
    if (path.endsWith("/clear")) { rows = rows.filter(item => item.id !== "e2"); return reply({}); }
    if (path.endsWith("/wallet-reconciliation/last-run")) return reply(null);
    if (path.endsWith("/wallet-reconciliation/run")) return reply({ scanned: 5, clean: 4, drifted: 1, drifts: [{ walletId: "w1", tenantId: "customer-a", driftFromLedger: -250 }] });
    if (path.endsWith("/items")) return reply([]);
    return reply("Unexpected endpoint", 404);
  });
  page.on("dialog", dialog => void dialog.accept());
  await page.goto("/platform-monitor");
  const accounts = page.getByRole("region", { name: "Accounts under a safety limit", exact: true });
  await accounts.getByRole("button", { name: "Suspend account", exact: true }).click();
  await expect(page.getByText("Fixture customer is suspended.", { exact: true })).toBeVisible();
  await expect(accounts.getByRole("button", { name: "Suspend account", exact: true })).toHaveCount(0);
  await accounts.getByRole("button", { name: "Remove limit", exact: true }).click();
  await expect(accounts.getByText("Second customer", { exact: true })).toHaveCount(0);
  const wallets = page.getByRole("region", { name: "Wallet check", exact: true });
  await wallets.getByRole("button", { name: "Check wallets now", exact: true }).click();
  await expect(wallets.getByRole("status")).toHaveText("1 of 5 wallets do not match.");
  await expect(wallets.getByText(/off by ₹2\.50/)).toBeVisible();
  expect(posts.map(path => path.split("/").slice(-2).join("/"))).toEqual(["customer-a/confirm-suspend", "customer-b/clear", "wallet-reconciliation/run"]);
});
