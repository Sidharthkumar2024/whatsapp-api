import { expect, test } from "@playwright/test";

test("saves and reloads a numeric location alongside the caption", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const facebook = { id: "fb", platform: "FACEBOOK", handle: "@page", externalId: "1234", status: "CONNECTED", hasToken: true };
  const draftsAndSchedules: Array<{ id: string; locationId: string; scheduledAt: string | null }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "social-location-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const respond = (data: unknown, status = 200) => route.fulfill({ headers, status, json: { success: status < 400, data } });
    if (url.pathname === "/api/v1/auth/me") return respond({ user: { id: "owner", role: "BUSINESS_ADMIN", tenantId: "workspace", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/social/accounts") return respond([facebook]);
    if (url.pathname === "/api/v1/social/posts") {
      if (request.method() !== "POST") return respond(draftsAndSchedules);
      const { caption, locationId, scheduledAt = null, targetAccountIds } = request.postDataJSON();
      const saved = {
        id: `post-${draftsAndSchedules.length + 1}`, captionPreview: caption, locationId, mediaCount: 0,
        targetCount: targetAccountIds.length, scheduledAt, status: scheduledAt ? "SCHEDULED" : "DRAFT",
        targets: targetAccountIds.map((id: string) => ({ id, platform: facebook.platform })),
      };
      draftsAndSchedules.unshift(saved);
      return respond(saved, 201);
    }
    return respond(null, 404);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  const caption = composer.getByRole("textbox", { name: "Caption" });
  const location = composer.getByRole("textbox", { name: "Location (optional)" });
  await expect(location).toHaveAttribute("inputmode", "numeric");
  await caption.fill("New storefront draft");
  await location.fill("New Delhi");
  await composer.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter a numeric Meta Place Page ID for the location." })).toBeVisible();
  expect(draftsAndSchedules).toHaveLength(0);

  await location.fill("9007199254740993");
  await composer.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.", { exact: true })).toBeVisible();
  await expect(location).toHaveValue("");

  await composer.getByRole("button", { name: "Facebook · @page" }).click();
  await caption.fill("Store opening announcement");
  await location.fill("9007199254740995");
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T10:30");
  await composer.getByRole("button", { name: "Schedule post" }).click();
  await expect(page.getByText("Post scheduled.", { exact: true })).toBeVisible();
  expect(draftsAndSchedules).toMatchObject([
    { id: "post-2", locationId: "9007199254740995", scheduledAt: expect.stringMatching(/^2099-12-/) },
    { id: "post-1", locationId: "9007199254740993", scheduledAt: null },
  ]);

  await page.reload();
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "List", exact: true }).click();
  await expect(posts.getByText("Location ID 9007199254740993", { exact: true })).toBeVisible();
  await expect(posts.getByText("Location ID 9007199254740995", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
