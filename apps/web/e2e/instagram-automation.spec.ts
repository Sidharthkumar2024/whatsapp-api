import { expect, test, type Page, type Route } from "@playwright/test";

async function fixture(page: Page, baseURL: string, handle: (route: Route, path: string) => Promise<void>) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "instagram-owner-fixture"));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    if (url.pathname === "/api/v1/auth/me") {
      return route.fulfill({ json: { success: true, data: { user: {
        id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Automation owner", email: "owner@example.test",
      } } } });
    }
    if (url.pathname === "/api/v1/instagram/account") {
      return route.fulfill({ json: { success: true, data: {
        connected: true, username: "studio", igUserId: "123", pageId: "456", hasAccessToken: true, connectedAt: "2026-11-27T10:00:00Z",
      } } });
    }
    if (!url.pathname.startsWith("/api/v1/instagram/") && url.pathname !== "/api/v1/whatsapp/numbers") {
      return route.fulfill({ status: 404, json: { success: false } });
    }
    return handle(route, url.pathname);
  });
}

test("comment intent and WhatsApp link require explicit choices and keep post links safe", async ({ page, baseURL }) => {
  const writes: Record<string, unknown>[] = [];
  const postPlatforms: string[] = [];
  const rules: unknown[] = [];
  await fixture(page, baseURL!, async (route, path) => {
    let data: unknown = [];
    if (path === "/api/v1/instagram/rules") {
      if (route.request().method() === "POST") {
        const input = route.request().postDataJSON();
        writes.push(input);
        rules.push({ id: "rule-one", ...input, enabled: true, order: 0 });
      }
      data = rules;
    }
    if (path === "/api/v1/instagram/posts") {
      postPlatforms.push(new URL(route.request().url()).searchParams.get("platform")!);
      data = [
        { id: "post_one", text: "New summer collection", imageUrl: "javascript:alert(1)", permalink: "https://www.instagram.com/p/example/", createdAt: null },
        { id: "post_two", text: "Unsafe link fixture", imageUrl: null, permalink: "javascript:alert(1)", createdAt: null },
      ];
    }
    if (path === "/api/v1/whatsapp/numbers") data = [
      { id: "cmworkspaceprimarynumber01", label: "Studio primary", displayPhoneNumber: "+919900000001", status: "ACTIVE", isPrimary: true },
      { id: "cmworkspacedisablednumber1", label: "Disabled line", displayPhoneNumber: "+919900000002", status: "DISABLED", isPrimary: false },
    ];
    return route.fulfill({ json: { success: true, data } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/instagram");
  await expect(page.getByRole("heading", { name: "Instagram and Facebook automation" })).toBeVisible();
  const match = page.getByLabel("Match type", { exact: true });
  await expect(match.locator('option[value="AI_INTENT"]')).toHaveCount(0);
  await page.getByLabel("Rule trigger", { exact: true }).selectOption("COMMENT");
  await match.selectOption("AI_INTENT");
  const intent = page.getByLabel("Customer intent", { exact: false });
  await expect(intent).toHaveAttribute("maxlength", "300");
  await intent.fill("Customer is asking to buy this product");
  await page.getByLabel("Rule name", { exact: true }).fill("Product enquiries");
  await page.getByLabel("Response message", { exact: true }).fill("Here are the product details.");
  expect(postPlatforms).toHaveLength(0);
  await page.getByRole("button", { name: "Load recent posts", exact: true }).click();
  const posts = page.getByRole("list", { name: "Recent posts" });
  await expect(posts.getByRole("link", { name: "View post" })).toHaveCount(1);
  await expect(posts.locator("img")).toHaveCount(0);
  await posts.getByLabel("New summer collection", { exact: true }).check();
  await page.getByRole("checkbox", { name: "Add a WhatsApp link to the private reply" }).check();
  const number = page.getByLabel("Destination WhatsApp number");
  await expect(number.getByRole("option", { name: /Studio primary/ })).toBeAttached();
  await expect(number.getByRole("option", { name: /Disabled line/ })).toHaveCount(0);
  await number.selectOption("cmworkspaceprimarynumber01");
  const opening = page.getByLabel("Opening WhatsApp message");
  await expect(opening).toHaveAttribute("maxlength", "200");
  await opening.fill("I would like to know more about this product.");
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Add rule", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Auto-reply rule saved.");
  expect(writes).toMatchObject([{
    trigger: "COMMENT", replyVia: "DM", matchType: "AI_INTENT", keywords: [],
    intent: "Customer is asking to buy this product", platform: "INSTAGRAM", postIds: ["post_one"],
    waNumberId: "cmworkspaceprimarynumber01", waText: "I would like to know more about this product.",
  }]);
  expect(postPlatforms).toEqual(["INSTAGRAM"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel("Rule trigger", { exact: true }).selectOption("DM");
  await expect(match).toHaveValue("CONTAINS");
});

test("late post results are cleared when comment platform or browser account changes", async ({ page, baseURL }) => {
  let finishPosts: (() => void) | undefined;
  let started = 0;
  await fixture(page, baseURL!, async (route, path) => {
    if (path === "/api/v1/instagram/posts") {
      started += 1;
      await new Promise<void>(resolve => { finishPosts = resolve; });
      return route.fulfill({ json: { success: true, data: [
        { id: "old_post", text: "Previous account post", imageUrl: null, permalink: null, createdAt: null },
      ] } }).catch(() => undefined);
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });
  await page.goto("/instagram");
  await page.getByLabel("Rule trigger", { exact: true }).selectOption("COMMENT");
  await page.getByRole("button", { name: "Load recent posts", exact: true }).click();
  await expect.poll(() => started).toBe(1);
  await page.getByLabel("Comments on").selectOption("FACEBOOK");
  finishPosts!();
  await expect(page.getByText("Previous account post", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Load recent posts", exact: true }).click();
  await expect.poll(() => started).toBe(2);
  await page.evaluate(() => localStorage.setItem("nx_access", "different-browser-account"));
  finishPosts!();
  await expect(page.getByText("Previous account post", { exact: true })).toHaveCount(0);
});

test("keyword preview runs only on click and clears an outdated pending answer", async ({ page, baseURL }) => {
  let finishTest: (() => void) | undefined;
  let tested = 0;
  await fixture(page, baseURL!, async (route, path) => {
    if (path === "/api/v1/instagram/rules/test") {
      tested += 1;
      await new Promise<void>(resolve => { finishTest = resolve; });
      return route.fulfill({ json: { success: true, data: { matched: { name: "Old keyword", responseText: "Outdated result" } } } }).catch(() => undefined);
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });
  await page.goto("/instagram");
  const text = page.getByPlaceholder("Type a sample message…");
  await text.fill("price");
  expect(tested).toBe(0);
  await page.getByRole("button", { name: "Test keyword rules", exact: true }).click();
  await expect.poll(() => tested).toBe(1);
  await text.fill("delivery");
  finishTest!();
  await expect(page.getByText(/Outdated result/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Test keyword rules", exact: true })).toBeEnabled();
});
