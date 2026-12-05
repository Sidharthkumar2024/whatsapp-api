import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
async function fixture(page: Page, baseURL: string, theme = "light") {
  const origin = new URL(baseURL).origin, state = { failSave: false, writes: [] as Array<{ path: string; body: Record<string, unknown> }> };
  const agents: Record<string, unknown>[] = [];
  await page.addInitScript(value => { localStorage.setItem("nx_access", "ai-layout-fixture"); localStorage.setItem("nx-theme", value); }, theme);
  await page.route("**/*", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/v1/")) return new URL(request.url()).origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, features: { aiAgents: true, knowledgeBase: true } });
    if (path === "/api/v1/knowledge-base/collections") return ok([{ id: "business-base", name: "Business facts", _count: { entries: 6 } }]);
    if (path === "/api/v1/ai-agents/settings") return ok({ aiAgentAutoReply: false });
    if (path === "/api/v1/ai-agents/channel-options") return ok({ options: [] });
    if (path.endsWith("/channel-bindings")) return ok({ bindings: [] });
    if (path === "/api/v1/ai-agents" && request.method() === "GET") return ok({ agents, pagination: { page: 1, limit: 100, total: agents.length } });
    if (path === "/api/v1/ai-agents" && request.method() === "POST") {
      const body = request.postDataJSON(); state.writes.push({ path, body });
      if (state.failSave) return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Bot save temporarily unavailable." } } });
      const saved = { ...body, id: "saved-bot", tenantId: "workspace", status: "DRAFT", isDefault: false, publishedAt: null, disabledAt: null, archivedAt: null, createdAt: "2026-12-04T10:00:00Z", updatedAt: "2026-12-04T10:00:00Z" }; agents.push(saved); return ok(saved);
    }
    if (request.method() !== "GET") state.writes.push({ path, body: request.postDataJSON() });
    return ok(null);
  });
  return state;
}
const setup = (page: Page) => page.getByRole("dialog", { name: "New AI bot", exact: true });
async function openEditor(page: Page) { await page.goto("/ai-agents"); await page.getByRole("button", { name: "New bot", exact: true }).click(); await expect(setup(page)).toBeVisible(); }

test("grouped bot setup confirms prompt replacement without changing the other draft fields", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await openEditor(page); const dialog = setup(page);
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Basic settings", "Persona & instructions", "Model & response settings", "Knowledge base (RAG)", "Allowed actions", "Reply channel setup", "Fallback & safeguards"]);
  await dialog.getByLabel("Name", { exact: true }).fill("Support draft"); await dialog.getByLabel("Description (operator note)", { exact: true }).fill("Keep this note");
  const persona = dialog.getByLabel("Persona (system prompt)", { exact: false }); await persona.fill("Keep my existing instructions.");
  await dialog.getByLabel("Knowledge base", { exact: true }).selectOption("business-base"); await expect(dialog.getByText("6 saved entries in this knowledge base.", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Lookup order", exact: true }).click();
  page.once("dialog", dialog => dialog.dismiss()); await dialog.getByRole("button", { name: "Use Customer support prompt", exact: true }).click(); await expect(persona).toHaveValue("Keep my existing instructions.");
  page.once("dialog", dialog => dialog.accept()); await dialog.getByRole("button", { name: "Use Customer support prompt", exact: true }).click(); await expect(persona).toHaveValue(/helpful customer support assistant/);
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Support draft"); await expect(dialog.getByLabel("Description (operator note)", { exact: true })).toHaveValue("Keep this note"); await expect(dialog.getByLabel("Knowledge base", { exact: true })).toHaveValue("business-base"); await expect(dialog.getByRole("button", { name: "Lookup order", exact: true })).toHaveAttribute("aria-pressed", "true"); expect(state.writes).toEqual([]);
});

test("a failed draft save preserves configuration and an explicit retry saves only the existing bot contract", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.failSave = true; await openEditor(page); const dialog = setup(page);
  await dialog.getByLabel("Name", { exact: true }).fill("Preserved draft"); await dialog.getByLabel("Persona (system prompt)", { exact: false }).fill("Use the saved business knowledge."); await dialog.getByLabel("Knowledge base", { exact: true }).selectOption("business-base");
  await dialog.getByText("Advanced model settings", { exact: true }).click(); await dialog.getByRole("combobox", { name: /^Model/ }).fill("custom-existing-model"); await dialog.getByLabel("Temperature", { exact: true }).fill("0.4"); await dialog.getByRole("button", { name: "Lookup order", exact: true }).click();
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click(); await expect(dialog.getByRole("alert")).toContainText("Bot save temporarily unavailable."); await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Preserved draft"); await expect(dialog.getByRole("combobox", { name: /^Model/ })).toHaveValue("custom-existing-model");
  state.failSave = false; await dialog.getByRole("button", { name: "Create draft", exact: true }).click(); await expect(dialog).toBeHidden();
  expect(state.writes).toHaveLength(2); expect(state.writes[1].body).toMatchObject({ name: "Preserved draft", persona: "Use the saved business knowledge.", model: "custom-existing-model", temperature: .4, knowledgeScope: { knowledgeBaseId: "business-base" }, tools: ["LOOKUP_ORDER"] });
  expect(state.writes.map(row => row.path)).toEqual(["/api/v1/ai-agents", "/api/v1/ai-agents"]); expect(state.writes[1].body).not.toHaveProperty("status"); expect(state.writes[1].body).not.toHaveProperty("channelBindings");
  await page.reload(); await page.getByRole("button", { name: "Edit bot", exact: true }).click(); const edit = page.getByRole("dialog", { name: "Edit AI bot", exact: true }); await expect(edit.getByLabel("Name", { exact: true })).toHaveValue("Preserved draft"); await expect(edit.getByLabel("Knowledge base", { exact: true })).toHaveValue("business-base"); await expect(edit.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
});

for (const theme of ["light", "dark"] as const) test(`AI setup remains locally scrollable and preserves draft fields across advanced sections in ${theme} mobile`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: theme }); const state = await fixture(page, baseURL!, theme); await openEditor(page); const dialog = setup(page);
  await dialog.getByLabel("Name", { exact: true }).fill("Mobile draft"); await dialog.getByText("Advanced model settings", { exact: true }).click(); await dialog.getByLabel("Max tokens", { exact: true }).fill("512"); await dialog.getByText("Advanced model settings", { exact: true }).click(); await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Mobile draft"); await expect(dialog.getByLabel("Max tokens", { exact: true })).toHaveValue("512");
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await expect(dialog).toBeHidden(); expect(state.writes).toEqual([]);
  if (process.env.NEXAFLOW_AI_EDITOR_SCREENSHOTS) { await page.getByRole("button", { name: "New bot", exact: true }).click(); const directory = process.env.NEXAFLOW_AI_EDITOR_SCREENSHOTS; await mkdir(directory, { recursive: true }); await page.screenshot({ path: `${directory}/ai-editor-${theme}-390.png`, animations: "disabled" }); }
});
