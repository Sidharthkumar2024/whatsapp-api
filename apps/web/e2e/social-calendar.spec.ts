import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "America/New_York", locale: "en-US" });

async function fixture(page: Page, baseURL: string, theme: "light" | "dark") {
  const origin = new URL(baseURL).origin;
  const accounts = [
    { id: "fb", platform: "FACEBOOK", handle: "@studio", externalId: "1234", status: "CONNECTED", hasToken: true },
    { id: "ig", platform: "INSTAGRAM", handle: "@photos", externalId: "4321", status: "CONNECTED", hasToken: true },
  ];
  const posts = [
    { id: "late", captionPreview: "Late October preview", scheduledAt: "2026-11-01T03:30:00.000Z", status: "SCHEDULED", mediaCount: 0, targetCount: 1, targets: [{ id: "fb", platform: "FACEBOOK" }] },
    { id: "winter", captionPreview: "November winter preview", scheduledAt: "2026-11-01T06:30:00.000Z", status: "PUBLISHED", mediaCount: 1, targetCount: 1, targets: [{ id: "ig", platform: "INSTAGRAM" }] },
    { id: "failed", captionPreview: "Failed saved post", scheduledAt: "2026-11-02T15:00:00.000Z", status: "FAILED", mediaCount: 0, targetCount: 1, targets: [{ id: "fb", platform: "FACEBOOK" }] },
    { id: "later", captionPreview: "December preview", scheduledAt: "2026-12-02T15:00:00.000Z", status: "SCHEDULED", mediaCount: 0, targetCount: 1, targets: [{ id: "fb", platform: "FACEBOOK" }] },
    { id: "draft", captionPreview: "Unscheduled draft remains", scheduledAt: null as string | null, status: "DRAFT", mediaCount: 0, targetCount: 1, targets: [{ id: "fb", platform: "FACEBOOK" }] },
  ];
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.clock.install({ time: new Date("2026-10-31T16:00:00.000Z") });
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "social-calendar-fixture"); localStorage.setItem("nx-theme", theme); }, theme);
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "business", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, features: { channelInstagram: true, channelMessenger: true } });
    if (path === "/api/v1/channel-availability") return ok({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    if (path === "/api/v1/social/accounts") return ok(accounts);
    if (path === "/api/v1/social/posts") {
      if (request.method() === "POST") {
        const body = request.postDataJSON() as Record<string, unknown>;
        writes.push({ path, body });
        const saved = { id: "saved", captionPreview: String(body.caption), scheduledAt: String(body.scheduledAt), status: "SCHEDULED", mediaCount: Array.isArray(body.mediaUrls) ? body.mediaUrls.length : 0, targetCount: 1, targets: [{ id: "fb", platform: "FACEBOOK" }] };
        posts.push(saved);
        return ok(saved);
      }
      return ok(posts);
    }
    if (request.method() !== "GET") writes.push({ path, body: {} });
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return writes;
}

for (const theme of ["light", "dark"] as const) {
  test(`30-day calendar groups saved instants across DST and date selection prepares the composer in ${theme}`, async ({ page, baseURL }) => {
    const writes = await fixture(page, baseURL!, theme);
    await page.setViewportSize({ width: theme === "dark" ? 390 : 1280, height: 900 });
    await page.goto("/social");
    const posts = page.getByRole("region", { name: "Posts", exact: true });
    const calendar = page.getByRole("region", { name: "30-day publishing calendar", exact: true });
    await posts.getByRole("button", { name: "Calendar", exact: true }).click();
    await expect(posts.getByRole("button", { name: "Calendar", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(calendar).toContainText("Oct 31, 2026 – Nov 29, 2026 · 3 saved posts");
    await expect(calendar).toContainText("America/New_York (your browser)");
    const dates = calendar.getByRole("grid", { name: "30-day publishing dates" });
    await expect(dates.getByRole("button", { name: /^Compose post for / })).toHaveCount(30);
    await dates.getByRole("button", { name: "View 1 post on Saturday, October 31, 2026", exact: true }).click();
    const october = calendar.getByRole("region", { name: "Saved posts on Saturday, October 31, 2026", exact: true });
    await expect(october).toContainText("Late October preview");
    await expect(october).toContainText("11:30 PM EDT");
    await expect(october).not.toContainText("November winter preview");
    await dates.getByRole("button", { name: "View 1 post on Sunday, November 1, 2026", exact: true }).click();
    const november = calendar.getByRole("region", { name: "Saved posts on Sunday, November 1, 2026", exact: true });
    await expect(november).toContainText("November winter preview");
    await expect(november).toContainText("1:30 AM EST");
    await expect(november).toContainText("Published");
    const composer = page.getByRole("region", { name: "Compose a post" });
    await composer.getByRole("textbox", { name: "Caption", exact: true }).fill("Calendar draft stays intact");
    await composer.getByRole("button", { name: "Facebook · @studio", exact: true }).click();
    const monday = dates.getByRole("button", { name: "Compose post for Monday, November 2, 2026", exact: true });
    await monday.focus();
    await monday.press("ArrowRight");
    const tuesday = dates.getByRole("button", { name: "Compose post for Tuesday, November 3, 2026", exact: true });
    await expect(tuesday).toBeFocused();
    await tuesday.press("ArrowLeft");
    await expect(monday).toBeFocused();
    await monday.press("Enter");
    await expect(composer.getByLabel("Schedule for", { exact: true })).toBeFocused();
    await expect(composer.getByLabel("Schedule for", { exact: true })).toHaveValue("2026-11-02T09:00");
    await expect(composer.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Calendar draft stays intact");
    await expect(composer.getByRole("button", { name: "Facebook · @studio", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(writes).toEqual([]);
    await composer.getByRole("button", { name: "Schedule post", exact: true }).click();
    await expect(page.getByText("Post scheduled.", { exact: true })).toBeVisible();
    expect(writes).toEqual([{ path: "/api/v1/social/posts", body: { caption: "Calendar draft stays intact", targetAccountIds: ["fb"], scheduledAt: "2026-11-02T14:00:00.000Z" } }]);
    await calendar.getByRole("button", { name: "Next 30 days", exact: true }).click();
    await expect(calendar).toContainText("Nov 30, 2026 – Dec 29, 2026 · 1 saved post");
    await expect(calendar.getByText("December preview", { exact: true })).toBeVisible();
    await calendar.getByRole("button", { name: "Previous 30 days", exact: true }).click();
    await expect(dates.getByRole("button", { name: /^Compose post for / })).toHaveCount(30);
    await calendar.getByLabel("Calendar starts on", { exact: true }).fill("2027-01-01");
    await expect(calendar).toContainText("Jan 1, 2027 – Jan 30, 2027 · 0 saved posts");
    await calendar.getByRole("button", { name: "Today", exact: true }).click();
    await expect(calendar.getByLabel("Calendar starts on", { exact: true })).toHaveValue("2026-10-31");
    await posts.getByRole("group", { name: "Post status" }).getByRole("button", { name: "Failed 1", exact: true }).click();
    await expect(calendar).toContainText("1 saved post");
    await expect(calendar.getByText("Late October preview", { exact: true })).toHaveCount(0);
    await posts.getByRole("group", { name: "Post status" }).getByRole("button", { name: "All posts 4", exact: true }).click();
    await posts.getByRole("group", { name: "Post view" }).getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(posts.getByText("December preview", { exact: true })).toBeVisible();
    await posts.getByRole("group", { name: "Post view" }).getByRole("button", { name: "List", exact: true }).click();
    await expect(posts.getByText("Unscheduled draft remains", { exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("selected platform caption hints preserve long drafts and block an oversized Instagram schedule", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, "light");
  await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  const caption = composer.getByRole("textbox", { name: "Caption", exact: true });
  await caption.fill("a".repeat(2201));
  await composer.getByRole("button", { name: "Facebook · @studio", exact: true }).click();
  await expect(composer.getByText("2,201 / 63,206 characters · Facebook limit.", { exact: true })).toBeVisible();
  await composer.getByRole("button", { name: "Instagram · @photos", exact: true }).click();
  await expect(caption).toHaveValue("a".repeat(2201));
  await expect(composer.getByText(/2,201 \/ 2,200 characters · Instagram limit/)).toBeVisible();
  await expect(composer.getByText(/Your draft text is kept/)).toBeVisible();
  await composer.getByLabel("Image URL", { exact: true }).fill("https://example.test/photo.jpg");
  await composer.getByLabel("Schedule for", { exact: true }).fill("2026-11-02T09:00");
  await composer.getByRole("button", { name: "Schedule post", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Shorten the Instagram caption" })).toBeVisible();
  expect(writes).toEqual([]);
  await composer.getByRole("button", { name: "Clear schedule", exact: true }).click();
  await expect(composer.getByLabel("Schedule for", { exact: true })).toHaveValue("");
  await expect(composer.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
});
