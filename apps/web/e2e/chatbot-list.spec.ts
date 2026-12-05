import { expect, test } from "@playwright/test";

test("Chatbots opens authorized tools and filters, edits and activates saved bots on mobile", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const base = { isActive: false, isPublished: false, trigger: "keyword", triggerKeywords: ["price"], aiIntentEnabled: false, fallbackMessage: null, replyPreview: "Ask us for prices.", nodeCount: 3, isSimple: true, updatedAt: "2026-11-13T10:00:00Z" };
  let simple = { ...base, id: "pricing", name: "Pricing bot" };
  const advanced = { ...base, id: "branching", name: "Branching bot", isPublished: true, trigger: "first_message", triggerKeywords: [], isSimple: false, nodeCount: 5 };
  const mutations: Array<Record<string, unknown>> = [];
  let listReads = 0;

  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "chatbot-list-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" }, features: { knowledgeBase: false } });
    if (path === "/api/v1/chatbot") {
      listReads += 1;
      return ok([simple, advanced]);
    }
    if (path === "/api/v1/chatbot/pricing" && request.method() === "PATCH") {
      const payload = request.postDataJSON();
      mutations.push(payload);
      simple = { ...simple, ...payload, replyPreview: payload.reply ?? simple.replyPreview };
      return ok(simple);
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/chatbot", { waitUntil: "domcontentloaded" });
  const tools = page.getByRole("navigation", { name: "Related automation tools" });
  await expect(tools.getByRole("link", { name: "Flow Builder" })).toHaveCount(0);
  await expect(tools.getByRole("link", { name: "Auto reminders" })).toHaveAttribute("href", "/auto-reminders");
  await expect(tools.getByRole("link", { name: "WhatsApp Flows" })).toHaveAttribute("href", "/whatsapp-forms");
  await expect(tools.getByRole("link", { name: "Auto-assign rules" })).toHaveAttribute("href", "/settings/automation");
  await expect(page.getByRole("link", { name: "New rule", exact: true })).toHaveAttribute("href", "/settings/automation?new=1");
  await expect(tools.getByRole("link", { name: "AI & Knowledge" })).toHaveCount(0);
  const list = page.getByRole("region", { name: "Saved chatbots" });
  const statuses = list.getByRole("group", { name: "Chatbot status" });
  const triggerFilter = list.getByRole("combobox", { name: "Trigger", exact: true });
  await expect(triggerFilter.getByRole("option", { name: "First message" })).toHaveCount(1);
  await triggerFilter.selectOption("first_message");
  await expect(list.getByRole("heading", { name: "Branching bot" })).toBeVisible();
  await expect(list.getByRole("heading", { name: "Pricing bot" })).toHaveCount(0);
  const beforeRefresh = listReads;
  await list.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => listReads).toBeGreaterThan(beforeRefresh);
  await expect(triggerFilter).toHaveValue("first_message");
  await expect(list.getByRole("heading", { name: "Pricing bot" })).toHaveCount(0);
  await triggerFilter.selectOption("");
  await statuses.getByRole("button", { name: "Published" }).click();
  await expect(list.getByRole("link", { name: "Open builder" })).toHaveAttribute("href", "/flows/branching/edit");
  await expect(list.getByRole("heading", { name: "Pricing bot" })).toHaveCount(0);
  await statuses.getByRole("button", { name: "Drafts" }).click();
  await list.getByRole("searchbox", { name: "Search chatbots" }).fill("price");
  await expect(list.getByRole("heading", { name: "Pricing bot" })).toBeVisible();
  const active = list.getByRole("switch", { name: "Pricing bot active" });
  await active.click();
  await expect(active).toBeChecked();
  await list.getByRole("button", { name: "Edit" }).click();
  const editor = page.getByRole("region", { name: "Edit keyword bot" });
  await expect(editor.getByRole("textbox", { name: "Bot name" })).toBeFocused();
  await editor.getByRole("textbox", { name: "Reply message", exact: true }).fill("We can share current prices.");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(list.getByText("We can share current prices.")).toBeVisible();
  expect(mutations).toEqual([{ isActive: true }, expect.objectContaining({ reply: "We can share current prices." })]);
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
});

test("New chatbot creates a blank draft or installs an existing library template", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const origin = new URL(baseURL!).origin;
  const writes: Array<{ path: string; data: unknown }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "chatbot-starter-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/chatbot") return ok([]);
    if (path === "/api/v1/flow-templates") return ok([
      { slug: "salon-booking", name: "Salon booking assistant", industry: "salon", description: "Captures booking intent." },
      { slug: "clinic-reminders", name: "Clinic reminders", industry: "clinic", description: "Send a clinic appointment reminder with the date, time, and a short message explaining how to reschedule." },
    ]);
    if (request.method() === "GET" && path === "/api/v1/flow-templates/salon-booking") return ok({ definition: {
      nodes: [
        { id: "start", type: "START", isEntry: true, config: {}, next: "hello" },
        { id: "hello", type: "MESSAGE", config: { text: "Welcome to our salon!" } },
      ],
    } });
    if (request.method() === "POST" && ["/api/v1/flows", "/api/v1/flow-templates/salon-booking/install"].includes(path)) {
      writes.push({ path, data: request.postDataJSON() });
      return ok(path === "/api/v1/flows" ? { id: "blank-draft" } : { flowId: "salon-draft" });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.goto("/chatbot", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Automation", exact: true })).toBeVisible();
  const templates = page.getByRole("dialog", { name: "Chatbot templates" });
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await expect(templates.getByLabel("Industry")).toHaveValue("");
  await expect(templates.getByLabel("Industry")).toHaveCSS("min-height", "48px");
  const starterCards = templates.getByRole("list", { name: "Chatbot starter templates" });
  await expect(starterCards.getByRole("listitem")).toHaveCount(2);
  const cardSizes = await starterCards.getByRole("listitem").evaluateAll((cards) => cards.map((card) => {
    const { height, width } = card.getBoundingClientRect();
    const action = card.querySelector("button")!.getBoundingClientRect();
    return { height, width, buttonHeight: action.height, buttonTop: action.top - card.getBoundingClientRect().top };
  }));
  expect(cardSizes[0]).toEqual(cardSizes[1]);
  await templates.getByLabel("Industry").selectOption("salon");
  await expect(templates.getByRole("heading", { name: "Clinic reminders" })).toHaveCount(0);
  await expect(templates.getByRole("status")).toHaveText("1 template");
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]")!;
    dialog.close();
    [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Templates")?.click();
  });
  await expect(templates.getByRole("heading", { name: "Clinic reminders" })).toBeVisible();
  await expect(templates.getByLabel("Industry")).toHaveValue("");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  });
  await expect(templates).toHaveCount(0);
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await expect(templates.getByLabel("Industry")).toHaveValue("");
  await templates.getByRole("button", { name: "Close new chatbot" }).click();
  const trigger = page.getByRole("button", { name: "New chatbot", exact: true });
  await trigger.click();
  await page.getByRole("button", { name: "Start from template" }).click();
  await expect(templates.getByRole("heading", { name: "Salon booking assistant" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(writes).toEqual([]);
  await trigger.click();
  await page.getByRole("button", { name: "Start from template" }).click();
  await templates.getByRole("button", { name: "Preview template: Salon booking assistant" }).click();
  const preview = page.getByRole("dialog", { name: "Salon booking assistant" });
  await expect(preview.getByText("Welcome to our salon!")).toBeVisible();
  await preview.getByRole("button", { name: "Chatbot diagram" }).click();
  await expect(preview.getByRole("region", { name: "Chatbot diagram" })).toBeVisible();
  expect(writes).toEqual([]);
  await preview.getByRole("button", { name: "Use this template" }).click();
  await expect(page).toHaveURL(/\/flows\/salon-draft\/edit$/, { timeout: 20_000 });
  await page.goto("/chatbot", { waitUntil: "domcontentloaded" });
  await trigger.click();
  await page.getByRole("button", { name: "Start from scratch" }).click();
  const name = page.getByRole("textbox", { name: "Chatbot name" });
  await expect(name).toBeFocused();
  await name.fill("Booking assistant");
  await page.getByRole("button", { name: "Open builder" }).click();
  await expect(page).toHaveURL(/\/flows\/blank-draft\/edit$/, { timeout: 20_000 });
  expect(writes).toEqual([
    { path: "/api/v1/flow-templates/salon-booking/install", data: {} },
    { path: "/api/v1/flows", data: {
      name: "Booking assistant", trigger: "manual", isActive: false, isPublished: false,
      definition: { nodes: [{ id: "start", type: "START", isEntry: true, config: {} }], edges: [] },
    } },
  ]);
});

test("Automation follows custom permissions and opens the rule editor for authorized users", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let permissions: string[] = ["conversation:read"];
  let protectedRequests = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "automation-permission-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/api/v1/auth/me") return route.fulfill({ headers, json: { success: true, data: {
      user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" },
      access: { permissions },
    } } });
    if (["/api/v1/chatbot", "/api/v1/automation-rules", "/api/v1/flow-templates"].includes(path)) {
      protectedRequests++;
      return route.fulfill({ headers, json: { success: true, data: [] } });
    }
    if (path.endsWith("/unread-count")) return route.fulfill({ headers, json: { success: true, data: { count: 0 } } });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.goto("/chatbot");
  await expect(page.getByRole("heading", { name: "Automation", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New chatbot" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Templates", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "New rule", exact: true })).toHaveCount(0);
  await page.goto("/settings/automation?new=1");
  await expect(page.getByText("Your role cannot manage Inbox rules.")).toBeVisible();
  expect(protectedRequests).toBe(0);
  permissions = ["team:manage"];
  await page.goto("/chatbot");
  await page.getByRole("link", { name: "New rule", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/automation\?new=1$/, { timeout: 20_000 });
  const ruleEditor = page.getByRole("dialog", { name: "New rule" });
  await expect(ruleEditor.getByRole("textbox", { name: "Name", exact: true })).toBeFocused({ timeout: 10_000 });
  await ruleEditor.getByRole("button", { name: "Add condition" }).click();
  await expect(ruleEditor.getByPlaceholder("Field (e.g. priority)")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ruleEditor).toBeHidden();
  await page.getByRole("button", { name: "New rule", exact: true }).click();
  await expect(ruleEditor.getByPlaceholder("Field (e.g. priority)")).toHaveCount(0);
  expect(protectedRequests).toBe(1);
});
