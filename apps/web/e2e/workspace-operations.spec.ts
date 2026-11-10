import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Request, type Route } from "@playwright/test";

type Role = "BUSINESS_ADMIN" | "TEAM_LEAD" | "AGENT";
type Fixture = (request: Request, url: URL, reply: (data: unknown) => Promise<void>) => Promise<void> | undefined;

const timestamp = "2026-01-15T12:00:00.000Z";

async function workspaceFixture(page: Page, baseURL: string | undefined, role: Role, fixture: Fixture) {
  if (!baseURL) throw new Error("The workspace test requires a base URL.");
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "fixture-workspace-access"));
  await page.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      return url.origin === origin ? route.continue() : route.abort();
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") {
      return reply({ user: { id: "fixture-user", tenantId: "fixture-tenant", name: "Fixture user", email: "user@example.test", role } });
    }
    const result = fixture(request, url, reply);
    if (result) return result;
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
}

const contact = {
  id: "fixture-contact",
  name: "Asha Fixture",
  phoneNumber: "+12025550101",
  email: null,
  tags: [],
  optedOut: true,
  optedOutAt: timestamp,
  lifecycleStage: "LEAD",
  source: "MANUAL",
  createdAt: timestamp,
};

test("Contacts filters, asks for explicit opt-in confirmation, and downloads CSV", async ({ page, baseURL }) => {
  const requests: Array<{ path: string; body: unknown }> = [];
  const imported = { ...contact, id: "fixture-import", name: "Imported Fixture", source: "IMPORT" };
  let optedOut = true;
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname, searchParams }, reply) => {
    if (pathname === "/api/v1/contacts") {
      const current = { ...contact, optedOut };
      return reply(searchParams.get("source") === "MANUAL" ? [current] : [current, imported]);
    }
    if (pathname === `/api/v1/contacts/${contact.id}/opt-in` && request.method() === "POST") {
      requests.push({ path: pathname, body: request.postDataJSON() });
      optedOut = false;
      return reply({ ...contact, optedOut });
    }
  });
  const csv = 'name,phone\n"Asha, Fixture",+12025550101\n';
  await page.route("**/api/v1/contacts/export.csv", (route) => route.fulfill({
    contentType: "text/csv",
    headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization" },
    body: csv,
  }));
  await page.goto("/contacts");
  await expect(page.getByText(imported.name, { exact: true })).toBeVisible();
  await page.getByTitle("Filter by lead source").selectOption("MANUAL");
  await expect(page.getByText(imported.name, { exact: true })).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: contact.name });
  await expect(row.getByText("Opted out", { exact: true })).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await row.getByRole("button", { name: "Re-opt-in" }).click();
  expect(requests).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Re-opt-in" }).click();
  await expect(row.getByText("Subscribed", { exact: true })).toBeVisible();
  expect(requests).toEqual([{ path: `/api/v1/contacts/${contact.id}/opt-in`, body: { consentConfirmed: true, expectedOptedOutAt: timestamp } }]);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^contacts-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(await readFile(await download.path(), "utf8")).toBe(csv);
});

test("Team Lead can change the report window and sees the returned team totals", async ({ page, baseURL }) => {
  const daysRequested: number[] = [];
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (_request, { pathname, searchParams }, reply) => {
    if (pathname === "/api/v1/reports/overview") return reply({ open: 8, unassigned: 2, unattended: 1, pending: 3 });
    if (pathname === "/api/v1/reports/team") {
      const days = Number(searchParams.get("days"));
      daysRequested.push(days);
      return reply({ days, rows: [{ teamId: "fixture-team", teamName: "Care Fixture", conversations: days === 7 ? 4 : 16, avgFirstResponseSeconds: 75, resolutionCount: 2 }] });
    }
  });
  await page.goto("/reports/overview");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await expect(page.getByText("8", { exact: true })).toBeVisible();
  await page.locator('a[href="/reports/team"]').click();
  const row = page.getByRole("row").filter({ hasText: "Care Fixture" });
  await expect(row.getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await page.locator("select").filter({ has: page.getByRole("option", { name: "Last 30 days" }) }).selectOption("30");
  await expect(row.getByRole("cell", { name: "16", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "1m 15s", exact: true })).toBeVisible();
  expect([...new Set(daysRequested)]).toEqual([7, 30]);
});

test("Inbox Reports CSV downloads the selected date range and retries an export failure", async ({ page, baseURL }) => {
  const exports: Array<{ days: string | null; authorization: string | undefined }> = [];
  let showSelectedReport: () => void = () => {};
  const selectedReportReady = new Promise<void>((resolve) => { showSelectedReport = resolve; });
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (_request, { pathname, searchParams }, reply) => {
    if (pathname !== "/api/v1/reports/inbox") return;
    const days = Number(searchParams.get("days"));
    const report = {
      days,
      rows: [{ inboxName: "Inbox Fixture", conversations: days === 7 ? 4 : 16, avgFirstResponseSeconds: 75, resolutionCount: 2 }],
    };
    return days === 30 ? selectedReportReady.then(() => reply(report)) : reply(report);
  });
  const csv = "Inbox,No. of conversations,Avg First Response (seconds),Resolution Count\r\nInbox Fixture,16,75,2\r\n";
  await page.route("**/api/v1/reports/inbox/export.csv?*", (route) => {
    const request = route.request();
    const headers = {
      "Access-Control-Allow-Origin": new URL(baseURL!).origin,
      "Access-Control-Allow-Headers": "Authorization",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    exports.push({ days: new URL(request.url()).searchParams.get("days"), authorization: request.headers().authorization });
    return route.fulfill({
      status: exports.length === 1 ? 503 : 200,
      contentType: "text/csv",
      headers,
      body: csv,
    });
  });
  await page.goto("/reports/inbox");
  const row = page.getByRole("row").filter({ hasText: "Inbox Fixture" });
  const exportButton = page.getByRole("button", { name: "Export CSV" });
  await expect(row.getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Report date range" }).selectOption("30");
  try {
    await expect(exportButton).toBeDisabled();
    await expect(row).toHaveCount(0);
  } finally {
    showSelectedReport();
  }
  await expect(row.getByRole("cell", { name: "16", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "1m 15s", exact: true })).toBeVisible();
  await exportButton.click();
  const exportAlert = page.getByRole("alert").filter({ hasText: "Unable to export the inbox report" });
  await expect(exportAlert).toBeVisible();
  await expect(exportButton).toBeEnabled();

  const downloadPromise = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("inbox-report-30-days.csv");
  expect(await readFile(await download.path(), "utf8")).toBe(csv);
  await expect(exportAlert).toHaveCount(0);
  expect(exports).toEqual([
    { days: "30", authorization: "Bearer fixture-workspace-access" },
    { days: "30", authorization: "Bearer fixture-workspace-access" },
  ]);
});

test("Agent redirects away from report, team, webhook, order and support settings", async ({ page, baseURL }) => {
  const protectedRequests: string[] = [];
  await workspaceFixture(page, baseURL, "AGENT", (_request, { pathname }, reply) => {
    if (pathname === "/api/v1/contacts") return reply([contact]);
    if (/^\/api\/v1\/(reports|teams|webhooks|commerce\/orders|support-tickets)\b/.test(pathname)) protectedRequests.push(pathname);
  });
  for (const path of ["/reports/overview", "/settings/teams", "/webhooks", "/commerce/orders", "/dashboard/support"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/agent\/home$/);
  }
  expect(protectedRequests).toEqual([]);
  await page.goto("/contacts");
  await expect(page.getByText(contact.name, { exact: true })).toBeVisible();
  for (const name of ["New contact", "Bulk import", "Export CSV", "Re-opt-in"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
});

test("Team Lead can invite an Agent and cannot promote or change another Team Lead", async ({ page, baseURL }) => {
  const team = { id: "fixture-team", name: "Care Fixture", description: null, allowAutoAssign: true, agentCount: 1 };
  const lead = { id: "lead", name: "Lead Fixture", email: "lead@example.test", role: "TEAM_LEAD", status: "ACTIVE", assignedTeamId: null, assignedTeam: null, lastLoginAt: null, emailVerifiedAt: timestamp, createdAt: timestamp };
  const members = [lead];
  const invitations: unknown[] = [];
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/teams") return reply([team]);
    if (pathname === "/api/v1/teams/members") return reply({ members, seats: { used: members.length, limit: 5, unlimited: false } });
    if (pathname === "/api/v1/teams/members/invite" && request.method() === "POST") {
      const data = request.postDataJSON();
      invitations.push(data);
      const member = { ...lead, ...data, id: "agent", status: "PENDING_EMAIL_VERIFICATION", assignedTeam: team, emailVerifiedAt: null };
      members.push(member);
      return reply({ ...member, invitationSent: false });
    }
  });
  await page.goto("/settings/teams");
  await expect(page.getByLabel("Role for Lead Fixture")).toBeDisabled();
  await expect(page.getByLabel("Primary team for Lead Fixture")).toBeDisabled();
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByLabel("Full name").fill("New Agent");
  await page.getByLabel("Work email").fill("agent@example.test");
  await expect(page.getByLabel("Access role")).toBeDisabled();
  await page.getByRole("combobox", { name: "Primary team", exact: true }).selectOption(team.id);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Member created, but email delivery failed.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New Agent" })).toBeVisible();
  expect(invitations).toEqual([{ name: "New Agent", email: "agent@example.test", role: "AGENT", assignedTeamId: team.id }]);
});

test("Team Lead sees Reports and Team while owner-only Webhooks, Commerce and Support are unavailable", async ({ page, baseURL }) => {
  const ownerRequests: string[] = [];
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (_request, { pathname }, reply) => {
    if (pathname === "/api/v1/reports/overview") return reply({ open: 0, unassigned: 0, unattended: 0, pending: 0 });
    if (/^\/api\/v1\/(webhooks|commerce|support-tickets)\b/.test(pathname)) ownerRequests.push(pathname);
  });
  await page.goto("/reports/overview");
  const nav = page.getByRole("navigation", { name: "Portal navigation" });
  await expect(nav.getByRole("button", { name: "Account", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Reports", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Team", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Webhooks", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Commerce", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Support", exact: true })).toHaveCount(0);
  for (const path of ["/webhooks", "/commerce", "/commerce/orders", "/dashboard/support"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  expect(ownerRequests).toEqual([]);
});

test("Webhook create shows the one-time secret, opens delivery logs, pauses, and deletes", async ({ page, baseURL }) => {
  const endpoint = "https://receiver.example.test/events";
  const hook = { id: "fixture-hook", url: endpoint, events: ["MESSAGE_RECEIVED"], isActive: true, createdAt: timestamp };
  const secret = "disposable-test-signing-secret";
  const mutations: unknown[] = [];
  let exists = false;
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/webhooks") {
      if (request.method() === "GET") return reply(exists ? [hook] : []);
      mutations.push(request.postDataJSON());
      exists = true;
      return reply({ ...hook, secret });
    }
    if (pathname === `/api/v1/webhooks/${hook.id}/logs`) {
      return reply([{ id: "fixture-log", webhookId: hook.id, event: "MESSAGE_RECEIVED", payload: "{}", statusCode: 503, response: null, error: "Receiver unavailable", attempt: 1, nextRetryAt: null, createdAt: timestamp }]);
    }
    if (pathname === `/api/v1/webhooks/${hook.id}` && request.method() === "PATCH") {
      mutations.push(request.postDataJSON());
      hook.isActive = false;
      return reply(hook);
    }
    if (pathname === `/api/v1/webhooks/${hook.id}` && request.method() === "DELETE") {
      mutations.push("DELETE");
      exists = false;
      return reply(null);
    }
  });
  await page.goto("/webhooks");
  await page.getByRole("button", { name: "New webhook" }).click();
  await page.getByPlaceholder("https://your-server.example.com/nexaflow-webhook").fill(endpoint);
  await page.getByRole("button", { name: "APPOINTMENT_BOOKED", exact: true }).click();
  await page.getByRole("button", { name: "Create webhook" }).click();
  await expect(page.getByText(secret, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: endpoint });
  await row.getByText(endpoint).click();
  await page.locator("summary").filter({ hasText: "MESSAGE_RECEIVED" }).click();
  await expect(page.getByText("Receiver unavailable", { exact: false })).toBeVisible();
  await row.getByRole("button", { name: "Active", exact: true }).click();
  await expect(row.getByRole("button", { name: "Paused" })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
  expect(mutations).toEqual([{ url: endpoint, events: ["MESSAGE_RECEIVED"], isActive: true }, { isActive: false }, "DELETE"]);
});

test("Orders looks up the contact, submits minor-unit prices, and updates status", async ({ page, baseURL }) => {
  const order = { id: "fixture-order-1", status: "PLACED", currency: "INR", subtotal: 2490, total: 2490, itemCount: 2, createdAt: timestamp };
  const mutations: unknown[] = [];
  const searches: Array<string | null> = [];
  let exists = false;
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname, searchParams }, reply) => {
    if (pathname === "/api/v1/contacts") {
      searches.push(searchParams.get("search"));
      return reply([contact]);
    }
    if (pathname === "/api/v1/commerce/orders") {
      if (request.method() === "GET") return reply(exists ? [order] : []);
      mutations.push(request.postDataJSON());
      exists = true;
      return reply(order);
    }
    if (pathname === `/api/v1/commerce/orders/${order.id}` && request.method() === "PATCH") {
      mutations.push(request.postDataJSON());
      order.status = "CONFIRMED";
      return reply(order);
    }
  });
  await page.goto("/commerce/orders");
  await page.getByRole("button", { name: "New order" }).click();
  await page.getByPlaceholder("Search by name, phone or email").fill("Asha");
  await page.getByRole("button", { name: /Asha Fixture/ }).click();
  await page.getByPlaceholder("Item title").fill("Fixture voucher");
  await page.getByPlaceholder("Unit price").fill("12.45");
  await page.getByPlaceholder("Qty").fill("2");
  await page.getByPlaceholder("Order note (optional)").fill("Fixture note");
  await page.getByRole("button", { name: "Create order" }).click();
  const row = page.getByRole("row").filter({ hasText: "24.90 INR" });
  await expect(row).toBeVisible();
  const status = row.getByRole("combobox");
  await status.selectOption("CONFIRMED");
  await expect(status).toHaveValue("CONFIRMED");
  expect(searches).toContain("Asha");
  expect(mutations).toEqual([{ contactId: contact.id, note: "Fixture note", items: [{ title: "Fixture voucher", unitPrice: 1245, quantity: 2 }] }, { status: "CONFIRMED" }]);
});
