import { expect, test, type Page } from "@playwright/test";

type Status = "NEW" | "OPEN" | "PENDING_CUSTOMER" | "RESOLVED" | "CLOSED";
type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
const base = "/api/v1/admin/support-tickets";
const createdAt = "2026-11-28T09:00:00.000Z";

async function supportFixture(page: Page, baseURL: string, platformRole = "SUPPORT") {
  const records = Array.from({ length: 52 }, (_, index) => ({
    id: `ticket-${index}`, subject: index === 0 ? "Billing question" : `Setup question ${index}`,
    status: (index === 0 ? "OPEN" : "NEW") as Status, priority: (index === 0 ? "HIGH" : "MEDIUM") as Priority,
    tenant: { id: `workspace-${index}`, name: `Sample workspace ${index}` },
    createdAt, updatedAt: createdAt, resolvedAt: null, lastRepliedAt: null,
    messages: [{ id: `message-${index}`, senderType: "CUSTOMER", senderUserId: "customer", content: `Customer question ${index}`, internalNote: false, createdAt }],
  }));
  const state = { records, reads: [] as string[], writes: [] as Array<{ path: string; method: string; body: Record<string, unknown> }>, failList: false, failDetail: false, failWrite: false, listGate: null as Promise<void> | null, replyGate: null as Promise<void> | null };
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "support-workspace-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const failure = () => route.fulfill({ headers, status: 503, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Temporary support failure" } } });
    if (request.method() === "GET") state.reads.push(`${url.pathname}${url.search}`);
    else state.writes.push({ path: url.pathname, method: request.method(), body: request.postDataJSON() });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "support-operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole, name: "Support reviewer", email: "reviewer@example.test" } });
    if (url.pathname === base) {
      if (state.listGate) await state.listGate;
      if (state.failList) return failure();
      const { searchParams: qs } = url;
      const filtered = records.filter(ticket => (!qs.get("status") || ticket.status === qs.get("status")) && (!qs.get("priority") || ticket.priority === qs.get("priority")) && ticket.subject.toLowerCase().includes((qs.get("search") ?? "").toLowerCase()));
      const pageNumber = Number(qs.get("page") ?? 1), limit = Number(qs.get("limit") ?? 50);
      const items = filtered.slice((pageNumber - 1) * limit, pageNumber * limit).map(ticket => ({ ...ticket, _count: { messages: ticket.messages.length } }));
      return ok({ items, pagination: { page: pageNumber, limit, total: filtered.length, totalPages: Math.ceil(filtered.length / limit) } });
    }
    const ticket = records.find(record => url.pathname === `${base}/${record.id}` || url.pathname === `${base}/${record.id}/replies`);
    if (ticket) {
      if (request.method() === "GET") return state.failDetail ? failure() : ok({ ...ticket, _count: { messages: ticket.messages.length } });
      if (request.method() === "POST" && state.replyGate) await state.replyGate;
      if (state.failWrite) return failure();
      const body = request.postDataJSON();
      if (request.method() === "PATCH") { Object.assign(ticket, body); return ok(ticket); }
      const message = { id: `reply-${ticket.messages.length}`, senderType: "PARTNER", senderUserId: "support-operator", content: body.content as string, internalNote: Boolean(body.internalNote), createdAt };
      ticket.messages.push(message);
      if (!message.internalNote) ticket.status = "PENDING_CUSTOMER";
      return ok(message);
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside support fixture." } } });
  });
  return state;
}

test("Support search, status, priority, clear, pagination, refresh and ticket selection use saved data without writes", async ({ page, baseURL }) => {
  const state = await supportFixture(page, baseURL!);
  await page.goto("/platform-support");
  await expect(page.getByRole("heading", { name: "Billing question", exact: true, level: 2 })).toBeVisible();
  const composer = page.getByRole("textbox", { name: "Reply to customer", exact: true });
  await composer.fill("Keep this unsent draft");
  let release = () => {};
  state.listGate = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("button", { name: "Refreshing…", exact: true })).toBeDisabled();
  release(); state.listGate = null;
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await expect(composer).toHaveValue("Keep this unsent draft");
  await page.getByRole("searchbox", { name: "Search subject", exact: true }).fill("Billing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("combobox", { name: "Filter by status", exact: true }).selectOption("OPEN");
  await page.getByRole("combobox", { name: "Filter by priority", exact: true }).selectOption("HIGH");
  await expect.poll(() => state.reads.some(url => url.includes("search=Billing") && url.includes("status=OPEN") && url.includes("priority=HIGH") && url.includes("page=1"))).toBe(true);
  await expect(page.getByRole("region", { name: "Support ticket list", exact: true }).getByRole("button", { name: /^Open ticket:/ })).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Search subject", exact: true })).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "Filter by status", exact: true })).toHaveValue("ALL");
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Setup question 50", exact: true, level: 2 })).toBeVisible();
  await expect(composer).toHaveValue("");
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await page.getByRole("button", { name: "Open ticket: Setup question 1 — Sample workspace 1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Setup question 1", exact: true, level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "Refresh conversation", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search subject", exact: true }).fill("No matching subject");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/No tickets match these filters/)).toBeVisible();
  await expect(page.getByText("Select a ticket to view the conversation.", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("Support reply, internal note, priority, resolve, close and reopen keep their ticket binding", async ({ page, baseURL }) => {
  const state = await supportFixture(page, baseURL!);
  await page.goto("/platform-support");
  const composer = page.getByRole("textbox", { name: "Reply to customer", exact: true });
  await composer.fill("We are reviewing your question.");
  let release = () => {};
  state.replyGate = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sending…", exact: true })).toBeDisabled();
  await expect(composer).toBeDisabled();
  release(); state.replyGate = null;
  await expect(page.getByText("Reply sent to the customer.", { exact: true })).toBeVisible();
  await expect(composer).toHaveValue("");
  await expect(page.getByRole("log", { name: "Ticket conversation" }).getByText("We are reviewing your question.", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Internal note (operators only)", exact: true }).check();
  await page.getByRole("textbox", { name: "Internal note", exact: true }).fill("Coordinate with billing team.");
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await expect(page.getByText("Internal note added. It is visible only to operators.", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Ticket priority", exact: true }).selectOption("URGENT");
  await expect(page.getByText("Priority changed to urgent.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resolve ticket", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Ticket status", exact: true })).toHaveValue("RESOLVED");
  await page.getByRole("button", { name: "Reopen ticket", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Ticket status", exact: true })).toHaveValue("OPEN");
  await page.getByRole("combobox", { name: "Ticket status", exact: true }).selectOption("CLOSED");
  await expect(composer).toBeDisabled();
  await expect(page.getByText(/This ticket is closed. Reopen it to reply/)).toBeVisible();
  await page.getByRole("button", { name: "Reopen ticket", exact: true }).click();
  await expect(composer).toBeEnabled();
  expect(state.writes.map(write => write.path)).toEqual([`${base}/ticket-0/replies`, `${base}/ticket-0/replies`, ...Array(5).fill(`${base}/ticket-0`)]);
  expect(state.writes[0].body).toEqual({ content: "We are reviewing your question.", internalNote: false });
  expect(state.writes[1].body).toEqual({ content: "Coordinate with billing team.", internalNote: true });
});

test("Support list, thread, reply and ticket errors offer retries and preserve an unsent reply", async ({ page, baseURL }) => {
  const state = await supportFixture(page, baseURL!);
  state.failList = true;
  await page.goto("/platform-support");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Temporary support failure");
  state.failList = false; state.failDetail = true;
  await page.getByRole("button", { name: "Retry tickets", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry conversation", exact: true })).toBeVisible();
  state.failDetail = false;
  await page.getByRole("button", { name: "Retry conversation", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Reply to customer", exact: true });
  await composer.fill("Keep this after a failed send");
  state.failWrite = true;
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Failed to send reply");
  await expect(composer).toHaveValue("Keep this after a failed send");
  await page.getByRole("button", { name: "Resolve ticket", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Failed to update ticket");
  await expect(page.getByRole("combobox", { name: "Ticket status", exact: true })).toHaveValue("OPEN");
  state.failWrite = false;
  await page.getByRole("button", { name: "Resolve ticket", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Ticket status", exact: true })).toHaveValue("RESOLVED");
  await expect(composer).toHaveValue("Keep this after a failed send");
});

for (const role of ["AUDITOR", "FINANCE"]) {
  test(`${role} can inspect support without reply, priority or status mutation actions`, async ({ page, baseURL }) => {
    const state = await supportFixture(page, baseURL!, role);
    await page.goto("/platform-support");
    await expect(page.getByRole("log", { name: "Ticket conversation" })).toContainText("Customer question 0");
    await expect(page.getByRole("combobox", { name: "Ticket status", exact: true })).toBeDisabled();
    await expect(page.getByRole("combobox", { name: "Ticket priority", exact: true })).toBeDisabled();
    await expect(page.getByRole("textbox", { name: "Reply to customer", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Resolve ticket", exact: true })).toHaveCount(0);
    await expect(page.getByText(/Read-only access. An Owner, Operations or Support operator/)).toBeVisible();
    await page.getByRole("button", { name: "Refresh conversation", exact: true }).click();
    expect(state.writes).toEqual([]);
  });
}

for (const role of ["OWNER", "OPERATIONS"]) {
  test(`${role} retains authorized support actions without sending a reply`, async ({ page, baseURL }, testInfo) => {
    const state = await supportFixture(page, baseURL!, role);
    await page.goto("/platform-support");
    await expect(page.getByRole("combobox", { name: "Ticket status", exact: true })).toBeEnabled();
    await expect(page.getByRole("combobox", { name: "Ticket priority", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Resolve ticket", exact: true })).toBeEnabled();
    await expect(page.getByRole("textbox", { name: "Reply to customer", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Send reply", exact: true })).toBeDisabled();
    if (role === "OWNER") {
      await page.evaluate(() => window.scrollTo(0, 0));
      await testInfo.attach("support-desktop", { body: await page.screenshot({ fullPage: true, path: testInfo.outputPath("support-desktop.png") }), contentType: "image/png" });
    }
    expect(state.writes).toEqual([]);
  });
}

test("Support controls and conversation fit a mobile light Super Admin surface under dark preference", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await supportFixture(page, baseURL!);
  await page.goto("/platform-support");
  await expect(page.getByRole("heading", { name: "Billing question", exact: true, level: 2 })).toBeVisible();
  await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", "light");
  for (const name of ["Ticket status", "Ticket priority"]) {
    const box = await page.getByRole("combobox", { name, exact: true }).boundingBox();
    expect(box?.width).toBeGreaterThan(200);
  }
  for (const field of await page.locator('main input[type="search"], main select, main textarea').all()) {
    const style = await field.evaluate(element => { const css = getComputedStyle(element); return { background: css.backgroundColor, colorScheme: css.colorScheme }; });
    expect(style).toEqual({ background: "rgb(255, 255, 255)", colorScheme: "light" });
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await testInfo.attach("support-filters", { body: await page.getByRole("region", { name: "Ticket filters", exact: true }).screenshot({ path: testInfo.outputPath("support-filters-mobile.png") }), contentType: "image/png" });
  const conversation = page.getByRole("region", { name: "Selected support ticket", exact: true });
  await conversation.evaluate(element => element.scrollIntoView({ block: "center" }));
  await testInfo.attach("support-conversation", { body: await conversation.screenshot({ path: testInfo.outputPath("support-conversation-mobile.png") }), contentType: "image/png" });
  expect(state.writes).toEqual([]);
});
