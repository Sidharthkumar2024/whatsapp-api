import { expect, test, type Page } from "@playwright/test";

const ticketPath = "/api/v1/support-tickets";
const createdAt = "2026-11-28T10:00:00.000Z";

function ticket(id: string, subject: string, status: string, priority: string) {
  return {
    id, subject, status, priority, createdAt, updatedAt: createdAt, lastRepliedAt: null,
    messages: [{ id: `${id}-message`, senderType: "PARTNER", content: `A response for ${subject}`, createdAt }],
  };
}

async function setupSupport(page: Page, baseURL: string, readOnly = false) {
  const origin = new URL(baseURL).origin;
  const tickets = [
    ticket("billing", "Billing receipt", "OPEN", "HIGH"),
    ticket("verify", "WhatsApp verification", "PENDING_CUSTOMER", "URGENT"),
    ticket("completed", "Previous account question", "CLOSED", "LOW"),
  ];
  let listAvailable = readOnly;
  let conversationAvailable = false;
  let replyAvailable = false;
  const submissions: unknown[] = [];
  const replies: unknown[] = [];

  await page.addInitScript(() => localStorage.setItem("nx_access", "customer-support-queue-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const failure = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { message } } });
    if (url.pathname === "/api/v1/auth/me") {
      return success({
        user: { id: "operator", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Operator", email: "operator@example.test" },
        access: readOnly ? { permissions: ["support_ticket:view"] } : null,
      });
    }
    if (url.pathname === ticketPath) {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        submissions.push(body);
        const created = ticket("created", body.subject, "NEW", body.priority);
        tickets.unshift(created);
        return success(created);
      }
      return listAvailable ? success(tickets) : failure("Tickets temporarily unavailable.");
    }
    if (url.pathname === `${ticketPath}/verify/replies`) {
      const body = request.postDataJSON();
      replies.push(body);
      if (!replyAvailable) return failure("Reply temporarily unavailable.");
      const row = tickets.find(item => item.id === "verify")!;
      row.status = "OPEN";
      row.messages.push({ id: "customer-reply", senderType: "CUSTOMER", content: body.content, createdAt });
      return success(row.messages.at(-1));
    }
    if (url.pathname.startsWith(`${ticketPath}/`)) {
      const row = tickets.find(item => url.pathname === `${ticketPath}/${item.id}`);
      if (row?.id === "verify" && !conversationAvailable) return failure("Conversation temporarily unavailable.");
      if (row) return success(row);
    }
    if (url.pathname.endsWith("/unread-count")) return success({ count: 0 });
    return success(null);
  });
  return {
    submissions, replies,
    showList: () => { listAvailable = true; },
    showConversation: () => { conversationAvailable = true; },
    allowReply: () => { replyAvailable = true; },
  };
}

test("customer ticket queues support filtered mobile drill-in, reply retry and ticket creation", async ({ page, baseURL }) => {
  const fixture = await setupSupport(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/support");
  const queue = page.getByRole("complementary", { name: "Your tickets" });
  await expect(queue.getByRole("alert")).toContainText("Tickets temporarily unavailable.");
  await expect(queue.getByText("No tickets yet.")).toHaveCount(0);
  fixture.showList();
  await queue.getByRole("button", { name: "Retry loading tickets" }).click();
  const status = queue.getByRole("group", { name: "Ticket status" });
  await expect(status.getByRole("button", { name: "All tickets 3" })).toBeVisible();
  await expect(status.getByRole("button", { name: "Active 1" })).toBeVisible();
  const search = queue.getByRole("searchbox", { name: "Search tickets", exact: true });
  await search.fill("whatSapp");
  await queue.getByRole("combobox", { name: "Filter tickets by priority" }).selectOption("HIGH");
  await expect(queue.getByText("No tickets match these filters.")).toBeVisible();
  await queue.getByRole("button", { name: "Clear filters" }).click();
  await status.getByRole("button", { name: "Awaiting you 1" }).click();
  await expect(queue.getByText("Billing receipt", { exact: true })).toHaveCount(0);

  await queue.getByRole("button", { name: /WhatsApp verification/ }).press("Enter");
  const workspace = page.getByRole("region", { name: "Ticket workspace" });
  await expect(workspace).toBeFocused();
  await expect(queue).not.toBeVisible();
  await expect(workspace.getByRole("alert")).toContainText("Conversation temporarily unavailable.");
  fixture.showConversation();
  await workspace.getByRole("button", { name: "Retry conversation" }).click();
  await expect(workspace.getByRole("log")).toContainText("A response for WhatsApp verification");
  const reply = workspace.getByRole("textbox", { name: "Write a reply" });
  await reply.fill("Please share the next step.");
  await workspace.getByRole("button", { name: "Send", exact: true }).click();
  await expect(workspace.getByRole("alert")).toContainText("Reply temporarily unavailable.");
  await expect(reply).toHaveValue("Please share the next step.");

  fixture.allowReply();
  await workspace.getByRole("button", { name: "Send", exact: true }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(workspace.getByText("Reply sent.", { exact: true })).toBeVisible();
  await expect(workspace.getByRole("log")).toContainText("Please share the next step.");
  expect(fixture.replies).toEqual([{ content: "Please share the next step." }, { content: "Please share the next step." }]);
  await workspace.getByRole("button", { name: "Back to tickets" }).click();
  await expect(search).toBeFocused();
  await expect(status.getByRole("button", { name: "Awaiting you 0" })).toBeVisible();
  await status.getByRole("button", { name: "Closed 1" }).click();
  await queue.getByRole("button", { name: /Previous account question/ }).click();
  await expect(workspace.getByText(/This ticket is closed/)).toBeVisible();
  await expect(reply).toHaveCount(0);

  await page.getByRole("button", { name: "New ticket", exact: true }).click();
  const subject = workspace.getByRole("textbox", { name: "Subject" });
  await expect(subject).toBeFocused();
  await subject.fill("Invoice guidance");
  await workspace.getByRole("combobox", { name: "Priority" }).selectOption("HIGH");
  await workspace.getByRole("textbox", { name: "Message", exact: true }).fill("I need help finding this invoice.");
  await workspace.getByRole("button", { name: "Submit ticket" }).click();
  await expect(workspace.getByText("Ticket submitted.", { exact: true })).toBeVisible();
  await expect(workspace.getByRole("heading", { name: "Invoice guidance" })).toBeVisible();
  expect(fixture.submissions).toEqual([{ subject: "Invoice guidance", initialMessage: "I need help finding this invoice.", priority: "HIGH" }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a tenant support reader can open a ticket without write controls", async ({ page, baseURL }) => {
  const fixture = await setupSupport(page, baseURL!, true);
  await page.goto("/dashboard/support");
  await expect(page.getByRole("log", { name: "Support conversation" })).toContainText("A response for Billing receipt");
  await expect(page.getByRole("button", { name: "New ticket", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Write a reply" })).toHaveCount(0);
  expect(fixture.submissions).toEqual([]);
  expect(fixture.replies).toEqual([]);
});
