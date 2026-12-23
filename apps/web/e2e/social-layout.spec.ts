import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

async function socialLayoutFixture(page: Page, baseURL: string, theme = "light") {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  const accounts = [
    { id: "fb", platform: "FACEBOOK", handle: "@studio", externalId: "100", status: "CONNECTED", hasToken: true },
    { id: "ig", platform: "INSTAGRAM", handle: "@photos", externalId: "101", status: "CONNECTED", hasToken: true },
    { id: "unsupported", platform: "TIKTOK", handle: "@historical", externalId: "102", status: "CONNECTED", hasToken: true },
  ];
  await page.addInitScript(({ theme }) => {
    localStorage.setItem("nx_access", "social-layout-fixture");
    localStorage.setItem("nx_portal_theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, { theme });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const respond = (data: unknown, status = 200) => route.fulfill({ headers, status, json: { success: status < 400, data } });
    if (request.method() !== "GET") { writes.push(url.pathname); return respond(null, 405); }
    if (url.pathname === "/api/v1/auth/me") return respond({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/channel-availability") return respond({ channels: { FACEBOOK: true, INSTAGRAM: true, WHATSAPP: true, WEBCHAT: true } });
    if (url.pathname === "/api/v1/social/accounts") return respond(accounts);
    if (url.pathname === "/api/v1/social/posts") return respond([{ id: "draft", title: "Winter launch", captionPreview: "A saved draft to review", format: "FEED", mediaCount: 0, targetCount: 1, targets: [{ id: "fb", platform: "FACEBOOK", handle: "@studio" }], scheduledAt: null, status: "DRAFT", editable: true }]);
    return respond(null);
  });
  return { writes };
}

for (const theme of ["light", "dark"]) {
  for (const width of [390, 1440]) {
    test(`Social list and composer hierarchy remain readable at ${width}px in ${theme}`, async ({ page, baseURL }, testInfo) => {
      const state = await socialLayoutFixture(page, baseURL!, theme);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/social");
      const posts = page.getByRole("region", { name: "Posts", exact: true });
      const composer = page.getByRole("region", { name: "Compose a post", exact: true });
      await expect(posts.getByRole("button", { name: "Create New Post", exact: true })).toBeVisible();
      await expect(posts.getByLabel("Search title or caption")).toBeVisible();
      await expect(posts.getByRole("button", { name: "Draft 1", exact: true })).toBeVisible();
      expect(await posts.evaluate(element => Boolean(element.compareDocumentPosition(document.getElementById("social-composer-heading")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      await posts.getByRole("button", { name: "Create New Post", exact: true }).click();
      const editor = composer.getByRole("form", { name: "Social post editor" });
      const targets = editor.getByRole("group", { name: "Publish to", exact: true });
      await expect(editor.getByLabel("Caption", { exact: true })).toBeFocused();
      await expect(targets.getByRole("button", { name: /TikTok/ })).toHaveCount(0);
      await targets.getByRole("button", { name: "Facebook · @studio", exact: true }).click();
      await targets.getByRole("button", { name: "Instagram · @photos", exact: true }).click();
      await expect(targets.getByText("Select target accounts · 2 selected", { exact: true })).toBeVisible();
      await editor.getByLabel("Post title (optional)").fill("Prepared post");
      await editor.getByLabel("Caption", { exact: true }).fill("Review each platform before sending.");
      await editor.getByLabel("Schedule for later", { exact: true }).check();
      await editor.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T10:30");
      const preview = composer.getByRole("region", { name: "Platform preview", exact: true });
      await preview.getByRole("button", { name: "Instagram", exact: true }).click();
      await expect(preview).toContainText("@photos");
      await expect(preview).toContainText("Prepared post");
      await expect(preview).toContainText("Review each platform before sending.");
      await expect(editor.getByLabel("Schedule for later", { exact: true })).toBeChecked();
      await expect(editor.getByLabel("Schedule for", { exact: true })).toHaveValue("2099-12-25T10:30");
      const layout = await composer.evaluate(element => {
        const form = element.querySelector("form")!.getBoundingClientRect();
        const appearance = element.querySelector("aside")!.getBoundingClientRect();
        const selection = element.querySelector("fieldset")!.getBoundingClientRect();
        const title = element.querySelector("input")!.getBoundingClientRect();
        return { form: { x: form.x, right: form.right, bottom: form.bottom }, appearance: { x: appearance.x, y: appearance.y }, targetsBeforeContent: selection.top < title.top, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      expect(layout.targetsBeforeContent).toBe(true);
      expect(layout.overflow).toBe(false);
      if (width >= 1280) expect(layout.appearance.x).toBeGreaterThanOrEqual(layout.form.right + 16);
      else expect(layout.appearance.y).toBeGreaterThanOrEqual(layout.form.bottom);
      await composer.screenshot({ path: testInfo.outputPath(`social-composer-${theme}-${width}.png`), animations: "disabled" });
      const screenshotDir = process.env.SOCIAL_LAYOUT_SCREENSHOT_DIR;
      if (screenshotDir) {
        await mkdir(screenshotDir, { recursive: true });
        await composer.screenshot({ path: join(screenshotDir, `social-composer-${theme}-${width}.png`), animations: "disabled" });
        await posts.screenshot({ path: join(screenshotDir, `social-posts-${theme}-${width}.png`), animations: "disabled" });
      }
      expect(state.writes).toEqual([]);
    });
  }
}

test("Create New Post preserves a cancelled draft and resets only after explicit confirmation", async ({ page, baseURL }) => {
  const state = await socialLayoutFixture(page, baseURL!);
  await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post", exact: true });
  const caption = composer.getByRole("textbox", { name: "Caption", exact: true });
  await caption.fill("Keep my unsaved caption");
  await composer.getByRole("button", { name: "Facebook · @studio", exact: true }).click();
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T10:30");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Create New Post", exact: true }).click();
  await expect(caption).toHaveValue("Keep my unsaved caption");
  await expect(composer.getByLabel("Schedule for", { exact: true })).toHaveValue("2099-12-25T10:30");
  await expect(composer.getByRole("button", { name: "Facebook · @studio", exact: true })).toHaveAttribute("aria-pressed", "true");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Create New Post", exact: true }).click();
  await expect(caption).toHaveValue("");
  await expect(caption).toBeFocused();
  await expect(composer.getByLabel("Schedule for", { exact: true })).toHaveValue("");
  await expect(composer.getByLabel("Save as draft", { exact: true })).toBeChecked();
  await expect(composer.getByRole("button", { name: "Facebook · @studio", exact: true })).toHaveAttribute("aria-pressed", "false");
  expect(state.writes).toEqual([]);
});

test("editing a saved LinkedIn photo loads a private blob preview and retains its attachment on save", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const reference = "nexaflow-social://workspace/21fa5123-abcd-4123-abcd-123456789012.jpg";
  const account = { id: "li", platform: "LINKEDIN", handle: "Our member", externalId: "urn:li:person:abc", status: "CONNECTED", hasToken: true };
  const post = { id: "private-photo", title: "Meet the team", caption: "Original saved caption", captionPreview: "Original saved caption", format: "FEED", mediaUrls: [reference], mediaPreviewUrl: reference, mediaCount: 1, targetAccountIds: [account.id], targetCount: 1, targets: [account], scheduledAt: null, status: "DRAFT", editable: true, updatedAt: "2026-12-04T10:00:00.000Z" };
  const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: "green" } }).jpeg().toBuffer();
  const privateReads: Array<{ path: string; authorization?: string }> = [];
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "social-private-photo-fixture");
    const revoked: string[] = [];
    Object.defineProperty(window, "__socialRevokedUrls", { value: revoked });
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = url => { revoked.push(url); revoke(url); };
  });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,PATCH,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const respond = (data: unknown, status = 200) => route.fulfill({ status, headers, json: { success: status < 400, data } });
    if (url.pathname === "/api/v1/auth/me") return respond({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/social/accounts") return respond([account]);
    if (/\/social\/(linkedin|youtube)\/oauth\/enabled$/.test(url.pathname)) return respond({ enabled: url.pathname.includes("linkedin") });
    if (url.pathname.startsWith("/api/v1/media/social-private/")) {
      privateReads.push({ path: url.pathname, authorization: request.headers().authorization });
      return route.fulfill({ headers: { ...headers, "Cache-Control": "private, no-store" }, contentType: "image/jpeg", body: jpeg });
    }
    if (request.method() !== "GET") {
      const body = request.postDataJSON() as Record<string, unknown>;
      writes.push({ path: url.pathname, method: request.method(), body });
      if (request.method() === "PATCH" && url.pathname === "/api/v1/social/posts/private-photo") {
        Object.assign(post, body, { captionPreview: body.caption, updatedAt: "2026-12-04T10:01:00.000Z" });
        return respond(post);
      }
      return respond(null, 405);
    }
    if (url.pathname === "/api/v1/social/posts") return respond([post]);
    if (url.pathname === "/api/v1/social/posts/private-photo") return respond(post);
    return respond(null);
  });
  await page.goto("/social");
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Edit", exact: true }).click();
  const composer = page.getByRole("region", { name: "Compose a post", exact: true });
  const preview = composer.getByRole("region", { name: "Platform preview", exact: true });
  const image = preview.getByRole("img", { name: "Post attachment" });
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", /^blob:/);
  await expect(composer.getByText("1 saved image attachment", { exact: true })).toBeVisible();
  await expect(composer.getByLabel("Image URL")).toHaveCount(0);
  expect(privateReads.length).toBeGreaterThan(0);
  expect(privateReads.every(read => read.authorization === "Bearer social-private-photo-fixture" && read.path === "/api/v1/media/social-private/workspace/21fa5123-abcd-4123-abcd-123456789012.jpg")).toBe(true);
  expect(writes).toEqual([]);
  const blobUrl = await image.getAttribute("src");
  await composer.getByRole("textbox", { name: "Caption", exact: true }).fill("Revised saved caption");
  await composer.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Draft updated.", { exact: true })).toBeVisible();
  expect(writes).toEqual([{ path: "/api/v1/social/posts/private-photo", method: "PATCH", body: expect.objectContaining({ expectedUpdatedAt: "2026-12-04T10:00:00.000Z", caption: "Revised saved caption", mediaUrls: [reference], targetAccountIds: [account.id] }) }]);
  await expect.poll(() => page.evaluate(url => (window as Window & { __socialRevokedUrls: string[] }).__socialRevokedUrls.includes(url!), blobUrl)).toBe(true);
  await expect(preview.getByRole("img")).toHaveCount(0);
  expect(await page.locator("img").evaluateAll(images => images.some(image => image.getAttribute("src")?.startsWith("nexaflow-social:")))).toBe(false);
});
