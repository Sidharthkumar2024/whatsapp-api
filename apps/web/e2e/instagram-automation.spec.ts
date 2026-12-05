import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { Permissions } from "@nexaflow/shared";

async function fixture(page: Page, baseURL: string, handle: (route: Route, path: string) => Promise<void>, options: { permissions?: string[] } = {}) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "instagram-owner-fixture"));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    if (url.pathname === "/api/v1/auth/me") {
      return route.fulfill({ json: { success: true, data: { user: {
        id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Automation owner", email: "owner@example.test",
      }, ...(options.permissions && { access: { permissions: options.permissions } }) } } });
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
  await expect(page.getByRole("heading", { name: "Comment to DM", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create rule", exact: true }).click();
  const match = page.getByLabel("Match type", { exact: true });
  await expect(page.getByLabel("Rule trigger", { exact: true }).locator("option")).toHaveText(["On comment"]);
  await expect(page.getByRole("link", { name: "Instagram DM chatbots", exact: true })).toHaveAttribute("href", "/instagram/chatbots");
  await match.selectOption("AI_INTENT");
  const intent = page.getByLabel("Customer intent", { exact: false });
  await expect(intent).toHaveAttribute("maxlength", "300");
  await intent.fill("Customer is asking to buy this product");
  await page.getByLabel("Rule name", { exact: true }).fill("Product enquiries");
  await page.getByLabel("Response message", { exact: true }).fill("Here are the product details.");
  expect(postPlatforms).toHaveLength(0);
  await page.getByLabel("Post scope", { exact: true }).selectOption("SELECTED");
  await page.getByRole("button", { name: "Save rule", exact: true }).click();
  await expect(page.getByText("Choose a post or switch the rule to all posts.", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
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
  await page.getByRole("button", { name: "Save rule", exact: true }).click();
  await expect(page.getByText("Auto-reply rule saved.", { exact: true })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /Product enquiries/ })).toBeVisible();
  expect(writes).toMatchObject([{
    trigger: "COMMENT", replyVia: "DM", matchType: "AI_INTENT", keywords: [],
    intent: "Customer is asking to buy this product", platform: "INSTAGRAM", postIds: ["post_one"],
    waNumberId: "cmworkspaceprimarynumber01", waText: "I would like to know more about this product.",
  }]);
  expect(postPlatforms).toEqual(["INSTAGRAM"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Edit Product enquiries", exact: true }).click();
  await expect(match).toHaveValue("AI_INTENT");
  await expect(page.getByLabel("Rule trigger", { exact: true })).toHaveValue("COMMENT");
  await expect(page.getByLabel("Rule trigger", { exact: true }).locator('option[value="DM"]')).toHaveCount(0);
  await expect(match).toHaveValue("AI_INTENT");
});

test("legacy DM records are read-only, excluded from active comment counts and removable only by confirmation", async ({ page, baseURL }) => {
  const legacy = { id: "legacy-dm", name: "Old inbox reply", trigger: "DM", platform: "INSTAGRAM", replyVia: "DM", matchType: "CONTAINS", keywords: ["hello"], responseText: "Historical saved response", enabled: true, order: 0 };
  const comment = { ...legacy, id: "comment-rule", name: "Comment hello", trigger: "COMMENT", responseText: "Current comment response" };
  let rules = [legacy, comment];
  const changes: Array<{ method: string; path: string; body?: unknown }> = [];
  await fixture(page, baseURL!, async (route, path) => {
    let data: unknown = [];
    if (path === "/api/v1/instagram/rules") data = rules;
    if (path === "/api/v1/instagram/rules/summary") data = { recordedComments: 0, successfulRuns: 0, failedRuns: 0 };
    if (path === "/api/v1/instagram/rules/legacy-dm" && route.request().method() === "DELETE") { changes.push({ method: "DELETE", path }); rules = rules.filter(rule => rule.id !== legacy.id); }
    if (path === "/api/v1/instagram/rules/comment-rule" && route.request().method() === "PATCH") { const body = route.request().postDataJSON(); changes.push({ method: "PATCH", path, body }); Object.assign(comment, body); data = comment; }
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto("/instagram");
  await expect(page.getByLabel("Total rules count", { exact: true })).toHaveText("1"); await expect(page.getByLabel("Enabled rules count", { exact: true })).toHaveText("1");
  await expect(page.getByRole("rowheader", { name: /Old inbox reply/ })).toHaveCount(0); await expect(page.getByRole("switch", { name: "Enable Old inbox reply", exact: true })).toHaveCount(0); await expect(page.getByRole("button", { name: "Edit Old inbox reply", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Test trigger", { exact: true }).locator("option")).toHaveText(["Incoming comment"]);
  await page.getByText("Saved legacy DM rules (1)", { exact: true }).click(); const archive = page.getByRole("region", { name: "Legacy DM rule records", exact: true });
  await expect(archive).toContainText("no longer handle incoming DMs"); await expect(archive).toContainText("Historical saved response"); await expect(archive.getByRole("switch")).toHaveCount(0);
  await expect(archive.getByRole("link", { name: "Set up Instagram DM chatbots", exact: true })).toHaveAttribute("href", "/instagram/chatbots"); expect(changes).toEqual([]);
  const remove = archive.getByRole("button", { name: "Delete legacy Old inbox reply", exact: true }); page.once("dialog", dialog => dialog.dismiss()); await remove.click(); expect(changes).toEqual([]);
  page.once("dialog", dialog => dialog.accept()); await remove.click(); await expect(page.getByText("Saved legacy DM rules (1)", { exact: true })).toHaveCount(0);
  const live = page.getByRole("switch", { name: "Enable Comment hello", exact: true }); await live.click(); await expect(live).toHaveAttribute("aria-checked", "false");
  expect(changes).toEqual([{ method: "DELETE", path: "/api/v1/instagram/rules/legacy-dm" }, { method: "PATCH", path: "/api/v1/instagram/rules/comment-rule", body: { enabled: false } }]);
});

test("a comment rule saves, reloads and removes rotating public replies on mobile", async ({ page, baseURL }) => {
  let savedRule: Record<string, unknown> | null = null;
  const writes: Record<string, unknown>[] = [];
  await fixture(page, baseURL!, async (route, path) => {
    const method = route.request().method();
    if ((method === "POST" && path === "/api/v1/instagram/rules") ||
      (method === "PATCH" && path === "/api/v1/instagram/rules/rotating-rule")) {
      const input = route.request().postDataJSON() as Record<string, unknown>;
      writes.push(input);
      savedRule = { id: "rotating-rule", enabled: true, order: 0, ...savedRule, ...input };
      return route.fulfill({ json: { success: true, data: savedRule } });
    }
    const data = path === "/api/v1/instagram/rules" && savedRule ? [savedRule] : [];
    return route.fulfill({ json: { success: true, data } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/instagram");
  await page.getByRole("button", { name: "Create rule", exact: true }).click();
  await page.getByLabel("Rule name", { exact: true }).fill("Facebook product questions");
  await page.getByLabel("Match type", { exact: true }).selectOption("ANY");
  await page.getByLabel("Comments on").selectOption("FACEBOOK");
  await page.getByLabel("Response message", { exact: true }).fill("Here are the details in private.");

  const rotation = page.getByRole("group", { name: "Public reply rotation" });
  const addVariant = rotation.getByRole("button", { name: "Add public reply variant" });
  await addVariant.click();
  await rotation.getByRole("textbox", { name: "Public reply variant 1", exact: true }).fill("I sent the details.");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter the first public note" })).toBeVisible();
  expect(writes).toHaveLength(0);
  await rotation.getByRole("textbox", { name: "Public note under the comment", exact: true }).fill("Check your inbox, {{name}}.");
  await addVariant.click();
  const secondVariant = rotation.getByRole("textbox", { name: "Public reply variant 2", exact: true });
  await secondVariant.fill("Thanks for your question!");
  const preview = page.getByRole("complementary", { name: "Reply preview" });
  await expect(preview.getByRole("list", { name: "Additional public replies" })).toContainText("Thanks for your question!");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("3 rotating public replies")).toBeVisible();
  expect(writes).toMatchObject([{
    platform: "FACEBOOK", replyVia: "DM", responseText: "Here are the details in private.",
    publicReply: "Check your inbox, {{name}}.", publicReplyVariants: ["I sent the details.", "Thanks for your question!"],
  }]);

  await page.reload();
  await page.getByRole("button", { name: "Edit Facebook product questions" }).click();
  await expect(secondVariant).toHaveValue("Thanks for your question!");
  for (let index = 0; index < 2; index += 1) {
    await rotation.getByRole("button", { name: "Remove public reply variant 1" }).click();
  }
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("Public note", { exact: true })).toBeVisible();
  expect(writes[1]).toMatchObject({ publicReply: "Check your inbox, {{name}}.", publicReplyVariants: [] });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const platform of ["INSTAGRAM", "FACEBOOK"] as const) {
  test(`once-per-sender settings save and reload on ${platform} without losing public reply rotation`, async ({ page, baseURL }) => {
    let savedRule: Record<string, unknown> | null = null;
    const writes: Record<string, unknown>[] = [];
    await page.addInitScript(theme => localStorage.setItem("nx-theme", theme), platform === "FACEBOOK" ? "dark" : "light");
    await fixture(page, baseURL!, async (route, path) => {
      const method = route.request().method();
      if ((method === "POST" && path === "/api/v1/instagram/rules") || (method === "PATCH" && path === "/api/v1/instagram/rules/once-rule")) {
        const input = route.request().postDataJSON() as Record<string, unknown>;
        writes.push(input);
        savedRule = { id: "once-rule", enabled: true, order: 0, ...savedRule, ...input };
        return route.fulfill({ json: { success: true, data: savedRule } });
      }
      return route.fulfill({ json: { success: true, data: path === "/api/v1/instagram/rules" && savedRule ? [savedRule] : [] } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/instagram", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Create rule", exact: true }).click();
    await page.getByLabel("Rule name", { exact: true }).fill("One reply per person");
    await page.getByLabel("Match type", { exact: true }).selectOption("ANY");
    await page.getByLabel("Comments on").selectOption(platform);
    await page.getByLabel("Response message", { exact: true }).fill("Here are the product details.");
    const frequency = page.getByRole("group", { name: "Reply frequency", exact: true });
    const once = frequency.getByRole("checkbox", { name: "Respond once per person for this rule", exact: true });
    await expect(once).not.toBeChecked();
    await once.check();
    await expect(frequency).toContainText("including failed or unconfirmed sends");
    await expect(page.getByRole("complementary", { name: "Reply preview" })).toContainText("First matched attempt only for each sender, rule and connected account.");
    const rotation = page.getByRole("group", { name: "Public reply rotation", exact: true });
    await rotation.getByLabel("Public note under the comment", { exact: true }).fill("Please check your inbox.");
    await rotation.getByRole("button", { name: "Add public reply variant", exact: true }).click();
    await rotation.getByRole("textbox", { name: "Public reply variant 1", exact: true }).fill("The details are in your DM.");
    expect(writes).toHaveLength(0);
    await page.getByRole("button", { name: "Save rule", exact: true }).click();
    await expect(page.getByText("Once per sender", { exact: true })).toBeVisible();
    expect(writes[0]).toMatchObject({ platform, trigger: "COMMENT", oncePerSender: true, publicReplyVariants: ["The details are in your DM."] });
    await page.reload();
    await page.getByRole("button", { name: "Edit One reply per person", exact: true }).click();
    await expect(once).toBeChecked();
    await expect(rotation.getByRole("textbox", { name: "Public reply variant 1", exact: true })).toHaveValue("The details are in your DM.");
    await once.uncheck();
    await page.getByRole("button", { name: "Save rule", exact: true }).click();
    await expect(page.getByText("Once per sender", { exact: true })).toHaveCount(0);
    expect(writes[1]).toMatchObject({ oncePerSender: false, publicReplyVariants: ["The details are in your DM."] });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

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
  await page.getByRole("button", { name: "Create rule", exact: true }).click();
  await page.getByLabel("Rule trigger", { exact: true }).selectOption("COMMENT");
  await page.getByLabel("Post scope", { exact: true }).selectOption("SELECTED");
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

test("rules dashboard filters real rules and saves edits and enabled state through PATCH", async ({ page, baseURL }) => {
  if (process.env.NEXAFLOW_INSTAGRAM_SCREENSHOTS) await page.setViewportSize({ width: 1920, height: 1080 });
  const rules = [
    { id: "ig-rule", name: "Instagram pricing", trigger: "COMMENT", platform: "INSTAGRAM", replyVia: "DM", matchType: "CONTAINS", keywords: ["price"], responseText: "Ask us for a quote", enabled: true, order: 0, hitCount: 4, postIds: ["saved_post_one", "saved_post_two"], publicReply: "Check your inbox", oncePerSender: true },
    { id: "fb-rule", name: "Facebook sizing", trigger: "COMMENT", platform: "FACEBOOK", replyVia: "COMMENT", matchType: "ANY", keywords: [], responseText: "See the guide", enabled: false, order: 1, hitCount: 2 },
  ];
  const writes: Record<string, unknown>[] = [];
  await fixture(page, baseURL!, async (route, path) => {
    let data: unknown = [];
    if (path === "/api/v1/instagram/rules") data = rules;
    if (path === "/api/v1/instagram/rules/summary") data = { recordedComments: 19, successfulRuns: 12, failedRuns: 3 };
    if (path === "/api/v1/instagram/rules/ig-rule" && route.request().method() === "PATCH") {
      const update = route.request().postDataJSON();
      writes.push(update);
      Object.assign(rules[0], update);
      data = rules[0];
    }
    if (path === "/api/v1/instagram/rules/ig-rule" && route.request().method() === "DELETE") {
      rules.shift();
      data = null;
    }
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto("/instagram");
  const activity = page.getByLabel("Automation activity", { exact: true });
  await expect(activity.getByRole("term")).toHaveText(["Total rules", "Enabled rules", "Recorded comments", "Successful runs"]);
  await expect(activity.locator('dd[aria-label$=" count"]')).toHaveText(["2", "1", "19", "12"]);
  const table = page.getByRole("region", { name: "Automation rules table", exact: true });
  await expect(table.getByRole("columnheader")).toHaveText(["Rule / channel", "Post scope", "Trigger criteria", "Actions configured", "Performance", "Status", "Actions"]);
  await expect(table.locator("img")).toHaveCount(0);
  const pricingRow = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Instagram pricing/ }) });
  await expect(pricingRow).toContainText("saved_post_one"); await expect(pricingRow).toContainText("saved_post_two");
  await expect(pricingRow.getByRole("cell").nth(3)).toContainText("4");
  await expect(pricingRow.getByRole("cell").nth(3)).toContainText("Recorded matches");
  await expect(pricingRow).toContainText("price"); await expect(pricingRow).toContainText("Private DM");
  await expect(page.getByText("Recorded comments", { exact: true }).locator("..")).toContainText("19");
  await expect(page.getByText("Successful runs", { exact: true }).locator("..")).toContainText("12");
  if (process.env.NEXAFLOW_INSTAGRAM_SCREENSHOTS) {
    await mkdir(process.env.NEXAFLOW_INSTAGRAM_SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: `${process.env.NEXAFLOW_INSTAGRAM_SCREENSHOTS}/comment-rules-fixture-desktop.png`, fullPage: true, animations: "disabled" });
  }
  const channel = page.getByLabel("Filter rules by channel");
  const status = page.getByLabel("Filter rules by status");
  const instagram = page.getByRole("rowheader", { name: /Instagram pricing/ });
  const facebook = page.getByRole("rowheader", { name: /Facebook sizing/ });
  await channel.selectOption("FACEBOOK");
  await expect(facebook).toBeVisible();
  await expect(instagram).toHaveCount(0);
  await channel.selectOption("");
  await status.selectOption("enabled");
  await expect(instagram).toBeVisible();
  await expect(facebook).toHaveCount(0);
  await status.selectOption("");
  const search = page.getByRole("searchbox", { name: "Search rules" });
  await search.fill("saved_post_two");
  await expect(instagram).toBeVisible();
  await expect(activity.locator('dd[aria-label$=" count"]')).toHaveText(["2", "1", "19", "12"]);
  await search.fill("price");
  await expect(instagram).toBeVisible();
  await expect(facebook).toHaveCount(0);
  await page.getByRole("button", { name: "Edit Instagram pricing" }).click();
  await expect(page.getByRole("heading", { name: "Edit rule", exact: true })).toBeVisible();
  const response = page.getByLabel("Response message");
  await expect(response).toHaveValue("Ask us for a quote");
  await response.fill("Here is the updated pricing guide");
  await expect(page.getByRole("complementary", { name: "Reply preview" })).toContainText("Here is the updated pricing guide");
  await page.getByRole("button", { name: "Save rule", exact: true }).click();
  const enabled = page.getByRole("switch", { name: "Enable Instagram pricing" });
  await expect(enabled).toBeChecked();
  await enabled.click();
  await expect(enabled).not.toBeChecked();
  expect(writes).toMatchObject([{ name: "Instagram pricing", responseText: "Here is the updated pricing guide" }, { enabled: false }]);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete Instagram pricing" }).click();
  await expect(instagram).toHaveCount(0);
  await expect(page.getByText("No rules match these filters.", { exact: true })).toBeVisible();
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

async function dashboardFixture(page: Page, baseURL: string, options: { summaryFailed?: boolean; restricted?: boolean } = {}) {
  const state = { summaryFailed: !!options.summaryFailed, ruleReadFailed: false, toggleFailed: false, writes: [] as unknown[] };
  const rule = { id: "dashboard-rule", name: "Saved product enquiries", trigger: "COMMENT", platform: "FACEBOOK", replyVia: "DM", matchType: "CONTAINS", keywords: ["price", "availability", "delivery"], responseText: "Here are your product details.", publicReply: "Check your inbox.", publicReplyVariants: ["Details sent privately."], postIds: ["saved_post_12345678901234567890", "saved_post_98765432109876543210"], enabled: true, order: 0, hitCount: 8, oncePerSender: true, autoHide: true, autoLike: true, continuationType: options.restricted ? "AI_AGENT" : "NONE", continuationTargetId: options.restricted ? "saved-ai" : null };
  await fixture(page, baseURL, async (route, path) => {
    const method = route.request().method(), fail = (message: string) => route.fulfill({ status: 503, json: { success: false, error: { message } } }); let data: unknown = [];
    if (path === "/api/v1/instagram/rules") { if (state.ruleReadFailed) return fail("Rules temporarily unavailable."); data = [rule]; }
    if (path === "/api/v1/instagram/rules/summary") { if (state.summaryFailed) return fail("Activity temporarily unavailable."); data = { recordedComments: 31, successfulRuns: 17, failedRuns: 2 }; }
    if (path === "/api/v1/instagram/rules/dashboard-rule" && method === "PATCH") { const input = route.request().postDataJSON(); state.writes.push(input); if (state.toggleFailed) return fail("Rule update temporarily unavailable."); Object.assign(rule, input); data = rule; }
    if (path === "/api/v1/instagram/rules/dashboard-rule" && method === "DELETE") state.writes.push({ deleted: true });
    return route.fulfill({ json: { success: true, data } });
  }, options.restricted ? { permissions: [Permissions.TEAM_MANAGE] } : {});
  return state;
}

test("unavailable activity stays unknown, retries and retains the last good dashboard after a failed refresh", async ({ page, baseURL }) => {
  const state = await dashboardFixture(page, baseURL!, { summaryFailed: true }); await page.goto("/instagram");
  const activity = page.getByLabel("Automation activity", { exact: true }); await expect(activity.locator('dd[aria-label$=" count"]')).toHaveText(["1", "1", "—", "—"]);
  state.summaryFailed = false; await page.getByRole("button", { name: "Refresh", exact: true }).click(); await expect(activity.locator('dd[aria-label$=" count"]')).toHaveText(["1", "1", "31", "17"]);
  state.ruleReadFailed = true; await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert").filter({ hasText: "Rules temporarily unavailable." })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /Saved product enquiries/ })).toBeVisible(); await expect(activity.locator('dd[aria-label$=" count"]')).toHaveText(["1", "1", "31", "17"]); expect(state.writes).toEqual([]);
  state.ruleReadFailed = false; await page.getByRole("button", { name: "Refresh", exact: true }).click(); await expect(page.getByRole("main").getByRole("alert").filter({ hasText: "Rules temporarily unavailable." })).toHaveCount(0);
});

test("a failed status switch retains its saved value until an explicit successful retry", async ({ page, baseURL }) => {
  const state = await dashboardFixture(page, baseURL!); state.toggleFailed = true; await page.goto("/instagram"); const enabled = page.getByRole("switch", { name: "Enable Saved product enquiries", exact: true });
  await expect(enabled).toBeChecked(); await enabled.click(); await expect(page.getByRole("main").getByRole("alert").filter({ hasText: "Rule update temporarily unavailable." })).toBeVisible();
  await expect(enabled).toBeChecked(); await expect(enabled).toBeEnabled(); expect(state.writes).toEqual([{ enabled: false }]); state.toggleFailed = false; await enabled.click(); await expect(enabled).not.toBeChecked(); expect(state.writes).toEqual([{ enabled: false }, { enabled: false }]);
});

test("a continuation-restricted rule stays readable without enabling or deleting it", async ({ page, baseURL }) => {
  const state = await dashboardFixture(page, baseURL!, { restricted: true }); await page.goto("/instagram"); const row = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Saved product enquiries/ }) });
  await expect(row).toContainText("8"); await expect(row).toContainText("AI bot"); await expect(row.getByRole("switch", { name: "Enable Saved product enquiries", exact: true })).toBeDisabled(); await expect(row.getByRole("button", { name: "Delete Saved product enquiries", exact: true })).toBeDisabled();
  await row.getByRole("button", { name: "Edit Saved product enquiries", exact: true }).click(); await expect(page.getByLabel("Response message", { exact: true })).toHaveValue("Here are your product details."); await expect(page.getByRole("button", { name: "Save rule", exact: true })).toBeDisabled(); expect(state.writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`the seven-column rules dashboard stays contained and usable in ${theme} mobile`, async ({ page, baseURL }) => {
  await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme); await page.emulateMedia({ colorScheme: theme }); await page.setViewportSize({ width: 390, height: 844 }); const state = await dashboardFixture(page, baseURL!); await page.goto("/instagram");
  const table = page.getByRole("region", { name: "Automation rules table", exact: true }); await expect(table.getByRole("columnheader")).toHaveCount(7); await table.focus(); await expect(table).toBeFocused(); expect(await table.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  const edit = table.getByRole("button", { name: "Edit Saved product enquiries", exact: true }); await edit.scrollIntoViewIfNeeded(); await expect(edit).toBeInViewport(); await expect(table.getByRole("switch", { name: "Enable Saved product enquiries", exact: true })).toBeEnabled(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await edit.click(); await expect(page.getByRole("heading", { name: "Edit rule", exact: true })).toBeVisible(); await expect(page.getByLabel("Rule name", { exact: true })).toHaveValue("Saved product enquiries"); await page.getByRole("button", { name: "Cancel", exact: true }).click(); await expect(table).toBeVisible(); expect(state.writes).toEqual([]);
  if (process.env.NEXAFLOW_INSTAGRAM_SCREENSHOTS) { const directory = process.env.NEXAFLOW_INSTAGRAM_SCREENSHOTS; await mkdir(directory, { recursive: true }); await table.evaluate(element => { element.scrollLeft = 0; }); await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" })); await page.screenshot({ path: `${directory}/comment-rules-${theme}-390.png`, fullPage: true, animations: "disabled" }); }
});
