import { expect, test, type Page } from "@playwright/test";

test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" });
const base = "/api/v1/agent-tasks";
async function fixture(page: Page, baseURL: string, role = "BUSINESS_ADMIN", theme = "light") {
  const members = [
    { id: "agent-a", name: "Active agent", role: "AGENT", status: "ACTIVE" },
    { id: "lead-a", name: "Team lead", role: "TEAM_LEAD", status: "ACTIVE" },
    { id: "owner", name: "Business owner", role: "BUSINESS_ADMIN", status: "ACTIVE" },
    { id: "inactive", name: "Inactive agent", role: "AGENT", status: "DISABLED" },
    { id: "pending", name: "Pending agent", role: "AGENT", status: "PENDING_EMAIL_VERIFICATION" },
  ];
  const tasks = [
    { id: "callback", title: "Call back", description: "Confirm the appointment", assigneeId: "agent-a", assigneeName: "Active agent", status: "TODO", priority: "HIGH", dueAt: "2026-12-01T00:00:00.000Z" },
    { id: "review", title: "Review booking", description: null, assigneeId: "lead-a", assigneeName: "Team lead", status: "DONE", priority: "LOW", dueAt: null as string | null },
  ];
  const state = { tasks, writes: [] as Array<{ path: string; method: string; body: Record<string, unknown> | null }>, reads: [] as string[], failList: false, failMembers: false, failStatus: false, failCreate: false, createGate: null as Promise<void> | null, statusGate: null as Promise<void> | null, listGates: new Map<string, Promise<void>>() };
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "team-tasks-fixture"); localStorage.setItem("nx-theme", theme); }, theme);
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    const fail = (message: string) => route.fulfill({ headers, status: 503, json: { success: false, error: { message } } });
    if (request.method() === "GET") state.reads.push(`${url.pathname}${url.search}`);
    else state.writes.push({ path: url.pathname, method: request.method(), body: request.postData() ? request.postDataJSON() : null });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: role === "AGENT" ? "agent-a" : "manager", tenantId: "workspace", role, name: "Task reviewer", email: "reviewer@example.test" } });
    if (url.pathname === "/api/v1/teams/members") return state.failMembers ? fail("Team unavailable") : ok({ members });
    if (url.pathname === base && request.method() === "GET") {
      const status = url.searchParams.get("status") ?? "ALL";
      const rows = tasks.filter(task => (role !== "AGENT" || task.assigneeId === "agent-a") && (status === "ALL" || task.status === status)).map(task => ({ ...task }));
      if (state.listGates.has(status)) await state.listGates.get(status);
      return state.failList ? fail("Tasks unavailable") : ok(rows);
    }
    if (url.pathname === base && request.method() === "POST") {
      if (state.createGate) await state.createGate;
      if (state.failCreate) return fail("Create unavailable");
      const body = request.postDataJSON();
      const saved = { ...tasks[0], id: "new-task", title: body.title, description: body.description ?? null, assigneeId: body.assigneeId ?? null, assigneeName: members.find(member => member.id === body.assigneeId)?.name ?? null, status: "TODO", priority: body.priority, dueAt: body.dueAt ?? null };
      tasks.push(saved); return ok(saved);
    }
    const task = tasks.find(item => url.pathname === `${base}/${item.id}` || url.pathname === `${base}/${item.id}/status`);
    if (task && request.method() === "PATCH") {
      if (state.statusGate) await state.statusGate;
      if (state.failStatus) return fail("Status update failed");
      task.status = request.postDataJSON().status; return ok(task);
    }
    if (task && request.method() === "DELETE") { tasks.splice(tasks.indexOf(task), 1); return ok({ id: task.id }); }
    if (url.pathname.endsWith("unread-count")) return ok({ count: 0 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside Team Tasks fixture." } } });
  });
  return state;
}

for (const theme of ["light", "dark"]) {
  test(`Team task dropdowns use one readable arrow and create only after confirmation in ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: theme === "dark" ? 390 : 1440, height: 1000 });
    const state = await fixture(page, baseURL!, "BUSINESS_ADMIN", theme);
    await page.goto("/agent-tasks", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Team tasks", exact: true })).toBeVisible();
    const assignee = page.getByRole("combobox", { name: "Assignee", exact: true });
    await expect(assignee.getByRole("option")).toHaveText(["Unassigned", "Active agent", "Team lead"]);
    for (const select of await page.getByRole("main").getByRole("combobox").all()) {
      const style = await select.evaluate(element => { const css = getComputedStyle(element); return { appearance: css.appearance, arrowCount: (css.backgroundImage.match(/url\(/g) ?? []).length, rightPadding: parseFloat(css.paddingRight), background: css.backgroundColor, scheme: css.colorScheme }; });
      expect(style).toMatchObject({ appearance: "none", arrowCount: 1, background: theme === "dark" ? "rgb(20, 20, 22)" : "rgb(255, 255, 255)", scheme: theme });
      expect(style.rightPadding).toBeGreaterThanOrEqual(28);
      await select.focus(); await expect(select).toBeFocused();
    }
    await expect(page.locator('time[datetime="2026-12-01T00:00:00.000Z"]')).toHaveText("12/1/2026");
    await page.getByRole("button", { name: "Create task", exact: true }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("Task title is required.");
    await page.getByRole("textbox", { name: "Task title", exact: true }).fill("Follow up tomorrow");
    await page.getByRole("textbox", { name: "Description (optional)", exact: true }).fill("Review appointment details");
    await assignee.selectOption("agent-a");
    await page.getByRole("combobox", { name: "Priority", exact: true }).selectOption("HIGH");
    await page.getByLabel("Due date (optional)", { exact: true }).fill("2026-12-02");
    let release = () => {};
    state.createGate = new Promise<void>(resolve => { release = resolve; });
    await page.getByRole("button", { name: "Create task", exact: true }).click();
    await expect(page.getByRole("button", { name: "Creating…", exact: true })).toBeDisabled();
    await expect(assignee).toBeDisabled();
    await expect(page.getByRole("textbox", { name: "Task title", exact: true })).toBeDisabled();
    release(); state.createGate = null;
    await expect(page.getByText("Task created.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Follow up tomorrow", exact: true })).toBeVisible();
    expect(state.writes).toEqual([{ path: base, method: "POST", body: { title: "Follow up tomorrow", description: "Review appointment details", assigneeId: "agent-a", priority: "HIGH", dueAt: "2026-12-02T00:00:00.000Z" } }]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await testInfo.attach(`team-tasks-${theme}`, { body: await page.screenshot({ fullPage: true, path: testInfo.outputPath(`team-tasks-${theme}.png`) }), contentType: "image/png" });
  });
}

test("Task status dropdown waits for the server, keeps failures visible and respects the current filter", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/agent-tasks", { waitUntil: "domcontentloaded" });
  const status = page.getByRole("combobox", { name: "Status for Call back", exact: true });
  let release = () => {};
  state.statusGate = new Promise<void>(resolve => { release = resolve; });
  state.failStatus = true;
  await status.selectOption("IN_PROGRESS");
  await expect(status).toBeDisabled(); await expect(status).toHaveValue("TODO");
  release(); state.statusGate = null;
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Status update failed");
  await expect(status).toBeEnabled(); await expect(status).toHaveValue("TODO");
  await page.getByRole("button", { name: "Refresh tasks", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Status update failed");
  state.failStatus = false;
  await page.getByRole("combobox", { name: "Filter tasks by status", exact: true }).selectOption("TODO");
  await status.selectOption("DONE");
  await expect(page.getByText("Call back: Done.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Call back", exact: true })).toHaveCount(0);
  await expect(page.getByText("No tasks match these filters.", { exact: true })).toBeVisible();
  expect(state.writes.map(write => write.body)).toEqual([{ status: "IN_PROGRESS" }, { status: "DONE" }]);
});

test("A late filter result cannot replace the active status view and search survives refresh", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/agent-tasks", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Call back", exact: true })).toBeVisible();
  let release = () => {};
  state.listGates.set("TODO", new Promise<void>(resolve => { release = resolve; }));
  const filter = page.getByRole("combobox", { name: "Filter tasks by status", exact: true });
  await filter.selectOption("TODO");
  await expect.poll(() => state.reads.some(path => path.endsWith("?status=TODO"))).toBe(true);
  await filter.selectOption("DONE");
  await expect(page.getByRole("heading", { name: "Review booking", exact: true })).toBeVisible();
  release(); state.listGates.delete("TODO");
  await expect(filter).toHaveValue("DONE");
  await expect(page.getByRole("heading", { name: "Call back", exact: true })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search tasks", exact: true }).fill("No matching task");
  await page.getByRole("button", { name: "Refresh tasks", exact: true }).click();
  await expect(page.getByText("No tasks match these filters.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Call back", exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("Task and team failures can retry and deleting requires confirmation", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  state.failList = true; state.failMembers = true;
  await page.goto("/agent-tasks", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Retry tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry team", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Assignee", exact: true }).getByRole("option")).toHaveText(["Unassigned"]);
  state.failList = false; state.failMembers = false;
  await page.getByRole("button", { name: "Retry team", exact: true }).click();
  await page.getByRole("button", { name: "Retry tasks", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Assignee", exact: true }).getByRole("option", { name: "Active agent", exact: true })).toHaveCount(1);
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Delete Call back", exact: true }).click();
  expect(state.writes).toEqual([]);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete Call back", exact: true }).click();
  await expect(page.getByText("Task deleted.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Call back", exact: true })).toHaveCount(0);
  expect(state.writes).toEqual([{ path: `${base}/callback`, method: "DELETE", body: null }]);
});

test("A team lead whose role cannot manage the team sees tasks but no create or delete", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "TEAM_LEAD");
  await page.route("**/api/v1/auth/me", route => route.fulfill({
    headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" },
    json: { success: true, data: { user: { id: "manager", tenantId: "workspace", role: "TEAM_LEAD", name: "Task reviewer", email: "reviewer@example.test" }, access: { permissions: ["conversation:read"] } } },
  }));
  await page.goto("/agent-tasks");
  await expect(page.getByRole("heading", { name: "Call back" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New task" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(0);
});

test("Agents progress their own tasks without create, delete or team-list access", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "AGENT");
  await page.goto("/agent-tasks", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Call back", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Review booking", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create task", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete Call back", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Status for Call back", exact: true }).selectOption("IN_PROGRESS");
  await expect(page.getByText("Call back: In progress.", { exact: true })).toBeVisible();
  expect(state.reads).not.toContain("/api/v1/teams/members");
  expect(state.writes.filter(write => write.path !== "/api/v1/workforce/me/heartbeat")).toEqual([{ path: `${base}/callback/status`, method: "PATCH", body: { status: "IN_PROGRESS" } }]);
});
