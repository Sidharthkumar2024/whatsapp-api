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
    _editor: { position: { x: number; y: number }; note?: string };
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
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PATCH, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
      case "/api/v1/ai-agents":
        return success({ agents: [] });
      case "/api/v1/flows":
        return success([{ id: "builder-fixture", name: "Support bot" }]);
      case "/api/v1/flows/node-types":
        return success([
          { type: "START", label: "Start" },
          { type: "MESSAGE", label: "Send WhatsApp message" },
          { type: "BUTTONS", label: "Send reply buttons" },
          { type: "WAIT_FOR_REPLY", label: "Wait for reply" },
          { type: "SWITCH", label: "Switch" },
          { type: "END", label: "End" },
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
        } else {
          draft ??= definition;
          const { timeoutMinutes, fallbackMessage, trigger, triggerKeywords } = body;
          draftSettings = { timeoutMinutes, fallbackMessage, trigger, triggerKeywords };
          settingsSaves.push(draftSettings);
        }
        revision += 1;
        if (saves.length + settingsSaves.length === 1) await holdFirstSave;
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
  const keywords = page.getByLabel("Keywords (comma-separated)");
  const save = page.getByRole("button", { name: "Save settings" });
  await keywords.fill("sales, billing");
  try {
    await save.click();
    await expect.poll(() => settingsSaves.length).toBe(1);
    await keywords.fill("sales, billing, support");
  } finally {
    allowFirstSave();
  }
  await expect(page.getByText("Draft settings saved.")).toBeVisible();
  await expect(keywords).toHaveValue("sales, billing, support");
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await expect(publish).toBeDisabled();
  await save.click();
  await expect(publish).toBeEnabled();
  expect(settingsSaves.map((settings) => settings.triggerKeywords)).toEqual([
    ["sales", "billing"], ["sales", "billing", "support"],
  ]);
});

test("advanced configuration rejects non-object JSON without replacing node values", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-reply").click();
  const raw = page.getByLabel("Advanced raw config JSON");
  await raw.fill("null");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("Enter a valid JSON object.")).toBeVisible();
  await expect(page.getByLabel("Message text")).toHaveValue("Welcome");
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();

  await raw.fill('{"text":"Corrected welcome"}');
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByLabel("Message text")).toHaveValue("Corrected welcome");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find((node) => node.id === "reply")?.config.text).toBe("Corrected welcome");
});

test("deleting the no-reply target clears the saved timeout route", async ({ page, baseURL }) => {
  const { saves } = await mockBuilder(page, baseURL!);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await page.getByRole("button", { name: "WAIT_FOR_REPLY Wait for reply" }).click();
  const timeoutTarget = page.getByLabel("If there is no reply");
  await timeoutTarget.selectOption("reply");
  await canvas.getByTestId("rf__node-reply").click();
  await page.getByRole("button", { name: "Delete node" }).click();
  await canvas.locator(".react-flow__node").filter({ hasText: "WAIT_FOR_REPLY" }).click();
  await expect(timeoutTarget).toHaveValue("");
  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(saves[0].nodes.find((node) => node.type === "WAIT_FOR_REPLY")?.config.timeoutNodeId).toBe("");
  expect(saves[0].nodes.some((node) => node.id === "reply")).toBe(false);
});

test("reply buttons have independent canvas outputs, saved paths and interactive preview", async ({ page, baseURL }) => {
  const { saves, tests } = await mockBuilder(page, baseURL!);
  await page.goto("/flows/builder-fixture/edit");
  const canvas = page.getByRole("region", { name: "Chatbot canvas" });
  await canvas.getByTestId("rf__node-start").click();
  await page.getByRole("button", { name: "Add next step" }).click();
  await page.getByRole("button", { name: "BUTTONS Send reply buttons" }).click();
  const prompt = canvas.locator(".react-flow__node").filter({ hasText: "BUTTONS" });
  await page.getByLabel("Body text").fill("Choose a team");
  await page.getByPlaceholder("Button 1").fill("Sales");
  await page.getByRole("button", { name: "Add button" }).click();
  await page.getByPlaceholder("Button 2").fill("Support");

  await page.getByRole("button", { name: "END End", exact: true }).click();
  const endNode = canvas.locator(".react-flow__node").filter({ hasText: "END" });
  const endId = (await endNode.getAttribute("data-testid"))!.replace("rf__node-", "");
  await prompt.click();
  await page.getByLabel("Sales next step").selectOption(endId);
  const reply = canvas.getByTestId("rf__node-reply");
  await drag(page, prompt.getByLabel("Connect Support"), await centerOf(reply.locator(".react-flow__handle.target")));
  await expect(page.getByLabel("Support next step")).toHaveValue("reply");
  await page.getByLabel("Typed reply next step").selectOption("reply");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(4);

  await canvas.getByRole("button", { name: "Save draft" }).click();
  await expect(canvas.getByRole("button", { name: "Save draft" })).toBeDisabled();
  const savedPrompt = saves[0].nodes.find((node) => node.type === "BUTTONS")!;
  expect(savedPrompt.branches).toEqual({ "button:btn_1": endId, "button:btn_2": "reply", typed: "reply" });
  expect(savedPrompt.next).toBeUndefined();
  await page.reload();
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(4);
  await prompt.click();
  await expect(page.getByLabel("Sales next step")).toHaveValue(endId);
  await expect(page.getByLabel("Support next step")).toHaveValue("reply");
  await expect(page.getByLabel("Typed reply next step")).toHaveValue("reply");

  await canvas.getByRole("button", { name: "Test chatbot" }).click();
  const preview = page.getByRole("dialog", { name: "Test chatbot" });
  await preview.getByRole("button", { name: "Run preview" }).click();
  await preview.getByRole("button", { name: "Support" }).click();
  await expect(preview.getByText("Welcome")).toBeVisible();
  expect(tests.at(-1)?.replies).toEqual([{ nodeId: savedPrompt.id, kind: "button", buttonId: "btn_2" }]);
  await preview.getByRole("button", { name: "Run preview" }).click();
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
  await page.getByRole("button", { name: "Add next step" }).click();
  await page.getByRole("button", { name: "SWITCH Switch" }).click();
  await page.getByLabel("Variable to match").fill("contact.intent");
  await page.getByLabel("Case value").fill("SaLeS");
  await page.getByLabel("New case next step").selectOption("reply");
  await page.getByRole("button", { name: "Add case" }).click();
  await expect(page.getByRole("combobox", { name: "sales next step", exact: true })).toHaveValue("reply");
  const switchNode = canvas.locator(".react-flow__node").filter({ hasText: "SWITCH" });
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
  const bounds = (await canvas.boundingBox())!;
  await page.getByRole("button", { name: "END End", exact: true }).dragTo(canvas, {
    targetPosition: { x: Math.floor(bounds.width * 0.7), y: Math.floor(bounds.height * 0.48) },
  });
  await expect(canvas.locator(".react-flow__node")).toHaveCount(3);

  await drag(page, start.locator(".react-flow__handle.source"), await centerOf(reply.locator(".react-flow__handle.target")));
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(1);
  await reply.getByText("Welcome").click();
  const nextStep = page.getByLabel("Next step", { exact: true });
  await nextStep.selectOption({ label: await nextStep.getByRole("option", { name: /^END · / }).innerText() });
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
  await page.getByRole("button", { name: "Add next step" }).click();
  const search = page.getByRole("searchbox", { name: "Search bot actions" });
  await expect(search).toBeFocused();
  await search.fill("whatsapp");
  await page.getByRole("button", { name: /Send WhatsApp message/ }).click();
  await expect(canvas.locator(".react-flow__node")).toHaveCount(3);
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.getByLabel("Message text")).toHaveValue("Hello!");
  await page.getByLabel("Message text").fill("This message exists only on the canvas");
  await canvas.getByRole("button", { name: "Test chatbot" }).click();
  const preview = page.getByRole("dialog", { name: "Test chatbot" });
  await preview.getByLabel("Sample incoming message").fill("support");
  await preview.getByRole("button", { name: "Run preview" }).click();
  await expect(preview.getByText("This message exists only on the canvas")).toBeVisible();
  expect(saves).toEqual([]);
  expect(tests).toHaveLength(1);
  expect(tests[0].triggerText).toBe("support");
  const draftMessage = tests[0].definition.nodes.find((node) => node.config.text === "This message exists only on the canvas");
  expect(draftMessage).toBeDefined();
  expect(tests[0].definition.edges).toEqual([{ from: "start", to: draftMessage?.id }]);
  await preview.getByRole("button", { name: "Close" }).click();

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
  await canvas.getByTestId("rf__node-start").getByText("start", { exact: true }).click();
  await page.getByLabel("Next step", { exact: true }).selectOption("");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(0);
  await save.click();
  await expect(save).toBeDisabled();
  expect(saves[2].nodes.find((node) => node.id === "start")?.next).toBeUndefined();
});
