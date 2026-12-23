import { expect, test } from "@playwright/test";

test("Social Publishing filters real post statuses and limits scheduling to supported connections", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const facebook = { id: "fb", platform: "FACEBOOK", handle: "@page", externalId: "1234", status: "CONNECTED", hasToken: true };
  const legacy = { id: "legacy", platform: "LINKEDIN", handle: "@old", externalId: "old-id", status: "CONNECTED", hasToken: true };
  const instagram = { id: "ig", platform: "INSTAGRAM", handle: "@photos", externalId: "4321", status: "CONNECTED", hasToken: true };
  const accounts = [facebook, legacy];
  const posts = [
    { id: "draft", captionPreview: "Facebook draft", mediaCount: 0, targetCount: 1, scheduledAt: null, status: "DRAFT",
      targets: [{ id: facebook.id, platform: facebook.platform }] },
    { id: "historical", captionPreview: "Historical campaign", mediaCount: 0, targetCount: 1, scheduledAt: null, status: "FAILED",
      targets: [{ id: legacy.id, platform: legacy.platform }] },
  ];
  const connectRequests: unknown[] = [];
  const scheduleRequests: unknown[] = [];
  const publishRequests: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "social-publishing-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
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
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", role: "BUSINESS_ADMIN", tenantId: "business", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/social/accounts") {
      if (request.method() === "POST") {
        connectRequests.push(request.postDataJSON());
        accounts.push(instagram);
        return success(instagram);
      }
      return success(accounts);
    }
    if (url.pathname === "/api/v1/social/posts") {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        scheduleRequests.push(body);
        const saved = { id: "new-post", captionPreview: body.caption, mediaCount: body.mediaUrls.length,
          targetCount: 1, scheduledAt: body.scheduledAt, status: "SCHEDULED",
          targets: [{ id: instagram.id, platform: instagram.platform }] };
        posts.unshift(saved);
        return success(saved);
      }
      return success(posts);
    }
    if (url.pathname === "/api/v1/social/posts/new-post/publish") {
      publishRequests.push(request.method());
      const post = posts.find(post => post.id === "new-post")!;
      if (publishRequests.length === 1) {
        post.status = "FAILED";
        return success({ status: post.status, results: [{ accountId: instagram.id, ok: false, outcomeUncertain: false }] });
      }
      post.status = "PUBLISHED";
      return success({ status: post.status, results: [{ accountId: instagram.id, ok: true, providerPostId: "fixture-receipt" }] });
    }
    return success(null);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/social");
  await expect(page.getByRole("heading", { name: "Social Publishing", exact: true })).toBeVisible();
  const postRegion = page.getByRole("region", { name: "Posts", exact: true });
  await postRegion.getByRole("group", { name: "Post view" }).getByRole("button", { name: "List", exact: true }).click();
  const postStatus = postRegion.getByRole("group", { name: "Post status" });
  await expect(postStatus.getByRole("button", { name: "Draft 1" })).toBeVisible();
  await expect(postStatus.getByRole("button", { name: "Failed 1" })).toBeVisible();
  await postRegion.getByRole("combobox", { name: "Channel", exact: true }).selectOption("LINKEDIN");
  await expect(postStatus.getByRole("button", { name: "Draft 0" })).toBeVisible();
  await postStatus.getByRole("button", { name: "Failed 1" }).click();
  await expect(postRegion.getByText("Historical campaign")).toBeVisible();
  await expect(postRegion.getByRole("button", { name: "Publish now" })).toHaveCount(0);
  await expect(postRegion.getByText("Facebook draft")).toHaveCount(0);
  await expect(page.getByRole("article").filter({ hasText: "@old" }).getByRole("button", { name: "Disconnect" })).toBeVisible();
  const composer = page.getByRole("region", { name: "Compose a post" });
  await expect(composer.getByRole("button", { name: /LinkedIn/ })).toHaveCount(0);

  await page.getByText("Advanced manual connection", { exact: true }).click();
  await page.getByRole("button", { name: "Connect account" }).click();
  const connection = page.getByRole("form", { name: "Publishing connection" });
  await expect(connection.getByRole("option")).toHaveText(["Facebook", "Instagram"]);
  await connection.getByRole("combobox", { name: "Platform", exact: true }).selectOption("INSTAGRAM");
  await connection.getByLabel("Account handle").fill(instagram.handle);
  await connection.getByLabel("Instagram account ID").fill(instagram.externalId);
  await connection.getByLabel("Access token").fill("fixture-token");
  await connection.getByRole("button", { name: "Save connection" }).click();
  await expect(composer.getByRole("button", { name: /Instagram/ })).toBeVisible();
  expect(connectRequests).toEqual([{ platform: "INSTAGRAM", handle: instagram.handle, externalId: instagram.externalId, accessToken: "fixture-token" }]);
  await composer.getByRole("button", { name: /Instagram/ }).click();
  await composer.getByLabel("Caption").fill("New photo schedule");
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T10:30");
  await expect(composer.getByLabel("Image URL")).toHaveAttribute("required", "");
  await composer.getByRole("button", { name: "Schedule post" }).click();
  expect(scheduleRequests).toEqual([]);
  await composer.getByLabel("Image URL").fill("https://example.test/photo.jpg");
  await composer.getByRole("button", { name: "Schedule post" }).click();
  await expect(composer.getByLabel("Caption")).toHaveValue("");
  expect(scheduleRequests).toEqual([{ caption: "New photo schedule", mediaUrls: ["https://example.test/photo.jpg"],
    targetAccountIds: [instagram.id], scheduledAt: expect.stringMatching(/^2099-12-/) }]);

  await postRegion.getByRole("group", { name: "Post view" }).getByRole("button", { name: "Schedule" }).click();
  await postRegion.getByRole("combobox", { name: "Channel", exact: true }).selectOption("INSTAGRAM");
  await postStatus.getByRole("button", { name: "Scheduled 1" }).click();
  await expect(postRegion.getByText("New photo schedule")).toBeVisible();
  await postRegion.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No account accepted this post." }))
    .toHaveText("No account accepted this post. Check your publishing accounts and try again.");
  await expect(page.getByText("Post published.", { exact: true })).toHaveCount(0);
  await postStatus.getByRole("button", { name: "Failed 1" }).click();
  await postRegion.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Post published." })).toBeVisible();
  await postStatus.getByRole("button", { name: "Published 1" }).click();
  await expect(postRegion.getByText("New photo schedule")).toBeVisible();
  await expect(postRegion.getByRole("button", { name: "Publish now" })).toHaveCount(0);
  expect(publishRequests).toEqual(["POST", "POST"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("image upload attaches the hosted URL and reuses it after a draft save failure", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const storedPath = "/api/v1/media/file/workspace/post-image.jpg";
  const instagram = { id: "ig", platform: "INSTAGRAM", handle: "@photos", externalId: "4321", status: "CONNECTED", hasToken: true };
  const uploads: string[] = [];
  const saves: Array<{ mediaUrls: string[] }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "social-upload-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    const respond = (data: unknown, status = 200) => route.fulfill({ headers, status, json: { success: status < 400, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/api/v1/auth/me") return respond({ user: { id: "owner", role: "BUSINESS_ADMIN", tenantId: "workspace", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/social/accounts") return respond([instagram]);
    if (url.pathname === "/api/v1/media/social-upload") {
      uploads.push(url.origin);
      expect(url.searchParams.get("fileName")).toBe("photo.png");
      expect(request.headers()["content-type"]).toBe("image/png");
      return respond({ url: storedPath, mimeType: "image/jpeg" }, 201);
    }
    if (url.pathname === "/api/v1/social/posts" && request.method() === "POST") {
      saves.push(request.postDataJSON());
      return respond(null, saves.length === 1 ? 503 : 201);
    }
    if (url.pathname === "/api/v1/social/posts") return respond([]);
    return respond(null, 404);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  await composer.getByRole("button", { name: "Instagram · @photos" }).click();
  await composer.getByRole("textbox", { name: "Caption" }).fill("Uploaded storefront photo");
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T10:30");
  const upload = composer.getByLabel("Upload image");
  await upload.setInputFiles({ name: "not-image.txt", mimeType: "text/plain", buffer: Buffer.from("test") });
  await expect(page.getByText("Choose a JPEG or PNG image up to 5 MB.", { exact: true })).toBeVisible();
  const image = { name: "photo.png", mimeType: "image/png", buffer: Buffer.from([137, 80, 78, 71]) };
  await upload.setInputFiles(image);
  await expect(composer.getByLabel("Image URL")).not.toHaveAttribute("required", "");
  await composer.getByRole("button", { name: "Remove image" }).click();
  await expect(composer.getByLabel("Image URL")).toHaveAttribute("required", "");
  await upload.setInputFiles(image);
  await expect(composer.getByText("photo.png", { exact: true })).toBeVisible();
  await composer.getByRole("button", { name: "Schedule post" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /failed|try again/i })).toBeVisible();
  await expect(composer.getByText("photo.png", { exact: true })).toBeVisible();
  await expect(composer.getByRole("textbox", { name: "Caption" })).toHaveValue("Uploaded storefront photo");
  await composer.getByRole("button", { name: "Schedule post" }).click();
  await expect(page.getByText("Post scheduled.", { exact: true })).toBeVisible();
  expect(uploads).toHaveLength(1);
  expect(saves.map(({ mediaUrls }) => mediaUrls)).toEqual([[`${uploads[0]}${storedPath}`], [`${uploads[0]}${storedPath}`]]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
