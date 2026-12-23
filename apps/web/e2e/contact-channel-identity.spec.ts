import { expect, test, type Page } from "@playwright/test";

const common = { id: "channel-contact", name: "Mira", email: null, tags: [], optedOut: false, optedOutAt: null, lifecycleStage: "LEAD", createdAt: "2026-12-02T00:00:00.000Z" };

async function fixture(page: Page, baseURL: string, channel: string, options: { agent?: boolean; noConversation?: boolean } = {}) {
  const phoneNumber = channel === "WHATSAPP" ? "+12025550101" : `${channel.toLowerCase()}:account:sender`;
  const contact = { ...common, phoneNumber, channel, source: channel };
  const sources: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => { localStorage.setItem("nx_access", "channel-contact-fixture"); });
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "workspace", role: options.agent ? "AGENT" : "BUSINESS_ADMIN", name: "Operator", email: "operator@example.test" }, features: { channelTelegram: channel === "TELEGRAM" } });
    if (url.pathname === "/api/v1/contacts") {
      const source = url.searchParams.get("source") ?? "";
      if (source) sources.push(source);
      const data = url.searchParams.has("tag") || (source && source !== channel) ? [] : [contact];
      return route.fulfill({ headers, json: { success: true, data, pagination: { total: data.length, page: 1, limit: 10, totalPages: 1 } } });
    }
    if (url.pathname === `/api/v1/contacts/${contact.id}`) return ok({ ...contact, conversations: options.noConversation ? [] : [
      ...(channel === "WHATSAPP" ? [] : [{ id: "other-channel-thread", channel: "WHATSAPP" }]),
      { id: "permitted-thread", channel },
    ] });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  return { contact, sources };
}

for (const [channel, label] of [["INSTAGRAM", "Instagram account"], ["FACEBOOK", "Facebook Messenger account"], ["WEBCHAT", "Website visitor"], ["TELEGRAM", "Telegram chat"]]) {
  test(`Contacts opens the permitted ${channel} conversation in its channel scope`, async ({ page, baseURL }) => {
    const { contact } = await fixture(page, baseURL!, channel);
    await page.goto("/contacts");
    const row = page.getByRole("row").filter({ hasText: contact.name });
    await expect(row.getByRole("cell", { name: label, exact: true })).toBeVisible();
    await expect(row).not.toContainText(contact.phoneNumber);
    await row.getByRole("button", { name: "Message", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/inbox\\?conversation=permitted-thread&channel=${channel}$`));
  });
}

test("Contacts offers each inbound source and sends the chosen filter", async ({ page, baseURL }) => {
  const { sources } = await fixture(page, baseURL!, "INSTAGRAM");
  await page.goto("/contacts");
  for (const source of ["INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM", "CTWA"]) {
    await page.getByRole("combobox", { name: "Filter by lead source" }).selectOption(source);
    await expect.poll(() => sources.includes(source)).toBe(true);
  }
});

test("Telegram source filter preserves its identity label and opens the permitted Telegram thread", async ({ page, baseURL }) => {
  const { contact, sources } = await fixture(page, baseURL!, "TELEGRAM"); await page.goto("/contacts");
  await page.getByRole("combobox", { name: "Filter by lead source", exact: true }).selectOption({ label: "Telegram" });
  await expect.poll(() => sources.includes("TELEGRAM")).toBe(true);
  const row = page.getByRole("row").filter({ hasText: contact.name });
  await expect(row.getByRole("cell", { name: "Telegram chat", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "Telegram", exact: true })).toBeVisible(); await expect(row).not.toContainText(contact.phoneNumber);
  await row.getByRole("button", { name: "Message", exact: true }).click(); await expect(page).toHaveURL(/\/inbox\?conversation=permitted-thread&channel=TELEGRAM$/);
});

test("Contacts preserves the WhatsApp phone and destination", async ({ page, baseURL }) => {
  const { contact } = await fixture(page, baseURL!, "WHATSAPP");
  await page.goto("/contacts");
  const row = page.getByRole("row").filter({ hasText: contact.name });
  await expect(row.getByRole("cell", { name: contact.phoneNumber, exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Message", exact: true }).click();
  await expect(page).toHaveURL(/\/inbox\?conversation=permitted-thread$/);
});

test("An Agent opens a permitted social conversation in the Agent Inbox", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "FACEBOOK", { agent: true });
  await page.goto("/contacts");
  await page.getByRole("row").filter({ hasText: "Mira" }).getByRole("button", { name: "Message", exact: true }).click();
  await expect(page).toHaveURL(/\/agent\/inbox\?conversation=permitted-thread&channel=FACEBOOK$/);
});

test("Contacts cannot open a conversation omitted by the permission-scoped API", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "INSTAGRAM", { noConversation: true });
  await page.goto("/contacts");
  await page.getByRole("row").filter({ hasText: "Mira" }).getByRole("button", { name: "Message", exact: true }).click();
  await expect(page.getByText("No conversation is available for Mira.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/contacts$/);
});
