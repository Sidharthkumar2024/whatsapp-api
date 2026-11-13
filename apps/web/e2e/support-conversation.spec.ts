import { expect, test } from "@playwright/test";

for (const admin of [false, true]) {
  test(`${admin ? "Platform support" : "Customer support"} refreshes the open thread without clearing a draft`, async ({ page, baseURL }) => {
    const role = admin ? "SUPER_ADMIN" : "BUSINESS_ADMIN";
    const listPath = admin ? "/api/v1/admin/support-tickets" : "/api/v1/support-tickets";
    const createdAt = "2026-11-13T12:00:00.000Z";
    const ticket = {
      id: "active-ticket", subject: "Need help with WhatsApp", status: "OPEN", priority: "MEDIUM", createdAt,
      updatedAt: createdAt, lastRepliedAt: null, resolvedAt: null, tenant: { id: "support-workspace", name: "Support workspace" },
      _count: { messages: 1 },
    };
    let reads = 0;
    let hasNewMessage = false;
    let closed = false;
    let otherReads = 0;
    const messages = Array.from({ length: 20 }, (_, index) => ({
      id: `m-${index}`, senderType: "CUSTOMER", content: `Existing message ${index + 1}`, createdAt, internalNote: false,
    }));
    const newMessage = { id: "new-message", senderType: admin ? "CUSTOMER" : "PARTNER", content: "New reply from the other side", createdAt, internalNote: false };

    await page.clock.install();
    await page.addInitScript(() => localStorage.setItem("nx_access", "support-thread-fixture"));
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
      if (path === "/api/v1/auth/me") return success({ user: { id: "operator", tenantId: admin ? null : "support-workspace", name: "Operator", email: "operator@example.test", role } });
      if (path === listPath) {
        const items = [ticket, { ...ticket, id: "other-ticket", subject: "Other ticket" }];
        return success(admin ? { items, pagination: { page: 1, limit: 50, total: 2, totalPages: 1 } } : items);
      }
      if (path === `${listPath}/active-ticket`) {
        reads++;
        return success({ ...ticket, status: closed ? "CLOSED" : "OPEN", messages: hasNewMessage ? [...messages, newMessage] : messages });
      }
      if (path === `${listPath}/other-ticket`) otherReads++;
      if (path === "/api/v1/conversations/unread-count" || path === "/api/v1/notifications/unread-count") return success({ count: 0 });
      return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
    });

    await page.goto(admin ? "/platform-support" : "/dashboard/support");
    const log = page.getByRole("log", { name: admin ? "Ticket conversation" : "Support conversation" });
    const composer = page.getByRole("textbox", { name: admin ? "Reply to customer" : "Write a reply", exact: true });
    await expect(log.getByText("Existing message 20", { exact: true })).toBeVisible();
    await composer.fill("This draft stays here");
    await log.evaluate((element) => { element.scrollTop = 0; });
    await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBe(0);
    hasNewMessage = true;
    await page.clock.runFor(10_050);
    await expect(log.getByText(newMessage.content)).toHaveCount(1);
    await expect(composer).toHaveValue("This draft stays here");
    await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBe(0);
    expect(otherReads).toBe(0);

    closed = true;
    await page.clock.runFor(10_050);
    if (admin) await expect(page.getByRole("combobox", { name: "Ticket status" })).toHaveValue("CLOSED");
    else await expect(page.getByText(/This ticket is closed/)).toBeVisible();
    const readsWhenClosed = reads;
    await page.clock.runFor(20_100);
    expect(reads).toBe(readsWhenClosed);
  });
}
