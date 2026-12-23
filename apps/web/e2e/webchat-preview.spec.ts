import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildWebchatWidgetJs } from "../../api/src/services/webchatWidget.service";
import { introduceVisitor } from "./helpers";

test("native Website quick replies send stable choice identity and retry the same inbound safely", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const posts: Array<{ text: string; replyId: string; clientMessageId: string }> = [];
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === "/native-widget-test") return route.fulfill({ contentType: "text/html", body: `<!doctype html><html><body><script src="${origin}/api/v1/public/webchat/fixture/widget.js"></script></body></html>` });
    if (url.pathname.endsWith("/widget.js")) return route.fulfill({ contentType: "application/javascript", body: buildWebchatWidgetJs("fixture", { title: "Native support" }) });
    if (url.pathname.endsWith("/messages")) return route.fulfill({ json: { success: true, data: [{ id: "native-prompt", from: "business", text: "Choose a topic", at: new Date().toISOString(), payload: { type: "quick_replies", choices: [
      { id: "nxb_fixture_0", title: "<b>Help</b>" }, { id: "nxb_fixture_1", title: "Pricing" }, { id: "invalid", title: "An unsupported choice with a very long title" },
    ] } }] } });
    if (url.pathname.endsWith("/message") && request.method() === "POST") {
      if (request.postDataJSON().text.startsWith("Live chat enquiry")) return route.fulfill({ status: 201, json: { success: true, data: { messageId: "introduction" } } });
      posts.push(request.postDataJSON());
      return route.fulfill({ status: posts.length === 1 ? 503 : 201, json: { success: posts.length > 1, data: { messageId: "native-inbound" } } });
    }
    return route.abort();
  });
  await page.goto("/native-widget-test", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Native support", exact: true }).click();
  await introduceVisitor(page);
  const choice = page.getByRole("button", { name: "<b>Help</b>", exact: true });
  await expect(choice).toBeVisible();
  await expect(page.locator("button b")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "An unsupported choice with a very long title", exact: true })).toHaveCount(0);
  await choice.click();
  await expect(page.getByRole("alert")).toContainText("Retry the same choice");
  await expect(page.getByRole("button", { name: "Pricing", exact: true })).toBeDisabled();
  const retry = page.getByRole("button", { name: "Retry: <b>Help</b>", exact: true });
  await retry.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(choice).toBeDisabled();
  expect(posts).toHaveLength(2);
  expect(posts[0]).toMatchObject({ text: "<b>Help</b>", replyId: "nxb_fixture_0" });
  expect(posts[0].clientMessageId).toMatch(/^[a-f0-9-]{36}$/);
  expect(posts[1]).toEqual(posts[0]);
});

test("widget preview updates inside its frame without removing portal buttons or sending messages", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const messageRequests: string[] = [];
  await page.addInitScript(() => {
    if (window === window.top) { localStorage.setItem("nx_access", "webchat-preview-fixture"); localStorage.setItem("nx-theme", "light"); }
  });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/auth/me") {
      return route.fulfill({ json: { success: true, data: { user: {
        id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Preview owner", email: "owner@example.test",
      } } } });
    }
    if (url.pathname.endsWith("/widget.js")) {
      return route.fulfill({ contentType: "application/javascript", body: buildWebchatWidgetJs("workspace", {
        title: url.searchParams.get("title") ?? undefined,
        greeting: url.searchParams.get("greeting") ?? undefined,
        color: url.searchParams.get("color") ?? undefined,
        position: url.searchParams.get("position") === "left" ? "left" : "right",
        icon: url.searchParams.get("icon") as "chat" | "help" | "support" | "sparkles",
      }) });
    }
    if (url.pathname.startsWith("/api/v1/public/webchat/")) messageRequests.push(url.pathname);
    if (url.pathname.startsWith("/api/v1/")) return route.fulfill({ status: 404, json: { success: false } });
    return url.origin === origin ? route.continue() : route.abort();
  });

  await page.setViewportSize({ width: 1360, height: 1050 });
  await page.emulateMedia({ colorScheme: "light" });
  const documentResponse = await page.goto("/webchat");
  const shellSearch = page.getByRole("button", { name: "Search pages and tools" });
  await expect(shellSearch).toBeVisible();
  await expect(page.getByRole("link", { name: "Build a website chatbot", exact: true })).toHaveAttribute("href", "/flows");
  await expect(page.getByText("Preview ready.", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Position", exact: true }).selectOption("left");
  await page.getByRole("combobox", { name: "Chat button icon", exact: true }).selectOption("support");
  await page.getByLabel("Header title", { exact: true }).fill("Support & welcome");
  await page.getByLabel("Greeting", { exact: true }).fill('Hello <friend> & welcome');
  await page.getByRole("button", { name: "Refresh preview", exact: true }).click();
  await page.locator('iframe[title="Website chat preview"]').scrollIntoViewIfNeeded();
  const frame = page.frameLocator('iframe[title="Website chat preview"]');
  const launcher = frame.getByRole("button", { name: "Support & welcome", exact: true });
  await expect(launcher.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(launcher).toHaveText("");
  await frame.getByRole("button", { name: "Support & welcome", exact: true }).click();
  await expect(frame.getByText('Hello <friend> & welcome', { exact: true }).filter({ visible: true })).toBeVisible();
  await introduceVisitor(frame);
  await expect(frame.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expect(shellSearch).toBeVisible();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("Clipboard blocked")) } }));
  await page.getByRole("button", { name: "Copy embed code", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Clipboard access was blocked" })).toContainText("copy it manually");
  const code = page.getByRole("textbox", { name: "Website chat embed code", exact: true });
  await expect(code).toBeFocused();
  const src = await code.evaluate(element => new DOMParser().parseFromString((element as HTMLTextAreaElement).value, "text/html").querySelector("script")!.getAttribute("src")!);
  expect(new URL(src).searchParams.get("title")).toBe("Support & welcome");
  expect(new URL(src).searchParams.get("greeting")).toBe("Hello <friend> & welcome");
  expect(new URL(src).searchParams.get("position")).toBe("left");
  expect(new URL(src).searchParams.get("icon")).toBe("support");
  expect(messageRequests).toEqual([]);
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { (window as Window & { webchatCopied?: string }).webchatCopied = text; } } }));
  await page.getByRole("button", { name: "Copy embed code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copied!", exact: true })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Clipboard access was blocked" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { webchatCopied?: string }).webchatCopied)).toBe(await code.inputValue());
  if (process.env.NEXA_WEBCHAT_SCREENSHOT_DIR) {
    await mkdir(process.env.NEXA_WEBCHAT_SCREENSHOT_DIR, { recursive: true });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(page.getByRole("heading", { name: "Web chat widget", exact: true })).toBeInViewport();
    await page.screenshot({ path: path.join(process.env.NEXA_WEBCHAT_SCREENSHOT_DIR, "webchat-editor-light.png"), fullPage: true });
    const buildId = (await documentResponse!.text()).replaceAll('\\"', '"').match(/"b":"([A-Za-z0-9_-]+)"/)?.[1];
    await writeFile(path.join(process.env.NEXA_WEBCHAT_SCREENSHOT_DIR, "webchat-editor-light.json"), JSON.stringify({ buildId, theme: "light", previewReady: true, clipboardFallback: true, clipboardSuccess: true, messageRequests }, null, 2));
  }
});

test("widget editor reports a failed preview and retries without discarding appearance fields", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let failed = true;
  let writes = 0;
  await page.addInitScript(() => { if (window === window.top) { localStorage.setItem("nx_access", "webchat-error-fixture"); localStorage.setItem("nx-theme", "dark"); } });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1360, height: 1050 });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.endsWith("/widget.js")) return failed
      ? route.fulfill({ status: 503, contentType: "text/plain", body: "Preview unavailable" })
      : route.fulfill({ contentType: "application/javascript", body: buildWebchatWidgetJs("workspace", { title: url.searchParams.get("title") ?? undefined, greeting: url.searchParams.get("greeting") ?? undefined }) });
    if (url.pathname === "/api/v1/auth/me") return route.fulfill({ json: { success: true, data: { user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Preview owner", email: "owner@example.test" } } } });
    if (url.pathname.startsWith("/api/v1/")) {
      if (request.method() !== "GET" && request.method() !== "OPTIONS") writes += 1;
      return route.fulfill({ status: 404, json: { success: false } });
    }
    return url.origin === origin ? route.continue() : route.abort();
  });
  const documentResponse = await page.goto("/webchat");
  await expect(page.getByRole("alert").filter({ hasText: "Widget preview could not load" })).toBeVisible();
  await page.getByLabel("Header title", { exact: true }).fill("Keep this draft");
  await page.getByLabel("Greeting", { exact: true }).fill("");
  failed = false;
  await page.getByRole("button", { name: "Refresh preview", exact: true }).click();
  await expect(page.getByText("Preview ready.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Header title", { exact: true })).toHaveValue("Keep this draft");
  await expect(page.getByLabel("Greeting", { exact: true })).toHaveValue("");
  await expect(page.getByRole("alert").filter({ hasText: "Widget preview could not load" })).toHaveCount(0);
  await expect(page.getByText("Copy and replace", { exact: false })).toHaveCount(1);
  expect(writes).toBe(0);
  if (process.env.NEXA_WEBCHAT_SCREENSHOT_DIR) {
    await mkdir(process.env.NEXA_WEBCHAT_SCREENSHOT_DIR, { recursive: true });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(page.getByRole("heading", { name: "Web chat widget", exact: true })).toBeInViewport();
    await page.screenshot({ path: path.join(process.env.NEXA_WEBCHAT_SCREENSHOT_DIR, "webchat-editor-dark.png"), fullPage: true });
    const buildId = (await documentResponse!.text()).replaceAll('\\"', '"').match(/"b":"([A-Za-z0-9_-]+)"/)?.[1];
    await writeFile(path.join(process.env.NEXA_WEBCHAT_SCREENSHOT_DIR, "webchat-editor-dark.json"), JSON.stringify({ buildId, theme: "dark", previewReady: true, retryPreservedDraft: true, writes }, null, 2));
  }
});
