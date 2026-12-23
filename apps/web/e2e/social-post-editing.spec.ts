import { expect, test, type Page } from "@playwright/test";

type StoredPost = { id: string; title: string; caption: string; captionPreview: string; format: "FEED"; mediaUrls: string[]; mediaCount: number; targetAccountIds: string[]; targetCount: number; targets: Array<{ id: string; platform: string; handle: string }>; scheduledAt: string | null; status: string; editable: boolean; updatedAt: string; publishingUncertain?: boolean };
const accounts = [{ id: "fb", platform: "FACEBOOK", handle: "@studio", externalId: "100", status: "CONNECTED", hasToken: true }, { id: "ig", platform: "INSTAGRAM", handle: "@photos", externalId: "101", status: "CONNECTED", hasToken: true }];
async function fixture(page: Page, baseURL: string, theme = "light", forbidden = false) {
  const origin = new URL(baseURL).origin;
  const initial: StoredPost = { id: "draft", title: "Winter launch", caption: "Complete saved launch caption", captionPreview: "Complete saved launch caption", format: "FEED", mediaUrls: ["https://example.test/photo.jpg"], mediaCount: 1, targetAccountIds: ["fb", "ig"], targetCount: 2, targets: accounts.map(({ id, platform, handle }) => ({ id, platform, handle })), scheduledAt: null, status: "DRAFT", editable: true, updatedAt: "2026-12-03T00:00:00.000Z" };
  const rows = [initial, { ...initial, id: "scheduled", title: "Scheduled story", status: "SCHEDULED", scheduledAt: "2099-12-25T10:30:00.000Z" }, { ...initial, id: "published", title: "Published story", status: "PUBLISHED", editable: false }];
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  const reads: string[] = [];
  let rejectSave = false;
  let uncertain = false;
  let failClone = false;
  let failRead = false;
  await page.addInitScript(({ theme }) => { localStorage.setItem("nx_access", "social-edit-fixture"); localStorage.setItem("nx_portal_theme", theme); document.documentElement.classList.toggle("dark", theme === "dark"); }, { theme });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    const respond = (data: unknown, status = 200) => route.fulfill({ status, headers, json: status < 400 ? { success: true, data } : { success: false, error: { code: "CONFLICT", message: "Save failed. Retry without losing your changes." } } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/api/v1/auth/me") return respond({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, ...(forbidden && { access: { permissions: [] } }) });
    if (path === "/api/v1/social/accounts") return respond(accounts);
    if (path === "/api/v1/channel-availability") return respond({ channels: { FACEBOOK: true, INSTAGRAM: true, WHATSAPP: true, WEBCHAT: true } });
    if (path === "/api/v1/social/posts" && request.method() === "GET") return respond(rows);
    const parts = /^\/api\/v1\/social\/posts\/([^/]+)(?:\/(clone|publish))?$/.exec(path);
    if (parts && request.method() === "GET") { reads.push(path); if (failRead) { failRead = false; return respond(null, 503); } return respond(rows.find(row => row.id === parts[1])); }
    if (request.method() !== "GET" && path.startsWith("/api/v1/social/posts")) {
      const body = request.postData() ? request.postDataJSON() : {};
      writes.push({ path, body });
      const source = rows.find(row => row.id === parts?.[1]);
      if (parts?.[2] === "clone" && source) { if (failClone) { failClone = false; return respond(null, 503); } const copy = { ...source, id: "cloned", status: "DRAFT", scheduledAt: null, editable: true }; rows.push(copy); return respond(copy, 201); }
      if (request.method() === "DELETE" && source) { rows.splice(rows.indexOf(source), 1); return respond(null); }
      if (request.method() === "PATCH" && source) {
        if (rejectSave) { rejectSave = false; return respond(null, 409); }
        Object.assign(source, body, { captionPreview: body.caption, status: body.scheduledAt ? "SCHEDULED" : "DRAFT", updatedAt: "2026-12-03T00:01:00.000Z" }); return respond(source);
      }
      if (parts?.[2] === "publish" && source) { source.status = uncertain ? "FAILED" : "PUBLISHED"; source.editable = false; source.publishingUncertain = uncertain; return respond({ status: source.status, results: [{ ok: !uncertain, outcomeUncertain: uncertain }] }); }
      if (path === "/api/v1/social/posts" && request.method() === "POST") { const saved = { ...initial, ...body, id: "created", captionPreview: String(body.caption), status: "DRAFT" } as StoredPost; rows.push(saved); return respond(saved, 201); }
    }
    return respond(null, 404);
  });
  return { rows, writes, reads, rejectNextSave: () => { rejectSave = true; }, unconfirmedPublish: () => { uncertain = true; }, failNextClone: () => { failClone = true; }, failNextRead: () => { failRead = true; } };
}

for (const theme of ["light", "dark"]) test(`Grid/Table, channel/status filters and platform preview in ${theme}`, async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, theme);
  await page.setViewportSize({ width: theme === "dark" ? 390 : 1280, height: 900 });
  await page.goto("/social");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Grid", exact: true }).click();
  await expect(posts.getByRole("list", { name: "Post grid" }).getByRole("listitem")).toHaveCount(3);
  await posts.getByLabel("Search title or caption").fill("Winter");
  await posts.getByRole("combobox", { name: "Channel", exact: true }).selectOption("INSTAGRAM");
  await posts.getByRole("button", { name: "Table", exact: true }).click();
  await expect(posts.getByRole("table", { name: "Social posts" })).toContainText("Timing & Delivery");
  await expect(posts.getByRole("row")).toHaveCount(2);
  await posts.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Post preview" });
  await expect(preview).toContainText("Complete saved launch caption");
  await preview.getByRole("button", { name: "Instagram", exact: true }).click();
  await expect(preview).toContainText("@photos");
  await preview.press("Escape");
  await expect(preview).toHaveCount(0);
  expect(state.writes).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("edit/reschedule keeps failed-save content and uses the loaded revision", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.rejectNextSave();
  await page.goto("/social");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Grid", exact: true }).click();
  await posts.getByRole("listitem").filter({ hasText: "Winter launch" }).getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("region", { name: "Compose a post" });
  await expect(form.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Complete saved launch caption");
  await form.getByRole("textbox", { name: "Caption", exact: true }).fill("Revised caption");
  await form.getByLabel("Schedule for", { exact: true }).fill("2099-12-26T11:30");
  await form.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Save failed" })).toContainText("Save failed");
  await expect(form.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Revised caption");
  await form.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(page.getByText("Schedule updated.", { exact: true })).toBeVisible();
  expect(state.writes).toHaveLength(2);
  expect(state.writes[1].body).toMatchObject({ expectedUpdatedAt: "2026-12-03T00:00:00.000Z", caption: "Revised caption", mediaUrls: ["https://example.test/photo.jpg"] });
  await page.reload();
  await posts.getByRole("button", { name: "Table", exact: true }).click();
  await expect(posts).toContainText("Revised caption");
});

test("clone published post opens a persisted unscheduled draft without publishing", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/social");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Grid", exact: true }).click();
  const published = posts.getByRole("listitem").filter({ hasText: "Published story" });
  await expect(published.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await published.getByRole("button", { name: "Clone post", exact: true }).click();
  const form = page.getByRole("region", { name: "Compose a post" });
  await expect(form.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Complete saved launch caption");
  await expect(form.getByLabel("Schedule for", { exact: true })).toHaveValue("");
  await expect(form.getByRole("button", { name: "Save changes", exact: true })).toBeVisible();
  expect(state.writes.map(write => write.path)).toEqual(["/api/v1/social/posts/published/clone"]);
});

test("unsaved new draft survives cancelling an editor switch", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/social");
  const form = page.getByRole("region", { name: "Compose a post" });
  await form.getByRole("textbox", { name: "Caption", exact: true }).fill("Keep my new draft");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Grid", exact: true }).click();
  page.once("dialog", dialog => dialog.dismiss());
  await posts.getByRole("listitem").filter({ hasText: "Winter launch" }).getByRole("button", { name: "Edit", exact: true }).click();
  await expect(form.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Keep my new draft");
  expect(state.reads).toEqual([]); expect(state.writes).toEqual([]);
});

test("explicit immediate publish retains its uncertain saved post and offers no automatic resend", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.unconfirmedPublish();
  await page.goto("/social");
  const form = page.getByRole("region", { name: "Compose a post" });
  await form.getByRole("textbox", { name: "Caption", exact: true }).fill("Immediate fixture post");
  await form.getByRole("button", { name: "Facebook · @studio", exact: true }).click();
  await form.getByLabel("Post immediately", { exact: true }).check();
  await form.getByRole("button", { name: "Publish post", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Publishing could not be confirmed" })).toContainText("Publishing could not be confirmed");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Grid", exact: true }).click();
  const saved = posts.getByRole("listitem").filter({ hasText: "Immediate fixture post" });
  await expect(saved).toContainText("Delivery unconfirmed");
  await expect(saved.getByRole("button", { name: "Publish now", exact: true })).toHaveCount(0);
  expect(state.writes.map(write => write.path)).toEqual(["/api/v1/social/posts", "/api/v1/social/posts/created/publish"]);
});

test("custom permission denial exposes no Social mutation controls", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "light", true);
  await page.goto("/social");
  await expect(page.getByRole("status")).toContainText("does not have permission");
  await expect(page.getByRole("region", { name: "Compose a post" })).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("failed clone preserves unsaved composer and failed preview can be retried", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.failNextClone();
  await page.goto("/social");
  const form = page.getByRole("region", { name: "Compose a post" });
  await form.getByRole("textbox", { name: "Caption", exact: true }).fill("Keep this unsaved text");
  const row = page.getByRole("region", { name: "Posts", exact: true }).getByRole("listitem").filter({ hasText: "Winter launch" });
  page.once("dialog", dialog => dialog.accept());
  await row.getByRole("button", { name: "Clone post", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Save failed" })).toBeVisible();
  await expect(form.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Keep this unsaved text");
  state.failNextRead();
  await row.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Save failed" })).toBeVisible();
  await row.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Post preview" })).toContainText("Complete saved launch caption");
  expect(state.writes).toHaveLength(1);
});

test("unavailable saved targets require an explicit removal and clearing a schedule saves a draft", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  state.rows[1].targetAccountIds.push("gone"); state.rows[1].targetCount = 3;
  await page.goto("/social");
  const row = page.getByRole("region", { name: "Posts", exact: true }).getByRole("listitem").filter({ hasText: "Scheduled story" });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("region", { name: "Compose a post" });
  await expect(form.getByRole("button", { name: "Remove unavailable account", exact: true })).toBeVisible();
  await form.getByRole("button", { name: "Remove unavailable account", exact: true }).click();
  await form.getByRole("button", { name: "Clear schedule", exact: true }).click();
  await form.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Draft updated.", { exact: true })).toBeVisible();
  expect(state.writes[0].body).toMatchObject({ targetAccountIds: ["fb", "ig"], scheduledAt: null });
});

test("delete requires confirmation and pending confirmation posts cannot be deleted", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); state.rows[1].status = "PROCESSING"; state.rows[1].editable = false;
  await page.goto("/social");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await expect(posts.getByRole("listitem").filter({ hasText: "Scheduled story" }).getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
  const row = posts.getByRole("listitem").filter({ hasText: "Winter launch" });
  page.once("dialog", dialog => dialog.dismiss()); await row.getByRole("button", { name: "Delete", exact: true }).click();
  expect(state.writes).toHaveLength(0);
  page.once("dialog", dialog => dialog.accept()); await row.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(state.writes.map(write => write.path)).toEqual(["/api/v1/social/posts/draft"]);
});
