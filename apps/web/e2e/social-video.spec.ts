import { expect, test } from "@playwright/test";

test("video drafts and schedules use MP4 media and show a pending Meta publish", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const hostedPath = "/api/v1/media/file/workspace/post-video.mp4";
  const facebook = { id: "fb", platform: "FACEBOOK", handle: "Store", externalId: "10001", status: "CONNECTED", hasToken: true };
  const instagram = { id: "ig", platform: "INSTAGRAM", handle: "@store", externalId: "20001", status: "CONNECTED", hasToken: true };
  const writes: Array<Record<string, unknown>> = [];
  const uploads: Array<string | undefined> = [];
  const stored: Array<{ id: string; title: unknown; format: unknown; status: string; captionPreview: unknown; targetCount: number; targets: Array<{ id: string; platform: string }>; mediaCount: number; scheduledAt: unknown }> = [];
  let failedSchedule = false;

  await page.addInitScript(() => localStorage.setItem("nx_access", "social-video-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", role: "BUSINESS_ADMIN", tenantId: "business", name: "Owner", email: "owner@example.test" } });
      case "/api/v1/social/accounts":
        return success([facebook, instagram]);
      case "/api/v1/media/social-video-upload":
        uploads.push(request.headers()["content-type"]);
        return success({ url: `https://media.example.test${hostedPath}`, mimeType: "video/mp4" });
      case "/api/v1/social/posts": {
        if (request.method() === "GET") return success(stored);
        const body = request.postDataJSON();
        writes.push(body);
        if (body.scheduledAt && !failedSchedule) {
          failedSchedule = true;
          return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Save temporarily unavailable." } } });
        }
        const targets = [facebook, instagram].filter(account => body.targetAccountIds.includes(account.id));
        const post = { id: body.scheduledAt ? "schedule" : "draft", title: body.title, format: body.format,
          status: body.scheduledAt ? "SCHEDULED" : "DRAFT", captionPreview: body.caption, targetCount: targets.length, targets,
          mediaCount: body.mediaUrls?.length ?? 0, scheduledAt: body.scheduledAt };
        stored.unshift(post);
        return success(post);
      }
      case "/api/v1/social/posts/schedule/publish":
        stored.find(post => post.id === "schedule")!.status = "PROCESSING";
        return success({ status: "PROCESSING", results: [] });
      default:
        return success(null);
    }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "List", exact: true }).click();
  const video = composer.getByRole("button", { name: "Video", exact: true });
  const title = composer.getByLabel("Post title (optional)");
  const caption = composer.getByRole("textbox", { name: "Caption", exact: true });
  await composer.getByLabel("Location (optional)").fill("10001");
  await video.click();
  await expect(video).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByLabel("Location (optional)")).toHaveCount(0);
  await title.fill("Store tour draft");
  await caption.fill("Draft caption");
  await composer.getByRole("button", { name: "Facebook · Store" }).click();
  await composer.getByRole("button", { name: "Save draft" }).click();
  const draft = posts.getByRole("listitem").filter({ hasText: "Store tour draft" });
  await expect(draft.getByText("Store tour draft")).toBeVisible();
  await expect(draft.getByRole("button", { name: "Publish now" })).toHaveCount(0);
  expect(writes[0]).toEqual({ title: "Store tour draft", caption: "Draft caption", format: "VIDEO", targetAccountIds: ["fb"], scheduledAt: null });

  await title.fill("Store tour schedule");
  await caption.fill("Scheduled caption");
  await composer.getByRole("button", { name: "Facebook · Store" }).click();
  await composer.getByRole("button", { name: "Instagram · @store" }).click();
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T10:30");
  const schedule = composer.getByRole("button", { name: "Schedule post" });
  await schedule.click();
  await expect(page.getByRole("alert").filter({ hasText: /Add an MP4 video/ })).toBeVisible();
  await composer.getByLabel("Video URL").fill("https://media.example.test/image.jpg");
  await schedule.click();
  await expect(page.getByRole("alert").filter({ hasText: /Enter a public HTTPS URL ending in/ })).toBeVisible();
  expect(writes).toHaveLength(1);
  await composer.getByLabel("Upload video").setInputFiles({ name: "tour.mp4", mimeType: "video/mp4", buffer: Buffer.from("fixture MP4") });
  await expect(composer.getByLabel("Video preview")).toBeVisible();
  await schedule.click();
  await expect(page.getByRole("alert").filter({ hasText: "Save temporarily unavailable." })).toBeVisible();
  await expect(title).toHaveValue("Store tour schedule");
  await schedule.click();
  const scheduled = posts.getByRole("listitem").filter({ hasText: "Store tour schedule" });
  await expect(scheduled.getByText("Scheduled", { exact: true })).toBeVisible();
  expect(writes.slice(1)).toEqual(Array(2).fill({ title: "Store tour schedule", caption: "Scheduled caption", format: "VIDEO",
    targetAccountIds: ["fb", "ig"], mediaUrls: [`https://media.example.test${hostedPath}`], scheduledAt: expect.stringMatching(/^2099-12-/) }));
  expect(uploads).toEqual(["video/mp4"]);

  await scheduled.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Meta is processing the video/ })).toBeVisible();
  await expect(scheduled.getByText("Processing", { exact: true })).toBeVisible();
  await expect(scheduled.getByRole("button", { name: "Publish now" })).toHaveCount(0);
  await expect(scheduled.getByRole("button", { name: "Delete" })).toBeDisabled();
  await posts.getByRole("searchbox", { name: "Search title or caption" }).fill("Store tour schedule");
  await expect(draft).toHaveCount(0);
  await expect(scheduled).toBeVisible();
});

test("OAuth publishers expose only their supported destination and composer fields", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const hostedUrl = "nexaflow-youtube://business/383cefcb-5ba3-47a8-ac5c-5e82f71ee782.mp4";
  const writes: unknown[] = [];
  const uploads: string[] = [];
  const oauthStarts: string[] = [];
  let enabled = false;
  let youtubeStatus: "SCHEDULED" | "PUBLISHED" | null = null;
  const accounts = [
    { id: "fb", platform: "FACEBOOK", handle: "Store", externalId: "10001", status: "CONNECTED", hasToken: true },
    { id: "yt", platform: "YOUTUBE", handle: "Store Video", externalId: "UCabcdefghijklmnopqrstuv", status: "CONNECTED", hasToken: true },
    { id: "li", platform: "LINKEDIN", handle: "Store Profile", externalId: "urn:li:person:abc", status: "CONNECTED", hasToken: true },
  ];
  await page.addInitScript(() => localStorage.setItem("nx_access", "social-youtube-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "owner", role: "BUSINESS_ADMIN", tenantId: "business", name: "Owner", email: "owner@example.test" } });
      case "/api/v1/social/accounts":
        return success(accounts);
      case "/api/v1/social/youtube/oauth/enabled":
      case "/api/v1/social/linkedin/oauth/enabled":
        return success({ enabled });
      case "/api/v1/social/youtube/oauth/start":
        oauthStarts.push(request.method());
        return success({ authorizationUrl: "https://accounts.google.com.example.test/o/oauth2/v2/auth" });
      case "/api/v1/media/social-video-upload":
        uploads.push(url.search);
        return success({ url: hostedUrl, mimeType: "video/mp4" });
      case "/api/v1/social/posts":
        if (request.method() === "POST") {
          const body = request.postDataJSON();
          writes.push(body);
          if (body.targetAccountIds.includes("yt")) youtubeStatus = "SCHEDULED";
        }
        return success(youtubeStatus ? [{ id: "upload", title: "Store tour", captionPreview: "Meet the team.", format: "VIDEO",
          status: youtubeStatus, mediaCount: 1, targetCount: 1, targets: [accounts[1]], scheduledAt: "2099-12-25T12:30:00Z" }] : []);
      case "/api/v1/social/posts/upload/publish":
        youtubeStatus = "PUBLISHED";
        return success({ status: "PUBLISHED", results: [] });
      default:
        return success(null);
    }
  });

  await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  const youtube = composer.getByRole("button", { name: "YouTube · Store Video" });
  const linkedin = composer.getByRole("button", { name: "LinkedIn · Store Profile" });
  const connect = page.getByRole("button", { name: "Connect YouTube", exact: true });
  await expect(composer).toBeVisible();
  await expect(youtube).toHaveCount(0);
  await expect(linkedin).toHaveCount(0);
  await expect(connect).toBeDisabled();

  enabled = true;
  await page.goto("/social?youtube=connected");
  await expect(page.getByRole("status").filter({ hasText: "YouTube channel connected." })).toBeVisible();
  await page.getByRole("dialog", { name: "YouTube connected successfully" }).getByRole("button", { name: "Done" }).click();
  await connect.click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not open a verified Google sign-in page." })).toBeVisible();
  expect(oauthStarts).toEqual(["POST"]);

  const facebook = composer.getByRole("button", { name: "Facebook · Store" });
  await facebook.click();
  await youtube.click();
  await expect(facebook).toHaveAttribute("aria-pressed", "false");
  await expect(youtube).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByRole("button", { name: "Feed post" })).toBeDisabled();
  await expect(composer.getByRole("button", { name: "Video", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByLabel("Video URL")).toHaveCount(0);
  await expect(composer.getByLabel("Category")).toHaveValue("22");
  await composer.getByLabel("Video title").fill("Store tour");
  const description = composer.getByRole("textbox", { name: "Description" });
  await description.fill("é".repeat(2501));
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T12:30");
  const schedule = composer.getByRole("button", { name: "Schedule post" });
  await schedule.click();
  expect(writes).toHaveLength(0);
  await composer.getByLabel("Visibility").selectOption("unlisted");
  await composer.getByLabel("Made for kids?").selectOption("no");
  await composer.getByLabel("Category").selectOption("27");
  await schedule.click();
  await expect(page.getByRole("alert").filter({ hasText: /5,000 UTF-8 bytes/ })).toBeVisible();
  await description.fill("Meet the team.");
  await schedule.click();
  await expect(page.getByRole("alert").filter({ hasText: /Upload an MP4 to schedule a YouTube video/ })).toBeVisible();
  await composer.getByLabel("Upload video").setInputFiles({ name: "tour.mp4", mimeType: "video/mp4", buffer: Buffer.from("fixture MP4") });
  await expect(composer.getByLabel("Video preview")).toHaveAttribute("src", /^blob:/);
  await schedule.click();
  await expect(page.getByRole("status").filter({ hasText: "Post scheduled." })).toBeVisible();
  expect(uploads).toEqual([expect.stringContaining("target=youtube")]);
  expect(writes).toEqual([{ title: "Store tour", caption: "Meet the team.", format: "VIDEO", targetAccountIds: ["yt"],
    mediaUrls: [hostedUrl], scheduledAt: expect.stringMatching(/^2099-12-/),
    youtubeOptions: { privacyStatus: "unlisted", madeForKids: false, categoryId: "27" } }]);

  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "List", exact: true }).click();
  const uploaded = posts.getByRole("listitem").filter({ hasText: "Store tour" });
  await uploaded.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Uploaded to YouTube. Check YouTube Studio for processing and visibility." })).toBeVisible();
  await expect(uploaded.getByText("Uploaded", { exact: true })).toBeVisible();

  await expect(page.getByRole("button", { name: "Connect LinkedIn", exact: true })).toBeVisible();
  await facebook.click();
  await linkedin.click();
  await expect(facebook).toHaveAttribute("aria-pressed", "false");
  await expect(linkedin).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByRole("button", { name: "Video", exact: true })).toBeEnabled();
  await expect(composer.getByRole("button", { name: "Text or photo" })).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByLabel("Image URL")).toHaveCount(0);
  await expect(composer.getByLabel("Location (optional)")).toHaveCount(0);
  const caption = composer.getByRole("textbox", { name: "Caption", exact: true });
  await caption.fill("a".repeat(3001));
  const save = composer.getByRole("button", { name: "Save draft" });
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: /LinkedIn post to 3,000/ })).toBeVisible();
  await caption.fill("Meet the team on LinkedIn.");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
  expect(writes[1]).toEqual({ caption: "Meet the team on LinkedIn.", targetAccountIds: ["li"], scheduledAt: null });
});
