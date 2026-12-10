import { expect, test, type Page } from "@playwright/test";

const activeFlow = { id: "flow-active", name: "Instagram welcome", isActive: true, isPublished: true, whatsappEnabled: true, nativeBindings: [{ channel: "INSTAGRAM" }, { channel: "FACEBOOK" }], trigger: "message_received", triggerKeywords: [], updatedAt: "2026-12-05T10:00:00Z" };
const draftFlow = { ...activeFlow, id: "flow-draft", name: "Saved draft", isActive: false, isPublished: false, nativeBindings: [] };
const whatsappOnlyFlow = { ...activeFlow, id: "whatsapp-only", name: "WhatsApp-only welcome", nativeBindings: [] };
const nativeDraft = { ...draftFlow, id: "native-draft", name: "Unassigned native draft", whatsappEnabled: false };
const instagramDraft = { ...draftFlow, id: "instagram-draft", name: "Instagram prepared draft", description: "Instagram DM chatbot draft" };
const activeAgent = { id: "agent-active", name: "Support AI", description: "Saved knowledge assistant", status: "ACTIVE" };
const draftAgent = { ...activeAgent, id: "agent-draft", name: "Draft AI", status: "DRAFT" };
const options = [{ channel: "INSTAGRAM", accountId: "instagram-account", label: "@studio", available: true, boundAgentId: null }, { channel: "FACEBOOK", accountId: "page-account", label: "Studio Page", available: true, boundAgentId: null }, { channel: "WEBCHAT", accountId: "workspace", label: "Website", available: true, boundAgentId: activeAgent.id }];
async function fixture(page: Page, baseURL: string, settings: { role?: "BUSINESS_ADMIN" | "TEAM_LEAD"; denied?: boolean; channelOff?: boolean; productsOff?: boolean; visualOff?: boolean; aiOff?: boolean; holdFlows?: boolean; unavailable?: boolean; theme?: string; longNames?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  let actor = "first-owner", version = 1;
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: actor, tenantId: `${actor}-workspace`, role: settings.role ?? "BUSINESS_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  const state = { unavailable: !!settings.unavailable, failCreate: false, onlyWhatsApp: false, arrived: false, oldCompleted: false, created: null as Record<string, unknown> | null };
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  const calls: string[] = [];
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  let flowBindings = { whatsappEnabled: true, bindings: [{ channel: "INSTAGRAM", accountId: "instagram-account", enabled: true, priority: 100 }, { channel: "FACEBOOK", accountId: "page-account", enabled: true, priority: 7 }], revision: "a".repeat(64) };
  let aiBindings = [{ channel: "WEBCHAT", accountId: "workspace", enabled: true }];
  await page.addInitScript(({ token, theme }) => { localStorage.setItem("nx_access", token); localStorage.setItem("nx-theme", theme); }, { token: token(), theme: settings.theme ?? "light" });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path + url.search); const captured = actor;
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") return ok({ user: { id: captured, tenantId: `${captured}-workspace`, role: settings.role ?? "BUSINESS_ADMIN", name: captured, email: "owner@example.test" }, features: { channelInstagram: !settings.channelOff, flows: !settings.visualOff, aiAgents: !settings.aiOff }, products: { chatbot_builder: !settings.productsOff, ai_agents: !settings.productsOff }, access: { permissions: settings.denied ? [] : ["flow:publish", "ai_agent:manage", "team:manage"] } });
    if (method !== "GET") writes.push({ path, method, body: request.postDataJSON() });
    if (path === "/api/v1/flows" && method === "POST") {
      if (state.failCreate) return route.fulfill({ headers, status: 400, json: { success: false, error: { message: "Draft could not save. Retry explicitly." } } });
      state.created = { ...draftFlow, ...request.postDataJSON(), id: "flow-created", nativeBindings: [] }; return ok(state.created);
    }
    if (path === "/api/v1/flows") {
      if (settings.holdFlows && captured === "first-owner") { state.arrived = true; await held; }
      if (state.unavailable) return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Flow list unavailable." } } });
      await ok(captured === "first-owner" ? state.onlyWhatsApp ? [draftFlow, whatsappOnlyFlow] : [{ ...activeFlow, ...(settings.longNames ? { name: "VeryLongInstagramChatbotName".repeat(4) } : {}) }, draftFlow, whatsappOnlyFlow, nativeDraft, instagramDraft, ...(state.created ? [state.created] : [])] : [{ ...activeFlow, id: "current-flow", name: "Current workspace chatbot" }]);
      if (captured === "first-owner") state.oldCompleted = true; return;
    }
    if (path.endsWith("/channel-options")) return ok({ options: options.map(option => ({ ...option, ...(captured !== "first-owner" && option.channel === "INSTAGRAM" ? { label: "@current" } : {}), accessToken: "secret-fixture-must-not-display" })) });
    if (path === "/api/v1/flows/channel-capabilities") return ok({ channels: [{ channel: "INSTAGRAM", textLimit: 1000, replyButtonLimit: 3, media: ["image"], sessionHours: 24, nodeTypes: ["START", "MESSAGE", "END"], triggers: ["message_received", "keyword"] }] });
    if (path.startsWith("/api/v1/flows/") && path.endsWith("/channel-bindings")) {
      if (method === "PUT") { flowBindings = { ...request.postDataJSON(), revision: "b".repeat(64) }; return ok(flowBindings); }
      return ok(flowBindings);
    }
    if (path === "/api/v1/ai-agents") return ok({ agents: [activeAgent, draftAgent], pagination: { page: Number(url.searchParams.get("page")), limit: 25, total: 2 } });
    if (path.startsWith("/api/v1/ai-agents/") && path.endsWith("/channel-bindings")) {
      if (method === "PUT") { aiBindings = request.postDataJSON().bindings; return ok({ bindings: aiBindings }); }
      return ok({ bindings: path.includes(draftAgent.id) ? [] : aiBindings });
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Not part of this fixture." } } });
  });
  return { state, calls, writes, release, switchActor: async () => { actor = "next-owner"; version++; await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token()); } };
}

test("Instagram DMs have a discoverable workspace distinct from Comment to DM with no automatic writes", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/instagram/chatbots");
  await expect(page.getByRole("heading", { name: "Instagram chatbots", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Chatbot workspaces", exact: true }).getByRole("link", { name: "Comment to DM", exact: true })).toHaveAttribute("href", "/instagram");
  const list = page.getByRole("list", { name: "Visual chatbot list", exact: true }); await expect(list).toContainText(activeFlow.name); await expect(list).toContainText(nativeDraft.name); await expect(list).toContainText(instagramDraft.name); await expect(list).not.toContainText(draftFlow.name);
  await expect(list).not.toContainText(whatsappOnlyFlow.name);
  await expect(list.getByRole("link", { name: `Open visual builder for ${activeFlow.name}`, exact: true })).toHaveAttribute("href", `/flows/${activeFlow.id}/edit`);
  await expect(list.getByRole("link", { name: `Open visual builder for ${nativeDraft.name}`, exact: true })).toHaveAttribute("href", `/flows/${nativeDraft.id}/edit`);
  await expect(page.getByText(/Use the same drag-and-drop visual builder as WhatsApp/)).toBeVisible();
  const scope = page.getByRole("combobox", { name: "Visual chatbot scope", exact: true }); await expect(scope).toHaveValue("INSTAGRAM"); await expect(scope.getByRole("option", { name: "Instagram chatbots & new drafts", exact: true })).toBeAttached(); await scope.selectOption("ALL"); await expect(list).toContainText(draftFlow.name); await expect(list).toContainText(whatsappOnlyFlow.name); await scope.selectOption("INSTAGRAM"); await expect(list).not.toContainText(draftFlow.name); await expect(list).not.toContainText(whatsappOnlyFlow.name);
  await expect(page.getByRole("region", { name: "Instagram account availability", exact: true })).toContainText("Settings available");
  await expect(page.getByText("secret-fixture-must-not-display", { exact: true })).toHaveCount(0);
  f.state.onlyWhatsApp = true; await page.getByRole("button", { name: "Refresh visual chatbots", exact: true }).click();
  await expect(page.getByText(/^No Instagram chatbot or new draft in this view yet\./)).toBeVisible(); await expect(list.getByRole("listitem")).toHaveCount(0);
  await scope.selectOption("ALL"); await expect(list).toContainText(draftFlow.name); await expect(list).toContainText(whatsappOnlyFlow.name);
  expect(f.writes).toEqual([]); expect(f.calls.some(path => /publish|test-run|subscribe|oauth|send/.test(path))).toBe(false);
});

test("explicit Instagram draft creation preserves failed inputs and starts inactive, unpublished and without WhatsApp", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/instagram/chatbots"); await page.getByRole("combobox", { name: "Visual chatbot scope", exact: true }).selectOption("ALL"); await page.getByRole("button", { name: "New Instagram chatbot", exact: true }).click();
  const form = page.getByRole("form", { name: "New Instagram DM chatbot", exact: true }); await form.getByRole("textbox", { name: "Chatbot name", exact: true }).fill("Instagram enquiries"); await form.getByRole("textbox", { name: /^First reply/ }).fill("How can our team help?");
  await form.getByRole("combobox", { name: "DM trigger", exact: true }).selectOption("keyword"); await form.getByRole("textbox", { name: "Keyword", exact: true }).fill("HELP");
  await page.getByRole("button", { name: "AI replies", exact: true }).click(); await expect(page.getByRole("heading", { name: "AI DM replies", exact: true })).toBeVisible(); await page.getByRole("button", { name: "Visual chatbots", exact: true }).click();
  await expect(form.getByRole("textbox", { name: "Chatbot name", exact: true })).toHaveValue("Instagram enquiries"); expect(f.writes).toEqual([]);
  f.state.failCreate = true; await form.getByRole("button", { name: "Create draft", exact: true }).click(); await expect(form.getByRole("alert")).toContainText("Draft could not save."); await expect(form.getByRole("textbox", { name: /^First reply/ })).toHaveValue("How can our team help?");
  f.state.failCreate = false; await form.getByRole("button", { name: "Create draft", exact: true }).click(); await expect(page.getByRole("link", { name: "Open new draft in editor", exact: true })).toHaveAttribute("href", "/flows/flow-created/edit");
  await expect(page.getByRole("combobox", { name: "Visual chatbot scope", exact: true })).toHaveValue("INSTAGRAM");
  await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true }).getByRole("listitem").filter({ hasText: "Instagram enquiries" })).toContainText("No channels assigned");
  expect(f.writes).toHaveLength(2); expect(f.writes[1]).toMatchObject({ path: "/api/v1/flows", method: "POST", body: { name: "Instagram enquiries", trigger: "keyword", triggerKeywords: ["HELP"], isActive: false, isPublished: false, whatsappEnabled: false, definition: { nodes: [{ id: "start", type: "START", isEntry: true, config: {}, next: "reply" }, { id: "reply", type: "MESSAGE", config: { text: "How can our team help?" }, next: "done" }, { id: "done", type: "END", config: {} }] } } });
  expect(f.writes.some(write => /publish|bindings|send/.test(write.path))).toBe(false);
});

test("Instagram flow assignment changes retain WhatsApp and the unrelated Messenger priority", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/instagram/chatbots"); await page.getByRole("button", { name: `Reply channels for ${activeFlow.name}`, exact: true }).click();
  const panel = page.getByRole("region", { name: `Selected visual chatbot ${activeFlow.name}`, exact: true }); const instagram = panel.getByRole("checkbox", { name: "Instagram — @studio", exact: true });
  await expect(instagram).toBeChecked(); await instagram.uncheck(); await page.getByRole("button", { name: "Refresh visual chatbots", exact: true }).click(); await expect(page.getByRole("button", { name: "New Instagram chatbot", exact: true })).toBeEnabled(); await expect(instagram).not.toBeChecked();
  await panel.getByRole("button", { name: "Save reply channels", exact: true }).click(); await expect(panel.getByRole("status").filter({ hasText: "Reply channels saved." })).toBeVisible();
  expect(f.writes).toEqual([{ path: `/api/v1/flows/${activeFlow.id}/channel-bindings`, method: "PUT", body: { whatsappEnabled: true, bindings: [{ channel: "FACEBOOK", accountId: "page-account", enabled: true, priority: 7 }], expectedRevision: "a".repeat(64) } }]);
});

test("AI Instagram assignments preserve the existing Website binding and never publish the agent", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/instagram/chatbots"); await page.getByRole("button", { name: "AI replies", exact: true }).click(); await page.getByRole("button", { name: `Reply channels for ${activeAgent.name}`, exact: true }).click();
  const panel = page.getByRole("region", { name: `Reply channels for ${activeAgent.name}`, exact: true }); await panel.getByRole("checkbox", { name: "Instagram — @studio", exact: true }).check(); await panel.getByRole("button", { name: "Save reply channels", exact: true }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Reply channels saved." })).toBeVisible(); expect(f.writes).toEqual([{ path: `/api/v1/ai-agents/${activeAgent.id}/channel-bindings`, method: "PUT", body: { bindings: [{ channel: "INSTAGRAM", accountId: "instagram-account", enabled: true }, { channel: "WEBCHAT", accountId: "workspace", enabled: true }] } }]);
});

test("a draft AI agent cannot acquire an enabled Instagram reply assignment", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/instagram/chatbots"); await page.getByRole("button", { name: "AI replies", exact: true }).click(); await page.getByRole("button", { name: `Reply channels for ${draftAgent.name}`, exact: true }).click();
  const panel = page.getByRole("region", { name: `Reply channels for ${draftAgent.name}`, exact: true }); await expect(panel.getByRole("checkbox", { name: "Instagram — @studio", exact: true })).toBeDisabled(); await expect(panel.getByText(/Publish it before enabling reply channels/)).toBeVisible(); expect(f.writes).toEqual([]);
});

test("Team Leads reach permitted AI bindings without visual-flow reads or editor/create links", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { role: "TEAM_LEAD" }); await page.goto("/instagram/chatbots"); await expect(page.getByRole("list", { name: "AI agent list", exact: true })).toContainText(activeAgent.name);
  await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).toHaveCount(0); await expect(page.getByRole("button", { name: "Visual chatbots", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New Instagram chatbot", exact: true })).toHaveCount(0); await expect(page.getByRole("link", { name: `Open visual builder for ${activeFlow.name}`, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: `Reply channels for ${activeAgent.name}`, exact: true }).click(); await expect(page.getByRole("region", { name: `Reply channels for ${activeAgent.name}`, exact: true }).getByRole("checkbox", { name: "Instagram — @studio", exact: true })).toBeEnabled();
  expect(f.calls.filter(path => path.startsWith("/api/v1/flows"))).toEqual([]); expect(f.writes).toEqual([]);
});

for (const gate of ["denied", "channelOff", "productsOff"] as const) test(`${gate} prevents protected Instagram chatbot reads and create controls`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { [gate]: true }); await page.goto("/instagram/chatbots"); await expect(page.getByRole("heading", { name: "Instagram chatbots unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New Instagram chatbot", exact: true })).toHaveCount(0); expect(f.calls.filter(path => path.startsWith("/api/v1/flows") || path.startsWith("/api/v1/ai-agents"))).toEqual([]); expect(f.writes).toEqual([]);
});

for (const disabled of ["visualOff", "aiOff"] as const) test(`${disabled} hides that tool and reads only the permitted Instagram chatbot path`, async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { [disabled]: true }); await page.goto("/instagram/chatbots");
  if (disabled === "visualOff") {
    await expect(page.getByRole("list", { name: "AI agent list", exact: true })).toContainText(activeAgent.name); await expect(page.getByRole("button", { name: "Visual chatbots", exact: true })).toHaveCount(0); expect(f.calls.filter(path => path.startsWith("/api/v1/flows"))).toEqual([]);
  } else {
    await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).toContainText(activeFlow.name); await expect(page.getByRole("button", { name: "AI replies", exact: true })).toHaveCount(0); expect(f.calls.filter(path => path.startsWith("/api/v1/ai-agents"))).toEqual([]);
  }
  expect(f.writes).toEqual([]);
});

test("failed visual reads do not become a false empty list and recover with an explicit retry", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { unavailable: true }); await page.goto("/instagram/chatbots"); await expect(page.getByRole("alert").filter({ hasText: "Flow list unavailable." })).toBeVisible(); await expect(page.getByText(/No visual chatbots saved yet/)).toHaveCount(0); await expect(page.getByRole("button", { name: "New Instagram chatbot", exact: true })).toBeDisabled();
  f.state.unavailable = false; await page.getByRole("button", { name: "Retry visual chatbots", exact: true }).click(); await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).toContainText(activeFlow.name); expect(f.writes).toEqual([]);
});

test("a late former workspace list cannot restore its chatbots after verified account replacement", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { holdFlows: true }); await page.goto("/instagram/chatbots"); await expect.poll(() => f.state.arrived).toBe(true); await f.switchActor(); await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).toContainText("Current workspace chatbot"); f.release();
  await expect.poll(() => f.state.oldCompleted).toBe(true); await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).not.toContainText(activeFlow.name); await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).toContainText("Current workspace chatbot"); expect(f.writes).toEqual([]);
});

for (const theme of ["light", "dark"]) test(`Instagram DM workspace and draft fit mobile/desktop in ${theme}`, async ({ page, baseURL }, testInfo) => {
  const f = await fixture(page, baseURL!, { theme, longNames: true }); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/instagram/chatbots"); await expect(page.getByRole("list", { name: "Visual chatbot list", exact: true })).toContainText("VeryLongInstagramChatbotName");
  for (const width of [390, 820, 1440]) { await page.setViewportSize({ width, height: 900 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole("button", { name: "New Instagram chatbot", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Chatbot name", exact: true })).toBeFocused(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`instagram-chatbots-${theme}-390.png`), fullPage: true, animations: "disabled" }); expect(f.writes).toEqual([]);
});
