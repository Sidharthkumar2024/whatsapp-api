import { expect, test } from "@playwright/test";

const guides = [
  { id: "sms-marketing", title: "Prepare and schedule SMS marketing", destination: "/sms", shortcut: "Open SMS marketing", boundary: "SENT means gateway acceptance" },
  { id: "email-marketing", title: "Design and schedule an email campaign", destination: "/email-marketing", shortcut: "Open Email marketing", boundary: "Missing setup keeps campaign drafts available" },
  { id: "instagram-dm-chatbots", title: "Build an Instagram DM chatbot", destination: "/instagram/chatbots", shortcut: "Open Instagram chatbots", boundary: "Legacy saved DM-rule records are read-only history" },
  { id: "social-publishing", title: "Create and schedule a social post", destination: "/social", shortcut: "Open Social Publishing", boundary: "Telegram post scheduling" },
  { id: "youtube-publishing", title: "Publish or schedule YouTube videos and Shorts", destination: "/youtube?tab=publishing", shortcut: "Open Videos & Shorts", boundary: "YouTube determines classification" },
  { id: "youtube-comment-replies", title: "Set up YouTube public comment replies", destination: "/social/comment-replies", shortcut: "Open YouTube comments", boundary: "YOUTUBE_COMMENT_REPLIES_ENABLED" },
  { id: "youtube-live-chat", title: "Set up a YouTube live-chat chatbot", destination: "/youtube?tab=live", shortcut: "Open Live chat chatbot", boundary: "YOUTUBE_LIVE_CHAT_ENABLED" },
  { id: "meta-whatsapp-connect", title: "Connect WhatsApp Business from Home", destination: "/dashboard", shortcut: "Open Home", boundary: "No Nexadly shared credit line is attached" },
] as const;

test("Learn search separates three YouTube workflows and finds Instagram DMs independently of comments", async ({ page }) => {
  await page.goto("/learn/search");
  const search = page.getByRole("searchbox", { name: "Search guides and API docs" });
  const results = page.getByRole("region", { name: "Search results" });
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption("youtube");
  await page.getByRole("checkbox", { name: "Tutorials only", exact: true }).check();
  await search.fill("youtube");
  for (const guide of guides.filter(guide => guide.id.startsWith("youtube-"))) await expect(results.getByText(guide.title, { exact: true })).toBeVisible();
  await expect(results.getByText(guides[2].title, { exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption("automation");
  await search.fill("direct message");
  await results.getByText(guides[2].title, { exact: true }).click();
  await expect(results.getByRole("link", { name: "Open Instagram chatbots", exact: true })).toHaveAttribute("href", /\/instagram\/chatbots$/);
  await results.getByRole("link", { name: "Open step-by-step guide", exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/guide\/instagram-dm-chatbots$/);
  await expect(page.getByRole("region", { name: "Feature availability" })).toContainText("Team Leads do not gain visual-flow editor access");
});

test("all new public channel articles explain prerequisites and link to canonical workspace controls without reads or writes", async ({ page }) => {
  const protectedReads: string[] = [], effects: string[] = [];
  page.on("request", request => { const path = new URL(request.url()).pathname; if (path.startsWith("/api/v1/")) protectedReads.push(path); if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) effects.push(`${request.method()} ${path}`); });
  for (const guide of guides) {
    await page.goto(`/learn/guide/${guide.id}`);
    await expect(page.getByRole("heading", { name: guide.title, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Before you start", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Feature availability" })).toContainText(guide.boundary);
    const href = await page.getByRole("link", { name: guide.shortcut, exact: true }).getAttribute("href");
    expect(href).toBeTruthy(); const destination = new URL(href!, page.url()); expect(destination.pathname + destination.search).toBe(guide.destination);
  }
  expect(protectedReads).toEqual([]); expect(effects).toEqual([]);
});

test("public developer setup describes the API-key boundary and keeps the real idempotent webhook example", async ({ page }) => {
  const effects: string[] = [];
  page.on("request", request => { if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) effects.push(request.url()); });
  await page.goto("/docs");
  const workflows = page.locator("#channel-workflows");
  for (const guide of guides) await expect(workflows.locator(`a[href="/learn/guide/${guide.id}"]`)).toHaveCount(1);
  const scope = page.getByRole("region", { name: "Choose the right API and setup workflow.", exact: true });
  await expect(scope).toContainText("/api/public/v1");
  await expect(scope).toContainText("Internal /api/v1 routes are not workspace-key public APIs");
  await expect(scope).toContainText("off by default");
  await expect(scope).toContainText("A key scoped to one WhatsApp number cannot call workspace automation endpoints");
  await expect(page.locator("#meta-connections")).toContainText("A connection save does not register the phone, add a card or prove live delivery");
  await expect(page.locator("#meta-connections")).toContainText("Publishing does not configure Instagram DM or Messenger");
  await expect(page.locator("#youtube-authorization")).toContainText("External Testing");
  const webhook = page.locator("#incoming-webhook");
  await expect(webhook).toContainText("/api/public/v1/flows/webhook");
  await expect(webhook).toContainText('"eventId": "booking-101"');
  await expect(webhook).toContainText('"triggerName": "new_booking"');
  await expect(webhook).toContainText("original data.runId");
  await expect(webhook).toContainText("reuse the same event ID");
  await expect(webhook).toContainText("publish and activate");
  expect(effects).toEqual([]);
});

test("API reference exposes channel setup without presenting dashboard routes as public endpoints", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin, effects: string[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "local-docs-reference-test"));
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") effects.push(path);
    if (path === "/api/v1/auth/me") return route.fulfill({ headers, json: { success: true, data: { user: { id: "docs-owner", tenantId: "docs-workspace", role: "BUSINESS_ADMIN", name: "Docs reviewer", email: "docs@example.test" } } } });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside documentation fixture." } } });
  });
  await page.goto("/api-docs");
  await expect(page.getByRole("navigation", { name: "API reference resources" }).getByRole("link", { name: "Channel workflow guides", exact: true })).toHaveAttribute("href", "/docs#channel-workflows");
  await expect(page.getByRole("navigation", { name: "API reference resources" }).getByRole("link", { name: "Meta connection setup", exact: true })).toHaveAttribute("href", "/docs#meta-connections");
  await expect(page.getByRole("navigation", { name: "API reference resources" }).getByRole("link", { name: "YouTube authorization", exact: true })).toHaveAttribute("href", "/docs#youtube-authorization");
  await expect(page.getByText(/Internal \/api\/v1 routes are not public API-key operations/)).toBeVisible();
  await expect(page.getByText("/sms/schedules", { exact: true })).toHaveCount(0);
  await expect(page.getByText("/youtube/live-chat", { exact: true })).toHaveCount(0);
  expect(effects).toEqual([]);
});

for (const theme of ["light", "dark"]) test(`channel walkthroughs keep mobile navigation and content contained in ${theme}`, async ({ page }) => {
  await page.addInitScript(theme => localStorage.setItem("nx-theme", theme), theme);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn/guide/youtube-live-chat");
  await page.locator("summary").filter({ hasText: "On this page" }).click();
  const next = page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Step 4", exact: true });
  await next.focus(); await expect(next).toBeFocused(); await next.press("Enter");
  await expect(page).toHaveURL(/#step-4$/);
  await expect(page.locator("#step-4")).toContainText("two minutes");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath(`learn-youtube-live-${theme}.png`), animations: "disabled" });
  await page.goto("/docs#automation-api-scope");
  await expect(page.getByRole("heading", { name: "Choose the right API and setup workflow.", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
