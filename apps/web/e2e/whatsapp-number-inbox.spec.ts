import { expect, test, type Page } from "@playwright/test";

const number = {
  id: "ckv89xei00001siv2n7bfqwgg",
  phoneNumberId: "21002",
  displayPhoneNumber: "+1 202 555 0102",
  label: "Support line",
  wabaId: "10001",
  isPrimary: false,
  status: "ACTIVE",
  hasOwnToken: false,
};
const ticketsPath = "/api/v1/support-tickets";
const existingTicket = {
  id: "ticket-existing", subject: "Existing ticket", status: "OPEN", priority: "MEDIUM",
  lastRepliedAt: null, createdAt: "2026-11-09T12:00:00Z", updatedAt: "2026-11-09T12:00:00Z", _count: { messages: 1 },
};

function conversation(id: string, name: string) {
  return { id, contact: { id: `contact-${id}`, name, phoneNumber: "+12025550101" }, messages: [], agent: null, channel: "WHATSAPP" };
}

async function mockInbox(page: Page, baseURL: string, role: "BUSINESS_ADMIN" | "AGENT" = "BUSINESS_ADMIN") {
  const queries: URLSearchParams[] = [];
  const ticketWrites: Array<{ subject: string; initialMessage: string; priority: string }> = [];
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-inbox-access"));
  await page.routeWebSocket((url) => url.pathname.startsWith("/realtime"), (socket) => socket.close());
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      if (url.origin === origin && !url.pathname.startsWith("/realtime")) await route.continue();
      else await route.abort();
      return;
    }

    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const missing = (message: string) => route.fulfill({ headers, status: 404, json: { success: false, error: { code: "NOT_FOUND", message } } });

    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role } });
      case "/api/v1/whatsapp/config":
        return success({ wabaId: null, phoneNumberId: null, hasAccessToken: false });
      case "/api/v1/whatsapp/embedded-signup/config":
        return success(null);
      case "/api/v1/whatsapp/numbers":
        return success([number]);
      case "/api/v1/whatsapp/numbers/capacity":
        return success({ limit: 3, used: 1 });
      case `/api/v1/whatsapp/numbers/${number.id}/health`:
        return success({ status: "unavailable", reason: "meta_unavailable", checkedAt: "2026-11-09T12:00:00Z", rawGraphPayload: "mock-raw-graph-debug" });
      case ticketsPath:
        if (request.method() === "POST") {
          ticketWrites.push(request.postDataJSON());
          return success({ id: "ticket-new" });
        }
        return success([existingTicket]);
      case `${ticketsPath}/ticket-new`:
        return success({ ...existingTicket, id: "ticket-new", subject: ticketWrites[0]?.subject, messages: [] });
      case "/api/v1/conversations": {
        const query = url.searchParams;
        queries.push(query);
        const target = query.get("wabaNumberId");
        if (target && target !== number.id) return missing("WhatsApp number not found.");
        if (target) return success([conversation("number", "Support line contact")]);
        if (query.get("assignedToMe") === "true") return success([conversation("assigned", "Assigned contact")]);
        return success([conversation("all", "Other line contact")]);
      }
      default:
        return missing("Outside this fixture.");
    }
  });
  return { queries, ticketWrites };
}

test("Open inbox scopes the list to the number row, and All chats clears the scope", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!);
  await page.goto("/whatsapp-settings");
  const openInbox = page.getByRole("link", { name: "Open inbox", exact: true });
  await expect(openInbox).toHaveAttribute("href", `/inbox?number=${number.id}`);
  await openInbox.click();

  await expect(page).toHaveURL(new URL(`/inbox?number=${number.id}`, baseURL).toString());
  await expect(page.getByText("Chats for this WhatsApp number")).toBeVisible();
  await expect(page.getByText("Support line contact", { exact: true })).toBeVisible();
  await expect(page.getByText("Other line contact", { exact: true })).toBeHidden();
  expect(queries.length).toBeGreaterThan(0);
  expect(queries.every((query) => query.get("wabaNumberId") === number.id && query.get("includePrimaryFallback") === "true")).toBe(true);

  await page.getByRole("link", { name: "All chats", exact: true }).click();
  await expect(page).toHaveURL(new URL("/inbox", baseURL).toString());
  await expect(page.getByText("Other line contact", { exact: true })).toBeVisible();
  await expect(page.getByText("Chats for this WhatsApp number")).toBeHidden();
  expect(queries.at(-1)?.has("wabaNumberId")).toBe(false);
  expect(queries.at(-1)?.has("includePrimaryFallback")).toBe(false);
});

test("an unavailable number shows the scoped error and does not fetch all chats", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!);
  await page.goto("/inbox?number=unavailable-number");
  await expect(page.getByRole("alert").filter({ hasText: "WhatsApp number not found." })).toBeVisible();
  await expect(page.getByText("Chats for this WhatsApp number")).toBeVisible();
  await expect(page.getByText("Other line contact", { exact: true })).toBeHidden();
  expect(queries.length).toBeGreaterThan(0);
  expect(queries.every((query) => query.get("wabaNumberId") === "unavailable-number" && query.get("includePrimaryFallback") === "true")).toBe(true);
});

test("Agent inbox requests only assigned conversations even with a number query", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!, "AGENT");
  for (const path of ["/agent/inbox", "/inbox"]) {
    const before = queries.length;
    await page.goto(`${path}?number=${number.id}`);
    await expect(page.getByText("Assigned contact", { exact: true })).toBeVisible();
    await expect(page.getByText("Chats for this WhatsApp number")).toBeHidden();
    expect(queries.length).toBeGreaterThan(before);
  }
  expect(queries.every((query) => query.get("assignedToMe") === "true" && !query.has("wabaNumberId") && !query.has("includePrimaryFallback"))).toBe(true);
});

test("Report this opens an editable diagnostic draft and submits only on demand", async ({ page, baseURL }) => {
  const { ticketWrites } = await mockInbox(page, baseURL!);
  await page.goto("/whatsapp-settings");
  const report = page.getByRole("link", { name: "Report this" });
  await expect(report).toHaveCount(0);
  await page.getByRole("button", { name: "Health check" }).click();
  await expect(page.getByText("Meta health is currently unavailable for this number.")).toBeVisible();
  await expect(report).toHaveAttribute("href", `/dashboard/support?numberHealthReport=${number.id}`);
  await report.click();

  const subject = page.getByRole("textbox", { name: "Subject" });
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(subject).toHaveValue("WhatsApp number health");
  await expect(message).toHaveValue(`Workspace number reference: ${number.id}\n\n`);
  await expect(page.getByText("Existing ticket", { exact: true })).toBeVisible();
  expect(ticketWrites).toEqual([]);

  await subject.fill("WhatsApp delivery issue");
  const draft = `Workspace number reference: ${number.id}\nI cannot check delivery status.`;
  await message.fill(draft);
  expect(ticketWrites).toEqual([]);
  await page.getByRole("button", { name: "Submit ticket" }).click();
  await expect(page.getByRole("heading", { name: "WhatsApp delivery issue" })).toBeVisible();
  expect(ticketWrites).toEqual([{ subject: "WhatsApp delivery issue", initialMessage: draft, priority: "MEDIUM" }]);
});

test("a raw Meta phone ID or unknown workspace number cannot prefill a support draft", async ({ page, baseURL }) => {
  const { ticketWrites } = await mockInbox(page, baseURL!);
  for (const id of [number.phoneNumberId, "ckv89xei00002siv2n7bfqwgg"]) {
    await page.goto(`/dashboard/support?numberHealthReport=${id}`);
    await expect(page.getByRole("alert").filter({ hasText: "This WhatsApp number is unavailable for a support report." })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Subject" })).toHaveCount(0);
  }
  expect(ticketWrites).toEqual([]);
});
