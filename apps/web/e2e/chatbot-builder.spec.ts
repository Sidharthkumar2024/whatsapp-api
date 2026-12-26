import { expect, test, type Locator, type Page } from "@playwright/test";

interface FixtureNode {
  id: string;
  type: string;
  next?: string;
  branches?: Record<string, string>;
  config: {
    text?: string;
    body?: string;
    buttons?: { id: string; title: string }[];
    timeoutNodeId?: string;
    previewUrl?: boolean;
    mediaUrl?: string;
    caption?: string;
    fallbackTemplateId?: string | null;
    fallbackBodyParams?: string[];
    triggerOptions?: { keywordMatch?: string; conditions?: unknown };
    conditions?: unknown;
    _editor: { position: { x: number; y: number }; name?: string; note?: string };
  };
}

interface Definition {
  nodes: FixtureNode[];
  edges: Array<{ from: string; to: string; label?: string }>;
}

interface FixtureSettings {
  timeoutMinutes: number;
  fallbackMessage: string | null;
  trigger: string;
  triggerKeywords: string[];
}

async function mockBuilder(page: Page, baseURL: string, holdFirstSave?: Promise<void>) {
  const origin = new URL(baseURL).origin;
  let isPublished = false;
  let definition: Definition = {
    nodes: [
      { id: "start", type: "START", config: { _editor: { position: { x: 120, y: 90 }, note: "Existing editor metadata" } } },
      { id: "reply", type: "MESSAGE", config: { text: "Welcome", _editor: { position: { x: 330, y: 255 } } } },
    ],
    edges: [],
  };
  let draft: Definition | null = null;
  let revision = 0;
  const versions: Array<{ version: number; definition: Definition; kind: string; note: string | null; sourceVersion: number | null }> = [];
  let settings: FixtureSettings = { timeoutMinutes: 5, fallbackMessage: null, trigger: "keyword", triggerKeywords: ["support"] };
  let draftSettings: FixtureSettings | null = null;
  const detail = () => ({
    id: "builder-fixture", name: "Support bot", description: null, isActive: isPublished,
    isPublished, ...settings, definition, draft: draft && { ...(draftSettings ?? settings), definition: draft },
    runtimeVersion: versions.length || null, editRevision: revision,
  });
  const saves: Definition[] = [];
  const settingsSaves: FixtureSettings[] = [];
  const tests: Array<{ triggerText: string; definition: Definition; replies?: { kind: string; buttonId?: string; text?: string }[] }> = [];
  let templateRequests = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-chatbot-access"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      if (url.origin === origin) await route.continue();
      else await route.abort();
      return;
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PATCH, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/platform-session/access": return success({ accessToken: "mock-chatbot-access" });
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
      case "/api/v1/ai-agents":
        return success({ agents: [] });
      case "/api/v1/flows":
        return success([{ id: "builder-fixture", name: "Support bot" }]);
      case "/api/v1/flows/builder-fixture/analytics":
        return success({ stepStats: { reply: { reached: 5, stopped: 2 } } });
      case "/api/v1/flows/fallback-templates":
        if (++templateRequests === 1) {
          return route.fulfill({ headers, status: 503, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Try again." } } });
        }
        return success([{ id: "template-1", name: "order_update", language: "en", bodyText: "Hi {{1}}, your order is ready.", bodyParamsCount: 1 }]);
      case "/api/v1/media/flow-library":
        return success(url.searchParams.get("kind") === "image"
          ? [{ id: "image-1", url: "https://example.test/reuse.png", fileName: "reuse.png", sizeBytes: 2048 }]
          : []);
      case "/api/v1/media/flow-upload":
        if (url.searchParams.get("kind") === "image" && url.searchParams.get("fileName") === "order.png") {
          return success({ url: "https://example.test/order.png", mimeType: "image/png" });
        }
        return route.fulfill({ headers, status: 400, json: { success: false, error: { code: "BAD_REQUEST", message: "Invalid fixture upload." } } });
      case "/api/v1/flows/node-types":
        return success([
          { type: "START", label: "Start", category: "Logic" },
          { type: "MESSAGE", label: "Send WhatsApp message", category: "Messages" },
          { type: "LIST", label: "Send list menu", category: "Messages" },
          { type: "IMAGE", label: "Send image", category: "Messages" },
          { type: "AUDIO", label: "Send audio", category: "Messages" },
          { type: "STICKER", label: "Send sticker", category: "Messages" },
          { type: "CONTACT_CARD", label: "Send contact card", category: "Messages" },
          { type: "LOCATION", label: "Send location", category: "Messages" },
          { type: "ASK_LOCATION", label: "Ask location", category: "Messages" },
          { type: "SEND_TEMPLATE", label: "Send template", category: "Messages" },
          { type: "SEND_FORM", label: "Send WhatsApp form", category: "Messages" },
          { type: "BUTTONS", label: "Send reply buttons", category: "Messages" },
          { type: "WAIT_FOR_REPLY", label: "Wait for reply", category: "Logic" },
          { type: "CONDITION", label: "Branch on condition", category: "Logic" },
          { type: "AI_CLASSIFY_INTENT", label: "AI classify intent", category: "AI" },
          { type: "AI_SUMMARIZE", label: "AI summarize", category: "AI" },
          { type: "SWITCH", label: "Switch", category: "Logic" },
          { type: "WEBHOOK", label: "Call external webhook", category: "Integrations" },
          { type: "END", label: "End", category: "Logic" },
        ]);
      case "/api/v1/flows/builder-fixture":
        if (request.method() === "PATCH") {
          const body = request.postDataJSON();
          if (body.isPublished === false) {
            return route.fulfill({ headers, status: 503, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Unpublish failed. Try again." } } });
          }
        }
        return success(detail());
      case "/api/v1/flows/builder-fixture/draft": {
        const body = request.postDataJSON();
        if (body.definition) {
          draft = body.definition;
          saves.push(body.definition);
        }
        if (typeof body.trigger === "string") {
          draft ??= definition;
          const { timeoutMinutes, fallbackMessage, trigger, triggerKeywords } = body;
          draftSettings = { timeoutMinutes, fallbackMessage, trigger, triggerKeywords };
          settingsSaves.push(draftSettings);
        }
        revision += 1;
        if (revision === 1) await holdFirstSave;
        return success(detail());
      }
      case "/api/v1/flows/builder-fixture/publish":
        definition = draft ?? definition;
        draft = null;
        settings = draftSettings ?? settings;
        draftSettings = null;
        revision += 1;
        isPublished = true;
        versions.push({ version: versions.length + 1, definition, kind: "PUBLISH", note: request.postDataJSON().note, sourceVersion: null });
        return success(detail());
      case "/api/v1/flows/builder-fixture/versions":
        return success({ items: versions.toReversed().map(({ definition: _graph, ...version }) => ({ ...version, authorName: "Operator", createdAt: "2026-11-10T00:00:00Z" })), before: null });
      case "/api/v1/flows/builder-fixture/test-run": {
        const body = request.postDataJSON();
        tests.push(body);
        const entry = body.definition.nodes.find((node: FixtureNode) => node.id === "start");
        const next = body.definition.nodes.find((node: FixtureNode) => node.id === entry?.next);
        if (next?.type === "BUTTONS") {
          const steps = [{ nodeId: "start", label: "Start" }, { nodeId: next.id, label: "Send reply buttons", detail: next.config.body }];
          const reply = body.replies?.[0];
          if (!reply) return success({ status: "PAUSED", steps, awaitingReply: { nodeId: next.id, buttons: next.config.buttons } });
          const target = next.branches?.[reply.kind === "button" ? `button:${reply.buttonId}` : "typed"];
          const destination = body.definition.nodes.find((node: FixtureNode) => node.id === target);
          return success({ status: "COMPLETED", steps: [...steps, { nodeId: target, label: destination?.type, detail: destination?.config.text }] });
        }
        return success({
          status: "COMPLETED",
          steps: [{ nodeId: "start", label: "Start" }, { nodeId: next?.id, label: "Send WhatsApp message", detail: next?.config.text }],
        });
      }
      default: {
        const match = /^\/api\/v1\/flows\/builder-fixture\/versions\/(\d+)(?:\/(load|rollback))?$/.exec(url.pathname);
        const version = match && versions.find((entry) => entry.version === Number(match[1]));
        if (version && match) {
          if (!match[2]) return success({ ...settings, definition: version.definition });
          revision += 1;
          if (match[2] === "load") draft = version.definition;
          else {
            definition = version.definition;
            draft = null;
            versions.push({ version: versions.length + 1, definition, kind: "ROLLBACK", note: null, sourceVersion: version.version });
          }
          return success(detail());
        }
        return route.fulfill({ headers, status: 404, json: { success: false, error: { code: "NOT_FOUND", message: "Outside this fixture." } } });
      }
    }
  });
  return { saves, settingsSaves, tests };
}

async function centerOf(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("Expected a visible canvas control");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, source: Locator, destination: { x: number; y: number }) {
  const start = await centerOf(source);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(destination.x, destination.y, { steps: 12 });
  await page.mouse.up();
}

test.use({ viewport: { width: 1600, height: 1150 } });

test("dark builder keeps controls, keyboard selection, and the variable popover legible", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const flow = canvas.locator(".react-flow");
  await expect(flow).toHaveClass(/\bdark\b/);
  const viewport = flow.locator(".react-flow__viewport");
  const zoomOut = canvas.getByRole("button", { name: "Zoom Out" });
  const zoomIn = canvas.getByRole("button", { name: "Zoom In" });
  await zoomOut.click();
  const zoomedOut = await viewport.evaluate((element) => getComputedStyle(element).transform);
  await zoomIn.click();
  await expect.poll(() => viewport.evaluate((element) => getComputedStyle(element).transform)).not.toBe(zoomedOut);
  const palette = page.getByRole("complementary", { name: "Bot actions" });
  const search = palette.getByRole("searchbox", { name: "Search bot actions" });
  await canvas.getByRole("button", { name: "Add step", exact: true }).click();
  await expect(search).toBeFocused();
  const stats = canvas.getByRole("button", { name: "Stats" });
  const idle = await stats.evaluate((element) => getComputedStyle(element).backgroundColor);
  await stats.press("Space");
  await expect(stats).toHaveAttribute("aria-pressed", "true");
  await expect(stats).not.toHaveCSS("background-color", idle);
  await expect(canvas.getByText("5 reached")).toBeVisible();

  const node = canvas.getByTestId("rf__node-reply");
  await node.press("Enter");
  const selected = node.locator("[data-selected=true]");
  await expect(selected).toBeVisible();
  const field = page.getByRole("combobox", { name: "Next step" });
  await field.focus();
  await expect(field).toHaveCSS("color-scheme", "dark");
  await expect.poll(() => selected.evaluate((element) => getComputedStyle(element).borderTopColor))
    .toBe(await field.evaluate((element) => getComputedStyle(element).borderTopColor));
  const vars = page.getByRole("button", { name: "Insert a variable" });
  await vars.press("Enter");
  await expect(vars).toHaveAttribute("aria-expanded", "true");
  const popover = page.getByRole("dialog", { name: "Message variables" });
  await expect(popover).toHaveCSS("color-scheme", "dark");
  await expect(popover).toHaveCSS("background-color", idle);
  await popover.getByRole("button", { name: /First name/ }).press("Escape");
  await expect(vars).toBeFocused();
  await expect(vars).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Close step settings" }).click();
  await expect(selected).toHaveCount(0);
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
});

test("message options insert a variable, retry fallback loading, and survive draft reload", async ({ page, baseURL }) => {
  const { saves, tests } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const reply = canvas.getByTestId("rf__node-reply");
  await reply.click();
  await page.getByLabel("Step name").fill("Order message");
  const message = page.getByLabel("Message text");
  await message.fill("Hi friend!");
  await message.press("Home");
  await message.press("ArrowRight");
  await message.press("ArrowRight");
  await message.press("ArrowRight");
  for (let index = 0; index < 6; index += 1) await message.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Insert a variable" }).click();
  await page.getByRole("dialog", { name: "Message variables" }).getByRole("button", { name: /First name/ }).click();
  await expect(message).toHaveValue("Hi {{first_name}}!");
  await expect(message).toBeFocused();
  const preview = page.getByRole("switch", { name: "Show link preview" });
  await preview.press("Space");
  await expect(preview).toBeChecked();
  const behavior = page.getByRole("combobox", { name: "Outside the 24-hour messaging window" });
  await behavior.selectOption("template");
  await expect(page.getByRole("alert").filter({ hasText: "Could not load approved templates" })).toBeVisible();
  await page.getByRole("button", { name: "Retry templates" }).click();
  const template = page.getByRole("combobox", { name: "Approved template" });
  await template.selectOption("template-1");
  await page.getByLabel("Template body value 1").fill("{{first_name}}");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find(({ id }) => id === "reply")?.config).toMatchObject({
    text: "Hi {{first_name}}!", previewUrl: true, fallbackTemplateId: "template-1", fallbackBodyParams: ["{{first_name}}"],
    _editor: { name: "Order message" },
  });
  await page.reload();
  await reply.getByText("Order message").click();
  await expect(template).toHaveValue("template-1");
  await expect(preview).toBeChecked();
  await expect(page.getByLabel("Template body value 1")).toHaveValue("{{first_name}}");
  await behavior.selectOption("stop");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[1].nodes.find(({ id }) => id === "reply")?.config).toMatchObject({ fallbackTemplateId: null, fallbackBodyParams: [] });
  expect(tests).toEqual([]);
});

test("message type switches to the corresponding editor and preserves saved wiring", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const start = canvas.getByTestId("rf__node-start");
  const step = canvas.getByTestId("rf__node-reply");
  const next = page.getByRole("combobox", { name: "Next step" });
  await start.click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await next.selectOption("reply");
  await step.click();
  await next.selectOption("start");
  await page.getByLabel("Step name").fill("Order message");
  const type = page.getByRole("group", { name: "Message type" });
  await page.getByText("Message type: Text").click();
  const choice = (name: string) => type.getByRole("button", { name, exact: true });
  for (const name of ["Text", "Image", "Reply buttons", "Template", "WhatsApp Flow"]) await expect(choice(name)).toBeVisible();
  await choice("Image").click();
  const media = page.getByLabel("Image URL (public https link)");
  await expect(page.getByText("Still to do: Add the file.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const library = page.getByRole("dialog", { name: "Image library" });
  await library.getByRole("button", { name: /reuse.png/ }).click();
  await expect(library).toBeHidden();
  await expect(media).toHaveValue("https://example.test/reuse.png");
  await page.getByLabel("Image file upload").setInputFiles({ name: "order.png", mimeType: "image/png", buffer: Buffer.from("fixture png") });
  await expect(media).toHaveValue("https://example.test/order.png");
  await expect(page.getByText("order.png uploaded.")).toBeVisible();
  await page.getByLabel("Caption (optional)").fill("Order ready");
  await expect(next).toHaveValue("start");
  await choice("Audio").click();
  await expect(page.getByLabel("Audio file upload")).toHaveAttribute("type", "file");
  await expect(page.getByLabel("Caption (optional)")).toBeHidden();
  await choice("Location").click();
  await expect(page.getByText("Still to do: Set the location.")).toBeVisible();
  await page.getByLabel("Latitude").fill("28.6139");
  await page.getByLabel("Longitude").fill("77.2090");
  await expect(page.getByText("Still to do: Set the location.")).toBeHidden();
  await choice("Sticker").click();
  await expect(page.getByLabel("Sticker file upload")).toHaveAttribute("accept", "image/webp");
  await expect(page.getByText("Use a 512 × 512 WebP file up to 100 KB.")).toBeVisible();
  await choice("Contact card").click();
  await expect(page.getByText("Still to do: Add a contact name and phone.")).toBeVisible();
  await page.getByLabel("Contact 1 name").fill("Asha Patel");
  await page.getByLabel("Contact 1 phone").fill("+91 98100 00000");
  await page.getByLabel("Contact 1 organization").fill("Nexadly");
  await expect(page.getByText("Still to do: Add a contact name and phone.")).toBeHidden();
  await page.getByRole("button", { name: "Add contact" }).click();
  await expect(page.getByLabel("Contact 2 name")).toBeVisible();
  await page.getByRole("button", { name: "Remove contact 2" }).click();
  await expect(page.getByLabel("Contact 2 name")).toBeHidden();
  await choice("Reply buttons").click();
  await expect(page.getByLabel("Wait for a reply and use separate paths")).not.toBeChecked();
  await expect(next).toHaveValue("start");
  await choice("Text").click();
  await expect(page.getByLabel("Message text")).toHaveValue("Welcome");
  await choice("Image").click();
  await expect(media).toHaveValue("https://example.test/order.png");
  await expect(page.getByLabel("Caption (optional)")).toHaveValue("Order ready");
  await page.getByRole("button", { name: "Close step settings" }).click();
  await expect(page.getByLabel("Step name")).toBeHidden();
  const save = canvas.getByRole("button", { name: "Save draft" });
  await save.click();
  await expect(save).toBeDisabled();
  expect(saves[0].nodes.find(({ id }) => id === "reply")).toMatchObject({
    id: "reply", type: "IMAGE", next: "start", config: {
      mediaUrl: "https://example.test/order.png", caption: "Order ready",
      _editor: { name: "Order message", position: { x: 330, y: 255 } },
    },
  });
  expect(saves[0].edges).toEqual(expect.arrayContaining([{ from: "start", to: "reply" }, { from: "reply", to: "start" }]));
  await page.reload();
  await step.getByText("Order message").click();
  await expect(page.getByText("Message type: Image")).toBeVisible();
  await expect(media).toHaveValue("https://example.test/order.png");
  await expect(next).toHaveValue("start");
});

test("Find a step selects and centers a matching canvas node without editing the draft", async ({ page, baseURL }) => {
  const { saves, tests } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const find = canvas.getByRole("button", { name: "Find a step" });
  await find.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Find a step" });
  const search = dialog.getByRole("searchbox", { name: "Search canvas steps" });
  await expect(search).toBeFocused();
  await search.fill("missing step");
  await expect(dialog.getByRole("status")).toHaveText("No steps match your search.");
  await search.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(find).toBeFocused();

  await find.press("Enter");
  await expect(search).toHaveValue("");
  await search.fill("WELCOME");
  const result = dialog.getByRole("button", { name: /Send WhatsApp message.*reply.*Welcome/ });
  await search.press("Tab");
  await expect(result).toBeFocused();
  const viewport = canvas.locator(".react-flow__viewport");
  const previousTransform = await viewport.evaluate((element) => getComputedStyle(element).transform);
  await result.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(canvas.getByTestId("rf__node-reply")).toHaveClass(/\bselected\b/);
  await expect(page.getByLabel("Message text")).toHaveValue("Welcome");
  await expect.poll(() => viewport.evaluate((element) => getComputedStyle(element).transform)).not.toBe(previousTransform);
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves).toEqual([]);
  expect(tests).toEqual([]);
});

test("draft settings preserve edits made while the previous save is pending", async ({ page, baseURL }) => {
  let allowFirstSave!: () => void;
  const firstSave = new Promise<void>((resolve) => { allowFirstSave = resolve; });
  const { settingsSaves } = await mockBuilder(page, baseURL!, firstSave);
  await page.goto("/flows/builder-fixture/edit");
  await page.getByText("Trigger settings", { exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Trigger" });
  const keywords = popup.getByLabel("Words that start this chatbot");
  await popup.getByRole("button", { name: "Remove support" }).click();
  const save = page.getByRole("button", { name: "Save settings" });
  await keywords.fill("sales, billing");
  await keywords.press("Enter");
  try {
    await save.click();
    await expect.poll(() => settingsSaves.length).toBe(1);
    await keywords.fill("support");
    await keywords.press("Enter");
  } finally {
    allowFirstSave();
  }
  await expect(page.getByText("Draft settings saved.")).toBeVisible();
  // Words added during the save are kept, and the popup stays open over them.
  await expect(popup.getByRole("list", { name: "Added words" }).getByRole("listitem")).toHaveText(["sales", "billing", "support"]);
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await save.click();
  await expect(popup).toBeHidden();
  await expect(publish).toBeEnabled();
  expect(settingsSaves.map((settings) => settings.triggerKeywords)).toEqual([
    ["sales", "billing"], ["sales", "billing", "support"],
  ]);
});

test("Start node saves keyword matching and nested trigger rules in the same draft", async ({ page, baseURL }) => {
  const { saves, settingsSaves } = await mockBuilder(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.goto("/flows/builder-fixture/edit");
  const start = page.getByTestId("rf__node-start");
  await start.click();
  const settings = page.getByRole("dialog", { name: "Trigger" });
  const match = settings.getByRole("button", { name: "Match keyword" });
  await expect(match).toHaveAttribute("aria-pressed", "true");
  const triggers = settings.getByRole("group", { name: "Triggers", exact: true });
  await expect(triggers.locator("button[aria-pressed]")).toHaveCount(33);
  await triggers.getByRole("button", { name: /^Orders and payments/ }).click();
  await expect(triggers.getByRole("button", { name: "Shiprocket shipment status changed", exact: true })).toBeVisible();
  await expect(settings.getByText("More triggers", { exact: true })).toHaveCount(0);
  const shopifyPaid = triggers.getByRole("button", { name: "Shopify order paid", exact: true });
  await shopifyPaid.click();
  await expect(shopifyPaid).toHaveAttribute("aria-pressed", "true");
  await triggers.getByRole("button", { name: /^Customer sends a message/ }).click();
  await match.click();
  const words = settings.getByLabel("Words that start this chatbot");
  await words.fill("support");
  await words.press("Enter");
  await settings.getByRole("group", { name: "Greetings words" }).getByRole("button", { name: "hello", exact: true }).click();
  await expect(settings.getByRole("list", { name: "Added words" }).getByRole("listitem")).toHaveText(["support", "hello"]);
  await settings.getByRole("button", { name: "Remove hello" }).click();
  await expect(match).toHaveAttribute("aria-pressed", "true");
  const cart = page.getByRole("complementary", { name: "Bot actions" }).getByRole("link", { name: /Abandoned cart reminder/ });
  await expect(cart).toHaveAttribute("href", "/auto-reminders?recipe=abandoned-cart");
  await settings.getByRole("combobox", { name: "Keyword match" }).selectOption("regex");
  await settings.getByLabel("Regex patterns, one per line").fill("^order.{1,3}$\n^quote$");
  await settings.getByRole("button", { name: "Add group" }).click();
  await settings.getByLabel("Rule 1 in group 1 value").fill("order");
  await settings.getByRole("button", { name: "Add rule to group 1" }).click();
  await settings.getByLabel("Rule 2 in group 1 field").selectOption("contactPhone");
  await settings.getByLabel("Rule 2 in group 1 operator").selectOption("exists");
  await settings.getByRole("button", { name: "Add group" }).click();
  await settings.getByLabel("Match groups").selectOption("any");
  await settings.getByLabel("Match rules in group 2").selectOption("any");
  const triggerField = settings.getByLabel("Rule 1 in group 2 field");
  await expect(triggerField.locator('option[value="answer"]')).toHaveCount(0);
  await triggerField.selectOption("contactTag");
  await expect(settings.getByLabel("Rule 1 in group 2 operator").locator("option")).toHaveText(["Has tag", "Does not have tag"]);
  await settings.getByLabel("Rule 1 in group 2 operator").selectOption("notEquals");
  await settings.getByLabel("Rule 1 in group 2 value").fill("vip");
  await settings.getByRole("button", { name: "Add rule to group 2" }).click();
  await settings.getByLabel("Rule 2 in group 2 field").selectOption("businessHours");
  await settings.getByLabel("Rule 2 in group 2 value").selectOption("open");
  await settings.getByRole("button", { name: "Close trigger settings" }).click();
  await expect(settings.getByLabel("Match groups")).toBeHidden();
  await start.click();
  await expect(settings.getByLabel("Match groups")).toHaveValue("any");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect.poll(() => settingsSaves.length).toBe(1);
  expect(settingsSaves[0]).toMatchObject({ trigger: "keyword", triggerKeywords: ["^order.{1,3}$", "^quote$"] });
  expect(saves[0].nodes.find((node) => node.id === "start")?.config.triggerOptions).toEqual({
    keywordMatch: "regex",
    conditions: { mode: "any", groups: [
      { mode: "all", rules: [{ field: "message", operator: "contains", value: "order" }, { field: "contactPhone", operator: "exists" }] },
      { mode: "any", rules: [{ field: "contactTag", operator: "notEquals", value: "vip" }, { field: "businessHours", operator: "equals", value: "open" }] },
    ] },
  });
  await expect(page.getByText("Draft settings saved.")).toBeVisible();
  await page.reload();
  await start.click();
  await expect(settings.getByLabel("Regex patterns, one per line")).toHaveValue("^order.{1,3}$\n^quote$");
  await expect(settings.getByLabel("Rule 1 in group 2 value")).toHaveValue("vip");
  await settings.getByRole("button", { name: "New message" }).click();
  await expect(settings.getByLabel("Keyword match")).toBeHidden();
  await expect(settings.getByLabel("Match groups")).toHaveValue("any");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect.poll(() => settingsSaves.length).toBe(2);
  expect(settingsSaves[1]).toMatchObject({ trigger: "message_received", triggerKeywords: [] });
});

test("nested Condition groups wire and preserve both results", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const settings = page.getByRole("complementary", { name: "Step settings" });
  await page.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await settings.getByRole("button", { name: "Add next step" }).click();
  await page.getByRole("button", { name: "Branch on condition", exact: true }).click();
  const condition = canvas.getByRole("group", { name: /^Branch on condition:/ });
  const field = settings.getByLabel("Rule 1 in group 1 field");
  await field.selectOption("answer");
  await settings.getByLabel("Rule 1 in group 1 variable path").fill("response.city");
  await settings.getByLabel("Rule 1 in group 1 operator").selectOption("exists");
  await expect(settings.getByLabel("Rule 1 in group 1 variable path")).toHaveValue("response.city");
  await settings.getByRole("button", { name: "Add group" }).click();
  await settings.getByLabel("Rule 1 in group 2 field").selectOption("contactTag");
  await settings.getByLabel("Rule 1 in group 2 operator").selectOption("equals");
  await settings.getByLabel("Rule 1 in group 2 value").fill("vip");
  await settings.getByRole("button", { name: "Add rule to group 2" }).click();
  await settings.getByLabel("Rule 2 in group 2 field").selectOption("localTime");
  await settings.getByLabel("Rule 2 in group 2 value").fill("09:30");
  await settings.getByRole("combobox", { name: "Yes next step", exact: true }).selectOption("reply");
  await settings.getByRole("button", { name: "Add no next step" }).click();
  await expect(page.getByRole("searchbox", { name: "Search bot actions" })).toBeFocused();
  await page.getByRole("button", { name: "End", exact: true }).click();
  const endId = (await canvas.getByRole("group", { name: /^End: / }).getAttribute("data-id"))!;
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(3);
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find((node) => node.type === "CONDITION")).toMatchObject({
    branches: { yes: "reply", no: endId },
    config: { conditions: { mode: "all", groups: [
      { mode: "all", rules: [{ field: "answer", operator: "exists", path: "response.city" }] },
      { mode: "all", rules: [{ field: "contactTag", operator: "equals", value: "vip" }, { field: "localTime", operator: "equals", value: "09:30" }] },
    ] } },
  });
  await page.reload();
  await condition.click();
  await expect(settings.getByLabel("Rule 1 in group 1 variable path")).toHaveValue("response.city");
  await expect(settings.getByLabel("Rule 2 in group 2 value")).toHaveValue("09:30");
  await expect(settings.getByRole("combobox", { name: "Yes next step", exact: true })).toHaveValue("reply");
  await expect(settings.getByRole("combobox", { name: "No next step", exact: true })).toHaveValue(endId);
  await settings.getByRole("button", { name: "Remove group 2" }).click();
  await expect(settings.getByLabel("Rule 1 in group 2 value")).toBeHidden();
});

test("the inspector edits and saves a message through its named fields", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-reply").click();
  await expect(page.getByLabel("Advanced raw config JSON")).toHaveCount(0);
  await expect(page.getByLabel("Step name")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Next step" })).toBeVisible();
  await page.getByLabel("Message text").fill("Corrected welcome");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find((node) => node.id === "reply")?.config.text).toBe("Corrected welcome");
});

test("deleting the no-reply target clears the saved timeout route", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await page.getByRole("button", { name: "Wait for reply", exact: true }).click();
  const timeoutTarget = page.getByLabel("If there is no reply");
  await timeoutTarget.selectOption("reply");
  await canvas.getByTestId("rf__node-reply").click();
  await page.getByRole("button", { name: "Delete node" }).click();
  await canvas.locator(".react-flow__node").filter({ hasText: "Wait for reply" }).click();
  await expect(timeoutTarget).toHaveValue("");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find((node) => node.type === "WAIT_FOR_REPLY")?.config.timeoutNodeId).toBe("");
  expect(saves[0].nodes.some((node) => node.id === "reply")).toBe(false);
});

test("canvas plus connects a trigger, and focused Delete preserves the trigger and clears its edge", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  const confirms: string[] = [];
  page.on("dialog", async (dialog) => {
    confirms.push(dialog.message());
    await dialog.accept();
  });
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const diagram = canvas.getByRole("group", { name: "Flow diagram" });
  const settings = page.getByRole("complementary", { name: "Step settings" });
  const palette = page.getByRole("complementary", { name: "Bot actions" });
  const start = canvas.getByTestId("rf__node-start");
  const plus = start.getByRole("button", { name: "Add step after trigger" });
  const search = palette.getByRole("searchbox");
  await start.press("Enter");
  await expect(settings.getByRole("button", { name: "Delete node" })).toBeDisabled();
  await start.press("Delete");
  await expect(start).toBeVisible();
  const edit = settings.getByRole("button", { name: "Edit trigger" });
  await edit.click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await expect(edit).toBeFocused();
  await plus.press("Enter");
  await expect(search).toBeFocused();
  await expect(palette.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  await palette.getByRole("button", { name: "Cancel connected add" }).click();
  await expect(plus).toBeFocused();
  await plus.click();
  await palette.getByRole("button", { name: "End", exact: true }).click();
  const added = diagram.getByRole("group", { name: /^End: / });
  await expect(added).toBeVisible();
  await expect(diagram.locator(".react-flow__edge")).toHaveCount(1);
  await expect(plus).toHaveCount(0);
  const stepName = settings.getByLabel("Step name");
  await stepName.fill("Finish flow");
  await stepName.press("Home");
  await stepName.press("Delete");
  await expect(stepName).toHaveValue("inish flow");
  const renamed = diagram.getByRole("group", { name: /^inish flow: / });
  await renamed.click();
  await expect(renamed).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(renamed).toHaveCount(0);
  await expect(diagram.locator(".react-flow__edge")).toHaveCount(0);
  await expect(plus).toBeVisible();
  await expect(diagram).toBeFocused();
  expect(confirms).toEqual(['Delete "inish flow" and its connections?']);
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].nodes.map(({ id }) => id)).toEqual(["start", "reply"]);
  expect(saves[0].edges).toEqual([]);
});

test("reply buttons have independent canvas outputs, saved paths and interactive preview", async ({ page, baseURL }) => {
  const { saves, tests } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await page.getByRole("button", { name: "Add next step" }).click();
  await page.getByRole("button", { name: "Send reply buttons", exact: true }).click();
  const prompt = canvas.locator(".react-flow__node").filter({ hasText: "Send reply buttons" });
  await page.getByLabel("Body text").fill("Choose a team");
  await page.getByPlaceholder("Button 1").fill("Sales");
  await page.getByRole("button", { name: "Add button", exact: true }).click();
  await page.getByPlaceholder("Button 2").fill("Support");

  await page.getByRole("button", { name: "End", exact: true }).click();
  const endNode = canvas.getByRole("group", { name: /^End: / });
  const endId = (await endNode.getAttribute("data-testid"))!.replace("rf__node-", "");
  await prompt.click();
  await page.getByRole("combobox", { name: "Sales next step", exact: true }).selectOption(endId);
  const reply = canvas.getByTestId("rf__node-reply");
  await drag(page, prompt.getByLabel("Connect Support"), await centerOf(reply.locator(".react-flow__handle.target")));
  await expect(page.getByRole("combobox", { name: "Support next step", exact: true })).toHaveValue("reply");
  await page.getByRole("combobox", { name: "Typed reply next step", exact: true }).selectOption("reply");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(4);

  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  const savedPrompt = saves[0].nodes.find((node) => node.type === "BUTTONS")!;
  expect(savedPrompt.branches).toEqual({ "button:btn_1": endId, "button:btn_2": "reply", typed: "reply" });
  expect(savedPrompt.next).toBeUndefined();
  await page.reload();
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(4);
  await prompt.click();
  await expect(page.getByRole("combobox", { name: "Sales next step", exact: true })).toHaveValue(endId);
  await expect(page.getByRole("combobox", { name: "Support next step", exact: true })).toHaveValue("reply");
  await expect(page.getByRole("combobox", { name: "Typed reply next step", exact: true })).toHaveValue("reply");

  await canvas.getByRole("button", { name: "Test chatbot" }).click();
  const preview = page.getByRole("dialog", { name: "Test chatbot" });
  await preview.getByRole("button", { name: "Start", exact: true }).click();
  await preview.getByRole("button", { name: "Support" }).click();
  await expect(preview.getByText("Welcome")).toBeVisible();
  expect(tests.at(-1)?.replies).toEqual([{ nodeId: savedPrompt.id, kind: "button", buttonId: "btn_2" }]);
  await preview.getByRole("button", { name: "Start over" }).click();
  await preview.getByRole("button", { name: "Start", exact: true }).click();
  await preview.getByLabel("Typed reply").fill("Sales");
  await preview.getByRole("button", { name: "Send test reply" }).click();
  await expect(preview.getByText("Welcome")).toBeVisible();
  expect(tests.at(-1)?.replies).toEqual([{ nodeId: savedPrompt.id, kind: "text", text: "Sales" }]);
});

test("Switch cases and default wiring save as branches and survive reload", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await page.getByRole("button", { name: "Add next step" }).click();
  await page.getByRole("button", { name: "Switch", exact: true }).click();
  await page.getByLabel("Variable to match").fill("contact.intent");
  await page.getByLabel("Case value").fill("SaLeS");
  await page.getByLabel("New case next step").selectOption("reply");
  await page.getByRole("button", { name: "Add case" }).click();
  await expect(page.getByRole("combobox", { name: "sales next step", exact: true })).toHaveValue("reply");
  const switchNode = canvas.locator(".react-flow__node").filter({ hasText: "Switch" });
  const reply = canvas.getByTestId("rf__node-reply");
  await drag(page, switchNode.getByLabel("Connect Default"), await centerOf(reply.locator(".react-flow__handle.target")));
  await expect(page.getByLabel("Default next step")).toHaveValue("reply");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(3);
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find((node) => node.type === "SWITCH")).toMatchObject({
    config: { field: "contact.intent" }, branches: { sales: "reply", default: "reply" },
  });
  expect(saves[0].nodes.find((node) => node.type === "SWITCH")?.config).not.toHaveProperty("branches");
  await page.reload();
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(3);
  await switchNode.click();
  await expect(page.getByRole("combobox", { name: "sales next step", exact: true })).toHaveValue("reply");
  await expect(page.getByLabel("Default next step")).toHaveValue("reply");
});

test("canvas drop, movement, and wiring survive save and reload", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const start = canvas.getByTestId("rf__node-start");
  const reply = canvas.getByTestId("rf__node-reply");
  await expect(reply).toBeVisible();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();

  const initialPosition = await reply.evaluate((node) => node.style.transform);
  const replyCenter = await centerOf(reply);
  await drag(page, reply, { x: replyCenter.x - 75, y: replyCenter.y - 65 });
  await expect.poll(() => reply.evaluate((node) => node.style.transform)).not.toBe(initialPosition);
  const movedPosition = await reply.evaluate((node) => node.style.transform);

  await page.getByRole("searchbox", { name: "Search bot actions" }).fill("end");
  const graph = canvas.locator(".react-flow");
  const bounds = (await graph.boundingBox())!;
  await page.getByRole("button", { name: "End", exact: true }).dragTo(graph, {
    targetPosition: { x: Math.floor(bounds.width * 0.7), y: Math.floor(bounds.height * 0.48) },
  });
  await expect(canvas.locator(".react-flow__node")).toHaveCount(3);

  await drag(page, start.locator(".react-flow__handle.source"), await centerOf(reply.locator(".react-flow__handle.target")));
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(1);
  await reply.getByText("Welcome").click();
  const nextStep = page.getByLabel("Next step", { exact: true });
  await nextStep.selectOption({ label: await nextStep.getByRole("option", { name: /^End · / }).innerText() });
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(2);

  await expect(canvas.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(canvas.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
  expect(saves).toHaveLength(1);
  const saved = saves[0];
  const end = saved.nodes.find((node) => node.type === "END")!;
  expect(saved.edges).toEqual([{ from: "start", to: "reply" }, { from: "reply", to: end.id }]);
  expect(saved.nodes.find((node) => node.id === "reply")?.next).toBe(end.id);
  expect(saved.nodes.find((node) => node.id === "start")?.config._editor.note).toBe("Existing editor metadata");

  await page.reload();
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(2);
  await expect(canvas.getByTestId(`rf__node-${end.id}`)).toBeVisible();
  expect(await reply.evaluate((node) => node.style.transform)).toBe(movedPosition);
  await reply.getByText("Welcome").click();
  await expect(nextStep).toHaveValue(end.id);
});

test("publish explains missing step settings before submitting", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-reply").click();
  await page.getByLabel("Message text").fill("");
  await expect(canvas.getByRole("button", { name: "1 to fix" })).toBeVisible();
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await canvas.getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish chatbot" });
  await expect(publish.getByText("MESSAGE: Message text is empty.", { exact: false })).toBeVisible();
  await expect(publish.getByRole("button", { name: "Publish version" })).toBeDisabled();
});

test("published edits save as a draft and a failed unpublish keeps the canvas open", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog", { name: "Publish chatbot" }).getByRole("button", { name: "Publish version" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(canvas.getByRole("button", { name: "Publish changes" })).toBeDisabled();
  await page.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Unpublish failed. Try again." })).toBeVisible();
  await expect(canvas.getByTestId("rf__node-reply")).toBeVisible();
});

test("versions compare a draft, load an older draft and roll it back as a new live version", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish chatbot" });
  await publish.getByLabel("What changed? (optional)").fill("Original welcome");
  await publish.getByRole("button", { name: "Publish version" }).click();
  const reply = canvas.getByTestId("rf__node-reply");
  await reply.click();
  await page.getByLabel("Message text").fill("Version two welcome");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Unpublished draft changes")).toBeVisible();

  const history = page.getByRole("dialog", { name: "Chatbot versions" });
  await canvas.getByRole("button", { name: "Versions" }).click();
  await expect(history.getByText("Original welcome")).toBeVisible();
  await history.getByRole("button", { name: "Compare version 1" }).click();
  await expect(history.getByText("Changed step reply (MESSAGE)")).toBeVisible();
  await history.getByRole("button", { name: "Close" }).click();

  await canvas.getByRole("button", { name: "Publish changes" }).click();
  await page.getByRole("dialog", { name: "Publish chatbot changes" }).getByRole("button", { name: "Publish version" }).click();
  await expect(page.getByText("Published · v2")).toBeVisible();
  await canvas.getByRole("button", { name: "Versions" }).click();
  await history.getByRole("button", { name: "Load version 1 as draft" }).click();
  await expect(reply).toContainText("Welcome");
  await expect(page.getByText("Published · v2")).toBeVisible();
  await canvas.getByRole("button", { name: "Versions" }).click();
  await history.getByRole("button", { name: "Roll back to version 1" }).click();
  await expect(page.getByText("Published · v3")).toBeVisible();
  await expect(reply).toContainText("Welcome");
});

test("click-to-add connects the next step and a save keeps newer edits dirty", async ({ page, baseURL }) => {
  let allowFirstSave!: () => void;
  const firstSave = new Promise<void>((resolve) => { allowFirstSave = resolve; });
  const { saves, tests } = await mockBuilder(page, baseURL!, firstSave);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await page.getByRole("button", { name: "Add next step" }).click();
  const search = page.getByRole("searchbox", { name: "Search bot actions" });
  await expect(search).toBeFocused();
  await search.fill("whatsapp");
  await page.getByRole("complementary", { name: "Bot actions" }).getByRole("button", { name: "Send WhatsApp message", exact: true }).click();
  await expect(canvas.locator(".react-flow__node")).toHaveCount(3);
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.getByLabel("Message text")).toHaveValue("");
  await page.getByLabel("Message text").fill("Hello {{first_name}}");
  await expect(page.getByLabel("Customer preview")).toContainText("Hello Asha");
  await page.getByLabel("Message text").fill("This message exists only on the canvas");
  await canvas.getByRole("button", { name: "Test chatbot" }).click();
  const preview = page.getByRole("dialog", { name: "Test chatbot" });
  await preview.getByLabel("Sample incoming message").fill("support");
  await preview.getByRole("button", { name: "Start", exact: true }).click();
  await expect(preview.getByText("This message exists only on the canvas")).toBeVisible();
  expect(saves).toEqual([]);
  expect(tests).toHaveLength(1);
  expect(tests[0].triggerText).toBe("support");
  const draftMessage = tests[0].definition.nodes.find((node) => node.config.text === "This message exists only on the canvas");
  expect(draftMessage).toBeDefined();
  expect(tests[0].definition.edges).toEqual([{ from: "start", to: draftMessage?.id }]);
  await preview.getByRole("button", { name: "Close" }).click();
  await expect(canvas.getByTestId(`rf__node-${draftMessage?.id}`).locator('[data-preview-visited="true"]')).toBeVisible();

  const save = canvas.getByRole("button", { name: "Save draft" });
  try {
    await save.click();
    await expect.poll(() => saves.length).toBe(1);
    await page.getByLabel("Message text").fill("The newer welcome message");
  } finally {
    allowFirstSave();
  }
  await expect(save).toBeEnabled();
  await expect(canvas.getByText("Unsaved changes")).toBeVisible();
  await save.click();
  await expect(save).toBeDisabled();
  expect(saves).toHaveLength(2);
  const newMessage = saves[1].nodes.find((node) => node.config.text === "The newer welcome message")!;
  expect(newMessage.config._editor.position).not.toEqual({ x: 120, y: 90 });
  expect(saves[1].nodes.find((node) => node.id === "start")?.next).toBe(newMessage.id);
  await page.reload();
  const savedMessage = canvas.getByTestId(`rf__node-${newMessage.id}`);
  await expect(savedMessage).toContainText("The newer welcome message");
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await page.getByLabel("Next step", { exact: true }).selectOption("");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(0);
  await save.click();
  await expect(save).toBeDisabled();
  expect(saves[2].nodes.find((node) => node.id === "start")?.next).toBeUndefined();
});

test("Start connection has green insert and red disconnect controls while other connections use keyboard Delete", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("nx-theme", "light"));
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  const palette = page.getByRole("complementary", { name: "Bot actions" });
  const triggerPlus = canvas.getByRole("button", { name: "Add step after trigger" });
  await expect(triggerPlus).toHaveCSS("color", "rgb(6, 95, 70)");
  await expect(canvas.getByRole("button", { name: /Add step after Send WhatsApp message/ })).toHaveCount(0);
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await page.getByRole("button", { name: "Add next step" }).click();
  await palette.getByRole("button", { name: "Send WhatsApp message", exact: true }).click();
  const insert = canvas.getByRole("button", { name: "Insert step between Start and Send WhatsApp message" });
  const disconnect = canvas.getByRole("button", { name: "Disconnect Start and Send WhatsApp message" });
  await expect(insert).toHaveCSS("background-color", "rgb(236, 253, 245)");
  await expect(disconnect).toHaveCSS("background-color", "rgb(254, 242, 242)");
  await expect(insert).toHaveCSS("color", "rgb(6, 95, 70)");
  await expect(disconnect).toHaveCSS("color", "rgb(185, 28, 28)");
  await insert.click();
  const cancel = canvas.getByRole("button", { name: "Cancel inserting a step between Start and Send WhatsApp message" });
  await expect(cancel).toHaveCSS("color", "rgb(185, 28, 28)");
  await cancel.click();
  await insert.click();
  await palette.getByRole("button", { name: "Send image", exact: true }).click();
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(2);
  await expect(canvas.getByRole("button", { name: /^Insert step between/ })).toHaveCount(1);
  await expect(canvas.getByRole("button", { name: /^Disconnect/ })).toHaveCount(1);
  const save = canvas.getByRole("button", { name: "Save draft" });
  await save.click();
  await expect(save).toBeDisabled();
  const image = saves[0].nodes.find((node) => node.type === "IMAGE")!;
  expect(saves[0].nodes.find((node) => node.id === "start")?.next).toBe(image.id);
  expect(image.next).toBe(saves[0].nodes.find((node) => node.type === "MESSAGE" && node.id !== "reply")?.id);
  await page.evaluate(() => {
    localStorage.setItem("nx-theme", "dark");
    window.dispatchEvent(new Event("nx-theme-changed"));
  });
  const darkInsert = canvas.getByRole("button", { name: "Insert step between Start and Send image" });
  const darkDisconnect = canvas.getByRole("button", { name: "Disconnect Start and Send image" });
  await expect(darkInsert).toHaveCSS("background-color", "rgb(28, 73, 56)");
  await darkDisconnect.hover();
  await expect(darkDisconnect).toHaveCSS("background-color", "rgb(98, 48, 57)");
  await canvas.getByRole("button", { name: "Disconnect Start and Send image" }).click();
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(1);
  await expect(canvas.getByTestId(`rf__node-${image.id}`)).toBeVisible();
  await save.click();
  await expect(save).toBeDisabled();
  expect(saves[1].nodes.find((node) => node.id === "start")?.next).toBeUndefined();
  await expect(triggerPlus).toBeVisible();
  await expect(canvas.getByRole("button", { name: /^Disconnect/ })).toHaveCount(0);

  const otherConnection = canvas.getByRole("group", { name: "Connection from Send image to Send WhatsApp message" });
  await otherConnection.press("Enter");
  await expect(otherConnection).toHaveClass(/\bselected\b/);
  await otherConnection.press("Delete");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(0);
  await expect(canvas.getByTestId(`rf__node-${image.id}`)).toBeVisible();
  await save.click();
  await expect(save).toBeDisabled();
  expect(saves[2].edges).toEqual([]);
});

test("intent labels and summary controls persist in the draft without calling AI", async ({page,baseURL})=>{
  const {saves,tests}=await mockBuilder(page,baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const palette=page.getByRole("complementary",{name:"Bot actions"});
  const canvas=page.getByRole("region",{name:"Chatbot canvas"});
  const add=async(name:string)=>{
    await page.getByRole("searchbox",{name:"Search bot actions"}).fill(name);
    await palette.getByRole("button",{name,exact:true}).click();
  };
  await add("AI classify intent");
  await page.getByLabel("New intent").fill("returns");
  await page.getByRole("button",{name:"Add intent"}).click();
  await page.getByLabel("Business context").fill("Returns and exchanges");
  await add("AI summarize");
  await page.getByLabel("Summary focus").fill("Outstanding support requests");
  await page.getByLabel("Recent messages").selectOption("20");
  await canvas.getByRole("button",{name:"Save draft"}).click();
  await expect.poll(()=>saves.length).toBe(1);
  expect(saves[0].nodes.find(n=>n.type==="AI_CLASSIFY_INTENT")?.config).toMatchObject({labels:["pricing","support","booking","returns"],context:"Returns and exchanges"});
  expect(saves[0].nodes.find(n=>n.type==="AI_SUMMARIZE")?.config).toMatchObject({focus:"Outstanding support requests",lookback:20});
  expect(tests).toEqual([]);
});

test('list menu choices appear on the canvas and follow inspector edits without raw IDs', async ({ page, baseURL }) => {
 const {saves} = await mockBuilder(page, baseURL!);
 await page.goto('/flows/builder-fixture/edit');
 const canvas=page.getByRole('region',{name:'Chatbot canvas'});
 await canvas.getByTestId('rf__node-start').click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
 await page.getByRole('button',{name:'Add next step'}).click();
 await page.getByRole('button',{name:'Send list menu',exact:true}).click();
 const list=canvas.locator('.react-flow__node').filter({hasText:'Send list menu'});
 await expect(list.getByText('Choice 1',{exact:true})).toBeVisible();
 await expect(list.getByText('Choice 2',{exact:true})).toBeVisible();
 await page.getByLabel('Choice 1 title').fill('Track my order');
 await expect(list.getByText('Track my order',{exact:true})).toBeVisible();
 await expect(list.locator('.font-mono')).toHaveCount(0);
 await page.getByRole('button',{name:'Remove choice 2',exact:true}).click();
 await expect(list.getByText('Choice 2',{exact:true})).toHaveCount(0);
 await canvas.getByRole('button',{name:'Save draft'}).click();
 await expect.poll(()=>saves.length).toBe(1);
 expect(saves[0].nodes.find(n=>n.type==='LIST')?.config).toMatchObject({rows:[{title:'Track my order'}]});
 await page.reload();
 await expect(canvas.getByText('Track my order',{exact:true})).toBeVisible();
});

test("list choices follow WhatsApp limits and each opens its own path", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Close trigger settings" }).click();
  await page.getByRole("button", { name: "Add next step" }).click();
  await page.getByRole("button", { name: "Send list menu", exact: true }).click();
  await page.getByLabel("Body text").fill("How can we help?");
  await page.getByLabel("Choice 1 title").fill("Track my order");
  await page.getByLabel("Choice 2 title").fill("Talk to a person");
  await expect(page.getByLabel("Choice 1 title")).toHaveAttribute("maxlength", "24");
  await page.getByRole("combobox", { name: "Track my order next step", exact: true }).selectOption("reply");

  await page.getByRole("button", { name: "Move choice 2 up" }).click();
  await expect(page.getByLabel("Choice 1 title")).toHaveValue("Talk to a person");
  await expect(page.getByRole("combobox", { name: "Track my order next step", exact: true })).toHaveValue("reply");
  for (let count = 2; count < 10; count += 1) await page.getByRole("button", { name: "Add choice", exact: true }).click();
  await expect(page.getByText("10 of 10 used")).toBeVisible();
  await expect(page.getByRole("button", { name: "WhatsApp allows up to 10" })).toBeDisabled();

  await page.getByLabel("Body text").fill("x".repeat(4097));
  await expect(page.getByText("Shorten the message text to 4096 characters (now 4097).").first()).toBeVisible();
  await page.getByLabel("Body text").fill("How can we help?");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect.poll(() => saves.length).toBe(1);
  const list = saves[0].nodes.find((node) => node.type === "LIST")!;
  expect(list.branches).toEqual({ "button:row_1": "reply" });
  expect(list.next).toBeUndefined();
});

test("the action filter and trigger groups keep each menu short", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const actions = page.getByRole("complementary", { name: "Bot actions" });
  await actions.getByRole("button", { name: "Logic", exact: true }).click();
  await expect(actions.getByRole("button", { name: "Switch", exact: true })).toBeVisible();
  await expect(actions.getByRole("button", { name: "Send image", exact: true })).toHaveCount(0);
  await actions.getByLabel("Search bot actions").fill("image");
  await expect(actions.getByRole("button", { name: "Send image", exact: true })).toBeVisible();

  await page.getByRole("region", { name: "Chatbot canvas" }).getByTestId("rf__node-start").click();
  const triggers = page.getByRole("group", { name: "Triggers" });
  await expect(triggers.getByRole("button", { name: "Match keyword" })).toHaveAttribute("aria-pressed", "true");
  await expect(triggers.getByRole("button", { name: "Shopify order paid" })).toBeHidden();
  await triggers.getByRole("button", { name: /^Orders and payments/ }).click();
  await triggers.getByRole("button", { name: "Shopify order paid" }).click();
  await expect(triggers.getByRole("button", { name: "Shopify order paid" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Start with a Template step.")).toBeVisible();
});

test("Undo and Redo follow canvas edits and disable at each end of the history", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/flows/builder-fixture/edit");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const nodes = page.locator(".react-flow__node");
  await expect(nodes.first()).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  const before = await nodes.count();
  // Let the opening canvas become the first history entry.
  await page.waitForTimeout(600);
  await page.getByTestId("rf__node-reply").click();
  await page.getByRole("button", { name: "Delete node" }).click();
  await expect(nodes).toHaveCount(before - 1);
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(nodes).toHaveCount(before);
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(nodes).toHaveCount(before - 1);
  await expect(redo).toBeDisabled();
});

test("Translate makes a copy, reports what to check and leaves this chatbot alone", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  const asked: unknown[] = [];
  await page.route("**/api/v1/flows/builder-fixture/translate", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    asked.push(route.request().postDataJSON());
    const headers = { "access-control-allow-origin": new URL(baseURL!).origin, "access-control-allow-credentials": "true" };
    if (asked.length === 1) return route.fulfill({ status: 409, headers, json: { success: false, error: { code: "CONFLICT", message: "AI translation is not set up on this platform yet." } } });
    return route.fulfill({ status: 201, headers, json: { success: true, data: { id: "copy", name: "Builder fixture (Tamil)", translated: 4, untranslated: ["menu"], review: ["check"] } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/flows/builder-fixture/edit");
  await page.getByRole("button", { name: "Translate", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Translate" });
  await dialog.getByRole("combobox", { name: "Translate into" }).selectOption("ta");
  await dialog.getByRole("button", { name: "Make a translated copy" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("AI translation is not set up on this platform yet.");
  await dialog.getByRole("button", { name: "Make a translated copy" }).click();
  await expect(dialog.getByText("Builder fixture (Tamil) is ready")).toBeVisible();
  await expect(dialog.getByText(/did not fit: menu\./)).toBeVisible();
  await expect(dialog.getByText(/AI instructions: check\./)).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Open the copy" })).toHaveAttribute("href", "/flows/copy/edit");
  expect(asked).toEqual([{ language: "ta" }, { language: "ta" }]);
  expect(saves).toHaveLength(0);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("a keyword chatbot without words is explained and cannot go live", async ({ page, baseURL }) => {
  await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-start").click();
  const keywords = page.getByLabel("Words that start this chatbot");
  await keywords.fill("x".repeat(41));
  await keywords.press("Enter");
  await expect(page.getByText("is too long.", { exact: false })).toBeVisible();
  await keywords.fill("");
  await page.getByRole("button", { name: "Remove support" }).click();
  await expect(page.getByText("Add at least one word, or this chatbot never starts.")).toBeVisible();
  await page.getByRole("button", { name: "Save settings" }).click();
  await canvas.getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish chatbot" });
  await expect(publish.getByText("Add at least one keyword, such as hi or hello.")).toBeVisible();
  await expect(publish.getByRole("button", { name: "Publish version" })).toBeDisabled();
});

test("the API step saves its address, headers and body", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const actions = page.getByRole("complementary", { name: "Bot actions" });
  await actions.getByLabel("Search bot actions").fill("webhook");
  await actions.getByRole("button", { name: "Call external webhook", exact: true }).click();
  await page.getByLabel("URL", { exact: true }).fill("https://example.test/orders");
  await page.getByRole("button", { name: "Add header" }).click();
  await page.getByLabel("Header name").fill("X-Shop");
  await page.getByLabel("Header value").fill("demo");
  await page.getByLabel("Body (optional)").fill('{"name":"{{contactName}}"}');
  await page.getByRole("region", { name: "Chatbot canvas" }).getByRole("button", { name: "Save draft" }).click();
  await expect.poll(() => saves.at(-1)?.nodes.find((node) => node.type === "WEBHOOK")?.config).toMatchObject({
    url: "https://example.test/orders", headers: { "X-Shop": "demo" }, body: '{"name":"{{contactName}}"}',
  });
  await page.getByRole("button", { name: "Remove header X-Shop" }).click();
  await expect(page.getByLabel("Header name")).toHaveCount(0);
});
