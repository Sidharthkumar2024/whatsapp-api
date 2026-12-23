import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { expandSidebar } from "./helpers";

type Role = "BUSINESS_ADMIN" | "TEAM_LEAD" | "AGENT" | "SUPER_ADMIN";
type Fixture = (request: Request, url: URL, reply: (data: unknown, status?: number) => Promise<void>) => Promise<void> | undefined;

const timestamp = "2026-01-15T12:00:00.000Z";

async function workspaceFixture(page: Page, baseURL: string | undefined, role: Role, fixture: Fixture, platformRole?: "OWNER" | "AUDITOR") {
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
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (data: unknown, status = 200) => route.fulfill({
      headers, status,
      json: status >= 400 ? { success: false, error: { message: data } } : { success: true, data },
    });
    if (url.pathname === "/api/v1/auth/me") {
      return reply({ user: { id: "fixture-user", tenantId: "fixture-tenant", name: "Fixture user", email: "user@example.test", role, platformRole } });
    }
    const result = fixture(request, url, reply);
    if (result) return result;
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
}

test("Customer Settings reflects the current role and blocks owner-only integration and platform routes", async ({ page, baseURL }) => {
  const blockedReads: string[] = [];
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (_request, { pathname }) => {
    if (pathname.startsWith("/api/v1/integrations") || pathname.startsWith("/api/v1/admin/google-login-config") || pathname.startsWith("/api/v1/call-assistants")) {
      blockedReads.push(pathname);
    }
    return undefined;
  });
  await page.goto("/dashboard/settings");
  const settingsNav = page.getByRole("navigation", { name: "Portal navigation" });
  await expandSidebar(page);
  await expect(settingsNav.getByRole("link", { name: "Account profile", exact: true })).toBeVisible();
  await expect(settingsNav.getByRole("link", { name: "Security", exact: true })).toBeVisible();
  for (const href of ["/dashboard/billing", "/dashboard/wallet", "/whatsapp-settings", "/dashboard/integrations", "/settings/support-access", "/call-assistants"]) {
    await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
  }
  for (const path of ["/dashboard/integrations", "/google-login-config", "/call-assistants"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(settingsNav).toBeVisible();
  }
  expect(blockedReads).toEqual([]);
});

test("Contact groups search the full tenant directory before adding a member", async ({ page, baseURL }) => {
  const recent = { id: "recent", name: "Recent contact", phoneNumber: "+15550000001" };
  const older = { id: "older", name: "Older contact", phoneNumber: "+15550000002" };
  const writes: unknown[] = [];
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, url, reply) => {
    if (url.pathname === "/api/v1/contact-groups") {
      return reply([{ id: "example", name: "Example group", color: "#64748b", memberCount: writes.length }]);
    }
    if (url.pathname === "/api/v1/contacts") {
      return reply(url.searchParams.get("search") === "Older contact" ? [older] : [recent]);
    }
    if (url.pathname === "/api/v1/contact-groups/example/members") {
      if (request.method() === "POST") {
        writes.push(request.postDataJSON());
        return reply(null);
      }
      return reply(writes.length ? [{ ...older, contactId: older.id }] : []);
    }
  });
  await page.goto("/contact-groups");
  await page.getByRole("button", { name: "Members", exact: true }).click();
  await expect(page.getByText("Recent contact", { exact: false })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search contacts to add" }).fill("Older contact");
  const olderContact = page.getByRole("checkbox", { name: /Older contact/ });
  await olderContact.check();
  await page.getByRole("button", { name: "Add 1 selected", exact: true }).click();
  await expect(olderContact).toHaveCount(0);
  await expect(page.getByText("Current (1)")).toBeVisible();
  expect(writes).toEqual([{ contactIds: [older.id] }]);
});

test("The business owner keeps the account, integration, and support access controls", async ({ page, baseURL }) => {
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (_request, { pathname }, reply) => {
    if (pathname === "/api/v1/call-assistants") return reply([{ id: "example", name: "Example assistant", role: null, voiceProvider: "ELEVENLABS", voiceId: null, tools: [], status: "LIVE" }]);
    if (pathname === "/api/v1/call-assistants/stats") return reply({ total: 1, live: 1, draft: 0, paused: 0 });
  });
  await page.goto("/dashboard/settings");
  const nav = page.getByRole("navigation", { name: "Portal navigation" });
  await expandSidebar(page);
  await expect(nav.getByRole("link", { name: "WhatsApp numbers", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Billing", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Integrations", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Support access", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "AI call assistants", exact: true }).click();
  await expect(page).toHaveURL(/\/call-assistants$/);
  await expect(page.getByRole("heading", { name: "AI Call Assistants", exact: true })).toBeVisible();
  await expect(page.getByText("Live AI calling and recording are currently unavailable.", { exact: false })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Configuration status for Example assistant" }).locator("option:checked")).toHaveText("Configured");
});

test("Shopify setup shows supported order triggers and opens a credential-free OAuth dialog", async ({ page, baseURL }) => {
  let oauthRequests = 0;
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/integrations/catalog") {
      return reply([{
        provider: "SHOPIFY", name: "Shopify", category: "ecommerce", authType: "oauth",
        description: "Order events", supportedDirections: ["IMPORT"], codeComplete: true,
      }, {
        provider: "WOOCOMMERCE", name: "WooCommerce", category: "ecommerce", authType: "webhook",
        description: "WooCommerce order events", supportedDirections: ["IMPORT"], codeComplete: true,
      }]);
    }
    if (pathname === "/api/v1/integrations") return reply([]);
    if (pathname === "/api/v1/integrations/oauth/readiness") return reply({ SHOPIFY: false });
    if (pathname === "/api/v1/chatbot" || pathname === "/api/v1/flows" || pathname === "/api/v1/flow-templates") return reply([]);
    if (pathname === "/api/v1/integrations/oauth/start" && request.method() === "POST") {
      oauthRequests += 1;
      return reply({});
    }
    return undefined;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/integrations");
  await expect(page.getByText("Order created", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Order paid", { exact: true })).toBeVisible();
  const shopify = page.getByRole("heading", { name: "Shopify", exact: true }).locator("xpath=ancestor::section[1]");
  const woocommerce = page.getByRole("heading", { name: "WooCommerce", exact: true }).locator("xpath=ancestor::section[1]");
  await shopify.getByText("Set up automation", { exact: true }).click();
  await woocommerce.getByText("Set up automation", { exact: true }).click();
  const shopifyAutomation = shopify.getByRole("link", { name: "Chatbot library", exact: true });
  await expect(shopifyAutomation).toHaveAttribute("href", "/chatbot");
  await expect(woocommerce.getByRole("link", { name: "Chatbot library", exact: true })).toHaveAttribute("href", "/chatbot");
  await shopify.getByText("Setup instructions", { exact: true }).click();
  await expect(shopify.getByText(/The signed webhook URL below remains available for manual setup/)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/integrations$/);
  const connect = shopify.getByRole("button", { name: "Connect", exact: true });
  await connect.click();
  const dialog = page.getByRole("dialog", { name: "Connect Shopify" });
  await expect(dialog.getByLabel("Shopify store domain")).toBeFocused();
  await expect(dialog.locator('input[type="password"]')).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Continue with Shopify" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(connect).toBeFocused();
  await shopifyAutomation.click();
  await expect(page).toHaveURL(/\/chatbot$/);
  await expect(page.getByRole("heading", { name: "Automation", exact: true })).toBeVisible();
  await page.goto("/flows");
  await expect(page.getByRole("heading", { name: "Flows", exact: true })).toBeVisible();
  expect(oauthRequests).toBe(0);
});

test("Quick replies insert variables at the caret and save the unexpanded text", async ({ page, baseURL }) => {
  const writes: unknown[] = [];
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/canned-replies/number-options") return reply({ numbers: [], canUseAll: true });
    if (pathname !== "/api/v1/canned-replies") return;
    if (request.method() === "POST") {
      const draft = request.postDataJSON();
      writes.push(draft);
      return reply({ id: "reply-personal", ...draft }, 201);
    }
    return reply([]);
  });
  await page.goto("/canned-replies");
  await page.getByRole("button", { name: "New quick reply", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New quick reply" });
  await expect(dialog.getByLabel("Shortcut", { exact: true })).toBeFocused();
  await dialog.getByLabel("Shortcut", { exact: true }).fill("/personal");
  await dialog.getByLabel("Name", { exact: true }).fill("Personal greeting");
  const first = page.getByRole("textbox", { name: "Message 1", exact: true });
  await first.fill("Hi there, this is {{agent_name}}.");
  await first.evaluate((input: HTMLTextAreaElement) => input.setSelectionRange(3, 8));
  await dialog.getByRole("button", { name: "Insert variable", exact: true }).click();
  await page.getByRole("button", { name: "Insert {{first_name}} in message 1", exact: true }).click();
  await expect(first).toBeFocused();
  await expect(first).toHaveValue("Hi {{first_name}}, this is {{agent_name}}.");
  expect(await first.evaluate((input: HTMLTextAreaElement) => input.selectionStart)).toBe("Hi {{first_name}}".length);

  await page.getByRole("button", { name: "Add message", exact: true }).click();
  await page.getByRole("textbox", { name: "Message 2", exact: true }).fill("{{name}} at {{phone}}: {{custom}}.");
  const preview = page.getByRole("region", { name: "WhatsApp preview" });
  await expect(preview).toContainText("Hi Asha, this is Priya.");
  await expect(preview).toContainText("Asha Rao at +91 98100 00000: {{custom}}.");
  expect(writes).toEqual([]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes).toEqual([{
    shortcut: "/personal", title: "Personal greeting", mode: "EDIT", wabaNumberIds: [],
    steps: [{ type: "text", text: "Hi {{first_name}}, this is {{agent_name}}." }, { type: "text", text: "{{name}} at {{phone}}: {{custom}}." }],
  }]);
});

test("Quick replies search, order and edit preserve the separate create draft", async ({ page, baseURL }) => {
  const path = "/api/v1/canned-replies";
  let replies = [
    { id: "reply-hours", shortcut: "/hours", title: "Opening hours", body: "Open Monday through Saturday." },
    { id: "reply-shipping", shortcut: "/ship", title: "Delivery estimate", body: "Expect your parcel tomorrow.", additionalMessages: ["Tracking is available."] },
  ];
  const edits: unknown[] = [];
  const creates: unknown[] = [];
  await page.addInitScript(() => {
    if (sessionStorage.getItem("quick-reply-legacy-fixture")) return;
    sessionStorage.setItem("quick-reply-legacy-fixture", "seeded");
    localStorage.setItem("nx_autosave:canned-replies-form:fixture-tenant:fixture-user", JSON.stringify({
      v: { shortcut: "/legacy-draft", title: "Legacy draft", body: "Restore this older saved body." },
      savedAt: Date.now(),
    }));
  });
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (request, { pathname }, reply) => {
    if (pathname === `${path}/number-options`) return reply({ numbers: [], canUseAll: true });
    if (pathname === path && request.method() === "GET") return reply(replies);
    if (pathname === path && request.method() === "POST") {
      const draft = request.postDataJSON();
      creates.push(draft);
      const created = { id: "reply-new", ...draft, body: draft.steps[0].text, additionalMessages: draft.steps.slice(1).map((step: { text: string }) => step.text) };
      replies = [...replies, created];
      return reply(created, 201);
    }
    if (pathname === `${path}/reply-hours` && request.method() === "PATCH") {
      const edit = request.postDataJSON();
      edits.push(edit);
      if (edits.length === 1) return reply("That shortcut is already in use.", 409);
      const updated = { id: "reply-hours", ...edit, body: edit.steps[0].text, additionalMessages: edit.steps.slice(1).map((step: { text: string }) => step.text) };
      replies = [updated, replies[1]];
      return reply(updated);
    }
  });

  await page.goto("/reports/overview");
  await expandSidebar(page);
  await page.getByRole("link", { name: "Quick replies", exact: true }).click();
  await expect(page).toHaveURL(/\/canned-replies$/);
  await expect(page.getByRole("heading", { name: "Quick replies", exact: true })).toBeVisible();
  const hours = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Edit \/(?:hours|opening-hours)$/ }) });
  const shipping = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Edit /ship", exact: true }) });
  const search = page.getByRole("searchbox", { name: "Search quick replies" });
  await expect(hours).toBeVisible();
  await expect(shipping).toBeVisible();
  const deleteShipping = shipping.getByRole("button", { name: "Delete /ship", exact: true });
  await expect(deleteShipping).toHaveText("");
  await expect(deleteShipping).toHaveCSS("height", "40px");
  page.once("dialog", (dialog) => dialog.dismiss());
  await deleteShipping.click();
  await expect(shipping).toBeVisible();
  for (const value of ["OPENING", "/hours", "Saturday"]) {
    await search.fill(value);
    await expect(hours).toBeVisible();
    await expect(shipping).toHaveCount(0);
  }
  await search.fill("Tracking");
  await expect(shipping).toBeVisible();
  await expect(hours).toHaveCount(0);
  await search.fill("No result");
  await expect(page.getByText("No replies match your search.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toBeFocused();
  await expect(shipping).toBeVisible();

  const newReply = page.getByRole("button", { name: "New quick reply", exact: true });
  const editReply = page.getByRole("button", { name: "Edit /hours", exact: true });
  const shortcut = page.getByLabel("Shortcut", { exact: true });
  const title = page.getByLabel("Name", { exact: true });
  const message = (number: number) => page.getByRole("textbox", { name: `Message ${number}`, exact: true });
  const body = message(1);
  const addMessage = page.getByRole("button", { name: "Add message", exact: true });
  const removeMessage = (number: number) => page.getByRole("button", { name: `Remove message ${number}`, exact: true });
  const move = (number: number, direction: "up" | "down") =>
    page.getByRole("button", { name: `Move message ${number} ${direction}`, exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await newReply.click();
  await expect(shortcut).toHaveValue("legacy-draft");
  await expect(body).toHaveValue("Restore this older saved body.");
  await expect(message(2)).toHaveCount(0);
  await shortcut.fill("/draft");
  await title.fill("Create draft");
  await body.fill("Retain this create draft.");
  await addMessage.click();
  await expect(message(2)).toBeFocused();
  await message(2).fill("Retain the follow-up too.");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(newReply).toBeFocused();

  await editReply.click();
  await expect(shortcut).toBeFocused();
  await expect(shortcut).toHaveValue("hours");
  await expect(title).toHaveValue("Opening hours");
  await expect(body).toHaveValue("Open Monday through Saturday.");
  await expect(message(2)).toHaveCount(0);
  await expect(removeMessage(1)).toBeDisabled();
  await body.fill("Discard this edit.");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(edits).toHaveLength(0);

  await editReply.click();
  await expect(body).toHaveValue("Open Monday through Saturday.");
  await shortcut.fill("/BAD");
  expect(await shortcut.evaluate((field: HTMLInputElement) => field.validity.patternMismatch)).toBe(true);
  await save.click();
  expect(edits).toHaveLength(0);
  await shortcut.fill("/opening-hours");
  await body.fill("Open Monday through Friday.");
  await addMessage.click();
  await message(2).fill("   ");
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "Message 2 can’t be blank." })).toBeVisible();
  await expect(message(2)).toBeFocused();
  expect(edits).toHaveLength(0);
  await message(2).fill("Call us for holiday hours.");
  for (const number of [3, 4, 5]) {
    await addMessage.click();
    await expect(message(number)).toBeFocused();
  }
  await expect(addMessage).toBeDisabled();
  await expect(move(1, "up")).toBeDisabled();
  await expect(move(5, "down")).toBeDisabled();
  for (const number of [5, 4, 3]) await removeMessage(number).click();
  await expect(message(2)).toBeFocused();
  await move(1, "down").click();
  await expect(message(2)).toHaveValue("Open Monday through Friday.");
  await expect(message(2)).toBeFocused();
  await move(2, "up").click();
  await expect(body).toHaveValue("Open Monday through Friday.");
  await move(2, "up").click();
  await expect(body).toHaveValue("Call us for holiday hours.");
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "That shortcut is already in use." })).toBeVisible();
  await expect(shortcut).toHaveValue("opening-hours");
  await expect(body).toHaveValue("Call us for holiday hours.");
  await expect(message(2)).toHaveValue("Open Monday through Friday.");
  await save.click();
  await expect(hours.getByRole("listitem")).toHaveText(["Call us for holiday hours.", "Open Monday through Friday."]);
  await expect(page.getByRole("dialog", { name: "Edit quick reply", exact: true })).toHaveCount(0);
  expect(edits).toEqual(Array.from({ length: 2 }, () => ({
    shortcut: "/opening-hours", title: "Opening hours", mode: "EDIT", wabaNumberIds: [],
    steps: [{ type: "text", text: "Call us for holiday hours." }, { type: "text", text: "Open Monday through Friday." }],
  })));

  await page.reload();
  await page.getByRole("button", { name: "Edit /opening-hours", exact: true }).click();
  await expect(body).toHaveValue("Call us for holiday hours.");
  await expect(message(2)).toHaveValue("Open Monday through Friday.");
  await removeMessage(1).click();
  await expect(body).toBeFocused();
  await expect(body).toHaveValue("Open Monday through Friday.");
  await expect(message(2)).toHaveCount(0);
  await save.click();
  await expect(hours.getByRole("listitem")).toHaveCount(0);
  await expect(hours.getByText("Open Monday through Friday.")).toBeVisible();
  expect(edits[2]).toEqual({
    shortcut: "/opening-hours", title: "Opening hours", mode: "EDIT", wabaNumberIds: [], steps: [{ type: "text", text: "Open Monday through Friday." }],
  });

  await newReply.click();
  await expect(shortcut).toHaveValue("draft");
  await expect(title).toHaveValue("Create draft");
  await expect(body).toHaveValue("Retain this create draft.");
  await expect(message(2)).toHaveValue("Retain the follow-up too.");
  await save.click();
  await expect(page.getByRole("button", { name: "Edit /draft", exact: true })).toBeVisible();
  expect(creates).toEqual([{
    shortcut: "/draft", title: "Create draft", mode: "EDIT", wabaNumberIds: [],
    steps: [{ type: "text", text: "Retain this create draft." }, { type: "text", text: "Retain the follow-up too." }],
  }]);
  await newReply.click();
  await expect(shortcut).toHaveValue("");
  await expect(title).toHaveValue("");
  await expect(body).toHaveValue("");
  await expect(message(2)).toHaveCount(0);
});

test("Quick replies keep scoped numbers and the location request usable in a mobile dark dialog", async ({ page, baseURL }) => {
  const writes: unknown[] = [];
  await page.setViewportSize({ width: 390, height: 760 });
  await page.emulateMedia({ colorScheme: "dark" });
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/canned-replies/number-options") {
      return reply({ numbers: [{ id: "support", label: "Support", displayPhoneNumber: "+15551234567" }], canUseAll: false });
    }
    if (pathname !== "/api/v1/canned-replies") return;
    if (request.method() === "POST") {
      writes.push(request.postDataJSON());
      return reply({ id: "location-request" }, 201);
    }
    return reply([]);
  });

  await page.goto("/canned-replies");
  const opener = page.getByRole("button", { name: "New quick reply" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "New quick reply" });
  await expect(dialog).toHaveCSS("background-color", "rgb(20, 20, 22)");
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(760);
  await expect(dialog.getByRole("radio", { name: "All numbers" })).toBeDisabled();
  await expect(dialog.getByRole("radio", { name: "Choose numbers" })).toBeChecked();
  await expect(dialog.getByText("Choose numbers", { exact: true })).toHaveCSS("background-color", "rgb(22, 48, 31)");
  await dialog.getByLabel("Shortcut", { exact: true }).fill("location");
  await dialog.getByLabel("Name", { exact: true }).fill("Get customer location");
  await dialog.getByRole("combobox", { name: "Message 1 format" }).selectOption({ label: "Ask for location" });
  await dialog.getByRole("textbox", { name: "Message 1", exact: true }).fill("Share your location ");
  await dialog.getByRole("button", { name: "Insert emoji" }).click();
  await dialog.getByRole("button", { name: "Insert 📍 in message 1" }).click();
  await expect(dialog.getByRole("region", { name: "WhatsApp preview" })).toContainText("Share your location 📍");
  await expect(dialog.getByRole("region", { name: "WhatsApp preview" })).toContainText("Send location");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose at least one WhatsApp number.");
  expect(writes).toEqual([]);
  await dialog.getByRole("checkbox", { name: /Support/ }).check();
  await dialog.getByRole("radio", { name: "Send as is" }).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(writes).toEqual([{
    shortcut: "/location", title: "Get customer location", mode: "SEND", wabaNumberIds: ["support"],
    steps: [{ type: "location_request", text: "Share your location 📍" }],
  }]);
});

test("Platform Support keeps drafts and late responses with the selected ticket", async ({ page, baseURL }) => {
  const ticketsPath = "/api/v1/admin/support-tickets";
  const tickets = ["First", "Second", "Third"].map((name) => ({
    id: name.toLowerCase(),
    subject: `${name} ticket`,
    status: "OPEN",
    priority: "MEDIUM",
    tenant: { id: `${name}-tenant`, name: `${name} customer` },
    createdAt: timestamp,
    updatedAt: timestamp,
    lastRepliedAt: null,
    resolvedAt: null,
    _count: { messages: 0 },
    messages: [],
  }));
  let releaseDetail!: () => void;
  let releaseReply!: () => void;
  let finishDetail!: () => void;
  const delayedDetail = new Promise<void>((resolve) => { releaseDetail = resolve; });
  const delayedReply = new Promise<void>((resolve) => { releaseReply = resolve; });
  const detailFinished = new Promise<void>((resolve) => { finishDetail = resolve; });
  const replies: { path: string; body: unknown }[] = [];

  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (request, { pathname }, reply) => {
    if (pathname === ticketsPath) {
      return reply({ items: tickets, pagination: { page: 1, limit: 50, total: 3, totalPages: 1 } });
    }
    if (request.method() === "POST" && pathname.endsWith("/replies")) {
      replies.push({ path: pathname, body: request.postDataJSON() });
      return delayedReply.then(() => reply({ id: "saved-reply" }));
    }
    const ticket = tickets.find(({ id }) => pathname === `${ticketsPath}/${id}`);
    if (ticket?.id === "second") return delayedDetail.then(() => reply(ticket)).finally(finishDetail);
    if (ticket) return reply(ticket);
  }, "OWNER");

  await page.goto("/platform-support");
  const heading = (name: string) => page.getByRole("heading", { name: `${name} ticket`, level: 2 });
  const select = (name: string) => page.getByRole("button", { name: new RegExp(`${name} ticket`) }).click();
  const internalNote = page.getByRole("checkbox", { name: "Internal note (operators only)" });
  const publicReply = page.getByPlaceholder("Reply to customer…");

  await expect(heading("First")).toBeVisible();
  await internalNote.check();
  await page.getByPlaceholder("Internal note — visible only to operators").fill("Confidential first-ticket draft");
  const secondRequested = page.waitForRequest((request) => new URL(request.url()).pathname === `${ticketsPath}/second`);
  await select("Second");
  await secondRequested;
  await expect(heading("First")).toHaveCount(0);
  await expect(internalNote).toHaveCount(0);
  await select("Third");
  await expect(heading("Third")).toBeVisible();
  await expect(internalNote).not.toBeChecked();
  await expect(publicReply).toHaveValue("");

  releaseDetail();
  await detailFinished;
  await expect(heading("Third")).toBeVisible();
  await expect(heading("Second")).toHaveCount(0);

  await publicReply.fill("Reply for the third customer");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect.poll(() => replies.length).toBe(1);
  await select("First");
  await expect(heading("First")).toBeVisible();
  await publicReply.fill("New first-ticket draft");

  const listRefreshed = page.waitForResponse((response) => new URL(response.url()).pathname === ticketsPath);
  releaseReply();
  await listRefreshed;
  await expect(heading("First")).toBeVisible();
  await expect(publicReply).toHaveValue("New first-ticket draft");
  expect(replies).toEqual([{
    path: `${ticketsPath}/third/replies`,
    body: { content: "Reply for the third customer", internalNote: false },
  }]);
});

test("Platform WhatsApp Setup blocks blank writes after a read failure and reports a successful save accurately", async ({ page, baseURL }) => {
  const writes: unknown[] = [];
  let canLoad = false;
  const url = "https://platform.example.test";
  const settings = {
    webUrl: url, apiUrl: "https://api.example.test", metaAppId: "existing-app", metaConfigId: "existing-signup",
    hasMetaWebhookVerifyToken: true, hasMetaAppSecret: true,
    reviewRequest: { enabled: true, wabaId: "existing-waba", phoneNumberId: "existing-number", hasAccessToken: true, templateIds: [] },
    whatsappNotifications: { enabled: false, loginAlertTemplateId: null, inboundReplyTemplateId: null, reportReadyTemplateId: null },
    effective: { webUrl: url, apiUrl: "https://api.example.test" },
  };
  const overview = {
    readiness: { status: "READY", missing: [], appIdConfigured: true, appSecretConfigured: true, embeddedSignupConfigured: true, webhookVerifyTokenConfigured: true, webhookHttpsReady: true },
    endpoints: { graphApiBase: "https://meta.example.test", webhookCallbackUrl: "https://api.example.test/webhook", customerSetupUrl: `${url}/whatsapp-settings` },
    permissions: [], workspaces: { total: 0, connected: 0, pending: 0, needsAttention: 0, tokenExpiring: 0, qualityAtRisk: 0 },
    routing: { configured: 0, active: 0, openIncidents: 0 },
  };
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/admin/platform-settings" && request.method() === "PUT") {
      writes.push(request.postDataJSON());
      return reply({ ...settings, webUrl: "https://updated.example.test" });
    }
    if (pathname === "/api/v1/admin/platform-settings") return canLoad ? reply(settings) : reply("Settings read failed.", 503);
    if (pathname === "/api/v1/admin/platform-settings/whatsapp-overview") return writes.length ? reply("Overview unavailable.", 503) : reply(overview);
    if (pathname === "/api/v1/templates") return reply([]);
  }, "OWNER");

  await page.goto("/platform-settings");
  const save = page.getByRole("button", { name: "Save settings", exact: true });
  await expect(page.getByText("Settings read failed.", { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  expect(writes).toEqual([]);

  canLoad = true;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByLabel("Web URL (frontend)")).toHaveValue(url);
  await expect(save).toBeEnabled();
  await page.getByLabel("Web URL (frontend)").fill("https://updated.example.test");
  await save.click();
  await expect(page.getByText("WhatsApp API settings saved. Refresh to reload the connection overview.", { exact: true })).toBeVisible();
  expect(writes).toEqual([expect.objectContaining({
    webUrl: "https://updated.example.test", apiUrl: settings.apiUrl,
    metaAppId: "existing-app", metaConfigId: "existing-signup", whatsappNotificationsEnabled: false,
  })]);
  // Reviews owns its sender settings separately; saving Meta app setup must not overwrite them or blank saved secrets.
  expect(Object.keys(writes[0] as Record<string, unknown>)).not.toContain("reviewRequestEnabled");
  expect(Object.keys(writes[0] as Record<string, unknown>).some(key => key.startsWith("reviewRequest"))).toBe(false);
  expect(writes[0]).not.toHaveProperty("metaAppSecret");
  expect(writes[0]).not.toHaveProperty("metaWebhookVerifyToken");
});

test("A platform auditor can read Google and email configuration without edit controls", async ({ page, baseURL }) => {
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (_request, { pathname }, reply) => {
    if (pathname === "/api/v1/admin/google-login-config") return reply({
      clientId: "fixture.apps.googleusercontent.com", allowedDomains: "example.test", enabled: true,
      hasSecret: true, secretLast4: "1234", redirectUri: "https://api.example.test/api/v1/auth/google/callback",
    });
    if (pathname === "/api/v1/admin/smtp-config") return reply({
      host: "smtp.example.test", port: 587, secure: false, username: "noreply@example.test",
      fromEmail: "noreply@example.test", fromName: "Nexa Flow", otpSubject: "Verification code",
      otpTemplate: "{{code}}", enabled: true, hasPassword: true, passwordLast4: "1234",
    });
  }, "AUDITOR");
  await page.goto("/google-login-config");
  await expect(page.getByLabel("Client ID")).toHaveValue("fixture.apps.googleusercontent.com");
  await expect(page.getByRole("button", { name: "Save configuration" })).toBeDisabled();
  await expect(page.getByLabel("Client secret")).toHaveValue("");
  await page.goto("/smtp-config");
  await expect(page.getByLabel("SMTP host")).toHaveValue("smtp.example.test");
  await expect(page.getByRole("button", { name: "Save configuration" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send test" })).toBeDisabled();
});

test("AI routing cannot save defaults until the saved settings have loaded", async ({ page, baseURL }) => {
  const writes: unknown[] = [];
  let available = false;
  const storedSettings = {
    enabled: false, defaultProvider: "Anthropic", textModel: "stored-model", embeddingsModel: "stored-embeddings",
    defaultLanguage: "Hindi", defaultTone: "Direct", creativity: "Balanced", maxInputLength: 240, maxOutputLength: 480,
  };
  await workspaceFixture(page, baseURL, "SUPER_ADMIN", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/admin/ai-routing/settings") {
      if (request.method() === "PUT") {
        writes.push(request.postDataJSON());
        return reply(request.postDataJSON());
      }
      return available ? reply(storedSettings) : reply("AI settings read failed.", 503);
    }
    if (pathname === "/api/v1/admin/ai-routing" || pathname === "/api/v1/ai-providers") return reply([]);
  }, "OWNER");

  await page.goto("/ai-routing");
  const save = page.getByRole("button", { name: "Save global settings" });
  await expect(page.getByRole("alert").filter({ hasText: "AI settings read failed." })).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save routing" })).toBeDisabled();
  expect(writes).toEqual([]);

  available = true;
  await page.getByRole("button", { name: "Retry loading" }).click();
  const model = page.getByLabel("Text baseline model");
  await expect(model).toHaveValue("stored-model");
  await expect(save).toBeEnabled();
  await model.fill("updated-model");
  await save.click();
  await expect(page.getByText("Global AI settings saved.", { exact: true })).toBeVisible();
  expect(writes).toEqual([{ ...storedSettings, textModel: "updated-model" }]);
});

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
  const imported = { ...contact, id: "fixture-import", name: "Imported Fixture", source: "IMPORT", optedOutAt: null };
  let optedOut = true;
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname, searchParams }, reply) => {
    if (pathname === "/api/v1/contacts") {
      const current = { ...contact, optedOut, optedOutAt: optedOut ? timestamp : null,
        optInSource: optedOut ? null : "manual", optedInAt: optedOut ? null : timestamp };
      return reply(searchParams.get("source") === "MANUAL" ? [current] : [current, imported]);
    }
    if (pathname === `/api/v1/contacts/${contact.id}/opt-in` && request.method() === "POST") {
      requests.push({ path: pathname, body: request.postDataJSON() });
      optedOut = false;
      return reply({ changed: true });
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
  const importedRow = page.getByRole("row").filter({ hasText: imported.name });
  const badge = await importedRow.getByText("Opted out", { exact: true }).boundingBox();
  const reOptIn = await importedRow.getByRole("button", { name: "Re-opt-in" }).boundingBox();
  expect(badge).not.toBeNull();
  expect(reOptIn).not.toBeNull();
  const inlineGap = reOptIn!.x - badge!.x - badge!.width;
  const wrappedGap = reOptIn!.y - badge!.y - badge!.height;
  expect(Math.max(inlineGap, wrappedGap)).toBeGreaterThanOrEqual(6);
  await page.getByTitle("Filter by lead source").selectOption("MANUAL");
  await expect(page.getByText(imported.name, { exact: true })).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: contact.name });
  await expect(row.getByText("Opted out", { exact: true })).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await row.getByRole("button", { name: "Re-opt-in" }).click();
  expect(requests).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Re-opt-in" }).click();
  await expect(row.getByText("Added by hand", { exact: true })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Inbox reports", exact: true })).toBeVisible();
  await expect(page.getByText("8", { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: "Team", exact: true }).click();
  await expect(page).toHaveURL(/\/reports\/team$/, { timeout: 15000 });
  const row = page.getByRole("row").filter({ hasText: "Care Fixture" });
  await expect(row.getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await page.locator("select").filter({ has: page.getByRole("option", { name: "Last 30 days" }) }).selectOption("30");
  await expect(row.getByRole("cell", { name: "16", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "1m 15s", exact: true })).toBeVisible();
  expect([...new Set(daysRequested)]).toEqual([7, 30]);
});

test("Inbox Reports CSV downloads the selected date range and number and retries an export failure", async ({ page, baseURL }) => {
  const exports: Array<{ days: string | null; wabaNumberId: string | null; authorization: string | undefined }> = [];
  let showSelectedReport: () => void = () => {};
  const selectedReportReady = new Promise<void>((resolve) => { showSelectedReport = resolve; });
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (_request, { pathname, searchParams }, reply) => {
    if (pathname !== "/api/v1/reports/inbox") return;
    const days = Number(searchParams.get("days"));
    const number = searchParams.get("wabaNumberId");
    const rows = [
      { inboxId: "WHATSAPP:support", wabaNumberId: "support", inboxName: "Inbox Fixture", conversations: 4, avgFirstResponseSeconds: 75, resolutionCount: 2 },
      { inboxId: "WHATSAPP:sales", wabaNumberId: "sales", inboxName: "Sales Fixture", conversations: days === 7 ? 5 : 16, avgFirstResponseSeconds: 75, resolutionCount: 2 },
    ];
    const report = {
      days,
      rows: number ? rows.filter((row) => row.wabaNumberId === number) : rows,
    };
    return days === 30 ? selectedReportReady.then(() => reply(report)) : reply(report);
  });
  const csv = "Inbox,No. of conversations,Avg First Response (seconds),Resolution Count\r\nSales Fixture,16,75,2\r\n";
  await page.route("**/api/v1/reports/inbox/export.csv?*", (route) => {
    const request = route.request();
    const headers = {
      "Access-Control-Allow-Origin": new URL(baseURL!).origin,
      "Access-Control-Allow-Headers": "Authorization",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const params = new URL(request.url()).searchParams;
    exports.push({ days: params.get("days"), wabaNumberId: params.get("wabaNumberId"), authorization: request.headers().authorization });
    return route.fulfill({
      status: exports.length === 1 ? 503 : 200,
      contentType: "text/csv",
      headers,
      body: csv,
    });
  });
  await page.goto("/reports/inbox");
  const supportRow = page.getByRole("row").filter({ hasText: "Inbox Fixture" });
  const row = page.getByRole("row").filter({ hasText: "Sales Fixture" });
  const inboxPicker = page.getByRole("combobox", { name: "Report inbox" });
  const exportButton = page.getByRole("button", { name: "Export CSV" });
  await expect(supportRow.getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "5", exact: true })).toBeVisible();
  await inboxPicker.selectOption("sales");
  await expect(supportRow).toHaveCount(0);
  await expect(row.getByRole("cell", { name: "5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Last 30 days", exact: true }).click();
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
    { days: "30", wabaNumberId: "sales", authorization: "Bearer fixture-workspace-access" },
    { days: "30", wabaNumberId: "sales", authorization: "Bearer fixture-workspace-access" },
  ]);
  await inboxPicker.selectOption("");
  await expect(supportRow).toBeVisible();
});

test("Agent redirects away from report, team, webhook, order and support settings", async ({ page, baseURL }) => {
  const protectedRequests: string[] = [];
  await workspaceFixture(page, baseURL, "AGENT", (_request, { pathname }, reply) => {
    if (pathname === "/api/v1/contacts") return reply([contact]);
    if (/^\/api\/v1\/(reports|teams|webhooks|commerce\/orders|support-tickets)\b/.test(pathname)) protectedRequests.push(pathname);
  });
  for (const path of ["/reports/overview", "/settings/teams", "/webhooks", "/commerce/orders", "/dashboard/support", "/dashboard/settings", "/google-login-config"]) {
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
  await page.getByRole("button", { name: "Add agent" }).click();
  await page.getByLabel("Full name").fill("New Agent");
  await page.getByLabel("Work email").fill("agent@example.test");
  await expect(page.getByLabel("Access role")).toBeDisabled();
  await page.getByRole("combobox", { name: "Primary team", exact: true }).selectOption(team.id);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Member created, but email delivery failed.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New Agent" })).toBeVisible();
  expect(invitations).toEqual([{ name: "New Agent", email: "agent@example.test", role: "AGENT", assignedTeamId: team.id }]);
});

test("Team Lead sees Reports and Agents & roles while owner-only pages are unavailable", async ({ page, baseURL }) => {
  const ownerRequests: string[] = [];
  await workspaceFixture(page, baseURL, "TEAM_LEAD", (_request, { pathname }, reply) => {
    if (pathname === "/api/v1/reports/overview") return reply({ open: 0, unassigned: 0, unattended: 0, pending: 0 });
    if (/^\/api\/v1\/(webhooks|commerce|support-tickets)\b/.test(pathname)) ownerRequests.push(pathname);
  });
  await page.goto("/reports/overview");
  const nav = page.getByRole("navigation", { name: "Portal navigation" });
  await expect(nav.getByRole("button", { name: "Account", exact: true })).toBeVisible();
  await expandSidebar(page);
  await expect(nav.getByRole("link", { name: "Analytics & Reports", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Agents & roles", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Product marketplace", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Billing", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Webhooks", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Commerce", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Support", exact: true })).toHaveCount(0);
  for (const path of ["/webhooks", "/commerce", "/commerce/orders", "/dashboard/support"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  expect(ownerRequests).toEqual([]);
});

test("Account profile keeps sign-in email fixed and saves optional invoice details", async ({ page, baseURL }) => {
  let profile = { firstName: "Demo", lastName: "", mobileNumber: "", whatsappNumber: "", contactEmail: "", signInEmail: "user@example.test", gstin: "", canManageBilling: true };
  const writes: unknown[] = [];
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname }, reply) => {
    if (pathname !== "/api/v1/customer/account-profile") return;
    if (request.method() === "PUT") {
      const updates = request.postDataJSON();
      writes.push(updates);
      profile = { ...profile, ...updates, gstin: updates.gstin?.toUpperCase() ?? profile.gstin };
    }
    return reply(profile);
  });
  await page.setViewportSize({ width: 390, height: 830 });
  await page.goto("/dashboard/settings");
  await expect(page.getByLabel("Sign-in email")).not.toBeEditable();
  await page.getByLabel("Last name").fill("Owner");
  await page.getByLabel("Mobile number").fill("+12025550101");
  await page.getByRole("textbox", { name: "WhatsApp number", exact: true }).fill("+12025550102");
  await page.getByLabel("Contact email").fill("billing@example.test");
  await page.getByLabel("GST number (optional)").fill("27abcde1234f1z5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.", { exact: true })).toBeVisible();
  expect(writes).toEqual([{ firstName: "Demo", lastName: "Owner", mobileNumber: "+12025550101", whatsappNumber: "+12025550102", contactEmail: "billing@example.test", gstin: "27abcde1234f1z5" }]);
  await page.reload();
  await expect(page.getByLabel("GST number (optional)")).toHaveValue("27ABCDE1234F1Z5");
  await expect(page.getByLabel("Sign-in email")).toHaveValue("user@example.test");
  await page.getByLabel("Last name").fill("Admin");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.", { exact: true })).toBeVisible();
  expect(writes[1]).not.toHaveProperty("gstin");
});

test("Webhook create shows the one-time secret, edits events, refreshes open delivery logs, pauses, and deletes", async ({ page, baseURL }) => {
  const endpoint = "https://receiver.example.test/events";
  const hook = { id: "fixture-hook", url: endpoint, events: ["MESSAGE_RECEIVED"], isActive: true, createdAt: timestamp };
  const secret = "disposable-test-signing-secret";
  const mutations: unknown[] = [];
  let exists = false;
  let testSent = false;
  await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname }, reply) => {
    if (pathname === "/api/v1/webhooks") {
      if (request.method() === "GET") return reply(exists ? [hook] : []);
      mutations.push(request.postDataJSON());
      exists = true;
      return reply({ ...hook, secret });
    }
    if (pathname === `/api/v1/webhooks/${hook.id}/logs`) {
      return reply([{ id: "fixture-log", webhookId: hook.id, event: "MESSAGE_RECEIVED", payload: "{}", statusCode: 503, response: null, error: testSent ? "Test receiver unavailable" : "Receiver unavailable", attempt: 1, nextRetryAt: null, createdAt: timestamp }]);
    }
    if (pathname === `/api/v1/webhooks/${hook.id}/test` && request.method() === "POST") {
      testSent = true;
      return reply({ ok: false, statusCode: 503, error: "HTTP 503" });
    }
    if (pathname === `/api/v1/webhooks/${hook.id}` && request.method() === "PATCH") {
      const changes = request.postDataJSON();
      mutations.push(changes);
      Object.assign(hook, changes);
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
  const eventSearch = page.getByRole("searchbox", { name: "Search events" });
  await eventSearch.fill("appointment booked");
  await expect(page.getByRole("button", { name: "MESSAGE_STATUS", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "APPOINTMENT_BOOKED", exact: true }).click();
  await expect(page.getByText("1 event selected")).toBeVisible();
  await page.getByRole("checkbox", { name: /^Create paused/ }).check();
  await page.getByRole("checkbox", { name: /^Create paused/ }).uncheck();
  await page.getByRole("button", { name: "Create webhook" }).click();
  await expect(page.getByText(secret, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: endpoint });
  await row.getByRole("button", { name: "Edit events", exact: true }).click();
  await expect(page.getByRole("button", { name: "MESSAGE_RECEIVED", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "MESSAGE_RECEIVED", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save events" })).toBeDisabled();
  await page.getByRole("button", { name: "MESSAGE_STATUS", exact: true }).click();
  await page.getByRole("button", { name: "Save events" }).click();
  await expect(row.getByText("MESSAGE_STATUS", { exact: true })).toBeVisible();
  await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
  await row.getByRole("button", { name: endpoint, exact: true }).press("Enter");
  const deliveries = page.getByRole("region", { name: "Delivery logs" });
  await deliveries.getByRole("combobox", { name: /^Delivery status/ }).selectOption("delivered");
  await expect(deliveries.getByText("No attempts match these filters.")).toBeVisible();
  await deliveries.getByRole("combobox", { name: /^Delivery status/ }).selectOption("failed");
  await deliveries.getByRole("searchbox", { name: "Search attempts" }).fill("503");
  await expect(deliveries.getByText("1 of 1 recent attempts")).toBeVisible();
  await page.locator("summary").filter({ hasText: "MESSAGE_RECEIVED" }).click();
  await expect(page.getByText("Receiver unavailable", { exact: false })).toBeVisible();
  await row.getByRole("button", { name: "Send test", exact: true }).click();
  await expect(row.getByRole("status")).toHaveText("Test failed: HTTP 503");
  await expect(page.getByText("Test receiver unavailable", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Active", exact: true }).click();
  await expect(row.getByRole("button", { name: "Paused" })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
  expect(mutations).toEqual([{ url: endpoint, events: ["MESSAGE_RECEIVED"], isActive: true }, { events: ["MESSAGE_STATUS"] }, { isActive: false }, "DELETE"]);
});

test("Orders looks up the contact, submits minor-unit prices, and updates status", async ({ page, baseURL }) => {
  const order = { id: "fixture-order-1", status: "PLACED", currency: "INR", subtotal: 2490, total: 2490, itemCount: 2, createdAt: timestamp };
  const mutations: unknown[] = [];
  const searches: Array<string | null> = [];
  let exists = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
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
  const notifyCustomer = page.getByRole("switch", { name: "Message the customer on WhatsApp when I change a status" });
  await notifyCustomer.press("Space");
  await expect(notifyCustomer).not.toBeChecked();
  const status = row.getByRole("combobox");
  await status.selectOption("CONFIRMED");
  await expect(status).toHaveValue("CONFIRMED");
  const filter = page.getByRole("combobox", { name: "Filter by status" });
  await filter.selectOption("PLACED");
  await expect(page.getByText("No orders match this status.")).toBeVisible();
  await filter.selectOption("CONFIRMED");
  await expect(row).toBeVisible();
  expect(await page.locator("html").evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(390);
  expect(searches).toContain("Asha");
  expect(mutations).toEqual([{ contactId: contact.id, note: "Fixture note", items: [{ title: "Fixture voucher", unitPrice: 1245, quantity: 2 }] }, { status: "CONFIRMED", notifyCustomer: false }]);
});
