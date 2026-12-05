import { expect, test, type Page } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";
const createdAt = "2026-12-03T00:00:00.000Z";
async function fixture(page: Page, baseURL: string, partner = false) {
  const origin = new URL(baseURL).origin;
  const tickets = ["A", "B"].map((id, index) => ({ id, subject: `Ticket ${id}`, status: "OPEN", priority: index ? "LOW" : "URGENT", tenant: { id: `customer-${id}`, name: `Customer ${id}` }, createdAt, updatedAt: createdAt, lastRepliedAt: null, resolvedAt: null, _count: { messages: 1 }, messages: [{ id: "message-" + id, senderType: "CUSTOMER", content: `Question for ${id}`, internalNote: false, createdAt }] }));
  const state = { writes: [] as Array<{ path: string; body: Record<string, unknown> }>, reads: [] as string[], gateA: null as Promise<void> | null, failReply: false };
  await page.addInitScript(() => { localStorage.setItem("nx_access", "admin-control-fixture"); });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS" };
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "GET") state.reads.push(path + url.search);
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: partner ? "partner" : "platform", role: partner ? "WHITE_LABEL_ADMIN" : "SUPER_ADMIN", partnerRole: "OWNER", platformRole: "OWNER", name: "Owner", email: "owner@example.test" } });
    if (path === "/api/v1/partner/program") return ok({ tier: null });
    if (path === "/api/v1/partner/menu-config") return ok(null);
    if (path === "/api/v1/platform-staff") return ok({ staff: [{ id: "owner", name: "Maya Owner", email: "owner@example.test", status: "ACTIVE", platformRole: "OWNER", createdAt, lastLoginAt: null, emailVerifiedAt: createdAt }, { id: "helper", name: "Ravi Support", email: "support@example.test", status: "SUSPENDED", platformRole: "SUPPORT", createdAt, lastLoginAt: null, emailVerifiedAt: createdAt }], activeCount: 1, activeOwnerCount: 1, seatPolicy: { maxSeats: 10, occupiedSeats: 2, availableSeats: 8 } });
    if (path === "/api/v1/admin/support-tickets/workspaces") return ok({ items: tickets.map(ticket => ticket.tenant), hasMore: false });
    if (path === "/api/v1/partner/tickets") return ok(tickets);
    if (path === "/api/v1/admin/support-tickets") { const items = tickets.filter(ticket => !url.searchParams.get("tenantId") || ticket.tenant.id === url.searchParams.get("tenantId")); return ok({ items, pagination: { page: 1, limit: 50, total: items.length, totalPages: 1 } }); }
    const match = /^\/api\/v1\/(?:partner\/tickets|admin\/support-tickets)\/([AB])(?:\/replies)?$/.exec(path);
    if (match) {
      const ticket = tickets.find(item => item.id === match[1])!;
      if (request.method() === "GET") {
        if (ticket.id === "A" && state.gateA) { const gate = state.gateA; state.gateA = null; await gate; }
        return ok(ticket).catch(() => undefined);
      }
      const body = request.postDataJSON(); state.writes.push({ path, body });
      if (state.failReply) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Ticket write unavailable" } } });
      ticket.messages.push({ id: "reply-" + state.writes.length, senderType: "PARTNER", content: String(body.content ?? ""), internalNote: Boolean(body.internalNote), createdAt });
      return ok({ id: "reply" });
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return state;
}

test("Partner late ticket response never replaces the selected thread; drafts and sends stay on their ticket", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, true);
  let release = () => {}; state.gateA = new Promise<void>(resolve => { release = resolve; });
  await page.goto("/partner/tickets");
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Ticket B", exact: true }) }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Ticket B", exact: true })).toBeVisible();
  release();
  await expect(page.getByRole("heading", { level: 2, name: "Ticket A", exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Ticket reply", exact: true }).fill("Draft for B");
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Ticket A", exact: true }) }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Ticket A", exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Ticket reply", exact: true }).fill("Draft for A");
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Ticket B", exact: true }) }).click();
  await expect(page.getByRole("textbox", { name: "Ticket reply", exact: true })).toHaveValue("Draft for B");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Ticket reply", exact: true })).toHaveValue("");
  expect(state.writes).toEqual([{ path: "/api/v1/partner/tickets/B/replies", body: { content: "Draft for B", internalNote: false } }]);
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Ticket A", exact: true }) }).click();
  await expect(page.getByRole("textbox", { name: "Ticket reply", exact: true })).toHaveValue("Draft for A");
});

test("Partner failure preserves draft, filters combine, and changed browser account invalidates controls", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, true);
  const replacement = await holdReplacementAccount(page, baseURL!, "WHITE_LABEL_ADMIN");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/partner/tickets");
  const reply = page.getByRole("textbox", { name: "Ticket reply", exact: true }); await reply.fill("Preserved failed reply");
  state.failReply = true; await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Ticket write unavailable" })).toBeVisible(); await expect(reply).toHaveValue("Preserved failed reply");
  await page.getByRole("searchbox", { name: "Search tickets", exact: true }).fill("Customer A");
  await page.getByRole("combobox", { name: "Filter ticket priority", exact: true }).selectOption("URGENT");
  await expect(page.getByRole("heading", { level: 3, name: "Ticket B", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Ticket B", exact: true })).toBeVisible();
  await page.evaluate(token => { const previous = localStorage.getItem("nx_access"); localStorage.setItem("nx_access", token);
    window.dispatchEvent(new StorageEvent("storage", { key: "nx_access", oldValue: previous, newValue: token, storageArea: localStorage })); }, replacement.token);
  await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
  await expect(reply).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send reply", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ticket A", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ticket B", exact: true })).toHaveCount(0);
  expect(replacement.state.resourceRequests).toEqual([]);
  expect(state.writes).toHaveLength(1);
});

test("Platform Staff combines search/status/role and clears without mutation", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/platform-staff");
  await page.getByRole("searchbox", { name: "Search staff", exact: true }).fill("Ravi");
  await page.getByRole("combobox", { name: "Filter staff status", exact: true }).selectOption("SUSPENDED");
  await page.getByRole("combobox", { name: "Filter staff role", exact: true }).selectOption("SUPPORT");
  await expect(page.getByRole("cell", { name: /Ravi Support/ })).toBeVisible(); await expect(page.getByRole("cell", { name: /Maya Owner/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear staff filters", exact: true }).click();
  await expect(page.getByRole("cell", { name: /Maya Owner/ })).toBeVisible(); expect(state.writes).toEqual([]);
});

test("SuperAdmin workspace selection uses the tenant filter and Clear restores all", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/platform-support");
  await page.getByRole("combobox", { name: "Filter support workspace", exact: true }).selectOption("customer-B");
  await expect(page.getByRole("heading", { level: 2, name: "Ticket B", exact: true })).toBeVisible();
  expect(state.reads.some(path => path.includes("tenantId=customer-B"))).toBe(true);
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Filter support workspace", exact: true })).toHaveValue(""); expect(state.writes).toEqual([]);
});
