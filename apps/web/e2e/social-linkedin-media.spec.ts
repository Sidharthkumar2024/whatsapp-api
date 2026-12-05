import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const screenshots = process.env.NEXAFLOW_SOCIAL_MEDIA_SCREENSHOTS;

const filename = "21fa5123-abcd-4123-abcd-123456789012";
async function fixture(page: Page, baseURL: string, foreignUpload = false) {
  const origin = new URL(baseURL).origin;
  const writes: Record<string, any>[] = [], uploads: string[] = [], privateReads: string[] = [];
  const account = { id: "li", platform: "LINKEDIN", handle: "Our member", externalId: "urn:li:person:abc", status: "CONNECTED", hasToken: true };
  const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: "green" } }).jpeg().toBuffer();
  let post: Record<string, any> | null = null;
  await page.addInitScript(() => localStorage.setItem("nx_access", "linkedin-media-fixture"));
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "business", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/social/accounts") return success([account]);
    if (/\/social\/(linkedin|youtube)\/oauth\/enabled$/.test(url.pathname)) return success({ enabled: true });
    if (/\/media\/social-(video-)?upload$/.test(url.pathname)) {
      uploads.push(url.search);
      const video = url.pathname.includes("video");
      return success({ url: `nexaflow-social://${foreignUpload ? "foreign" : "business"}/${filename}.${video ? "mp4" : "jpg"}`, mimeType: video ? "video/mp4" : "image/jpeg" });
    }
    if (url.pathname.startsWith("/api/v1/media/social-private/")) {
      privateReads.push(request.headers()["authorization"] ?? "");
      return route.fulfill({ headers: { ...headers, "Cache-Control": "private, no-store" }, contentType: "image/jpeg", body: jpeg });
    }
    if (url.pathname === "/api/v1/social/posts") {
      if (request.method() === "POST") {
        const body = request.postDataJSON(); writes.push(body);
        post = { ...body, id: "saved", captionPreview: body.caption, status: body.scheduledAt ? "SCHEDULED" : "DRAFT", format: body.format ?? "FEED",
          mediaCount: body.mediaUrls?.length ?? 0, mediaPreviewUrl: body.format === "VIDEO" ? null : body.mediaUrls?.[0],
          targetCount: 1, targets: [account], editable: true, updatedAt: "2026-12-04T10:00:00Z" };
        return success(post);
      }
      return success(post ? [post] : []);
    }
    if (url.pathname === "/api/v1/social/posts/saved/publish") { post = { ...post, status: "PROCESSING", editable: false }; return success({ status: "PROCESSING", results: [{ ok: false }] }); }
    if (url.pathname === "/api/v1/social/posts/saved") return success(post);
    return success(null);
  });
  return { writes, uploads, privateReads, jpeg };
}

test("LinkedIn photo upload saves the title and reloads an authenticated private preview", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  await composer.getByRole("button", { name: "LinkedIn · Our member" }).click();
  await expect(composer.getByRole("button", { name: "Text or photo" })).toHaveAttribute("aria-pressed", "true");
  await expect(composer.getByLabel("Image URL")).toHaveCount(0);
  await composer.getByLabel("Upload image").setInputFiles({ name: "team.jpg", mimeType: "image/jpeg", buffer: f.jpeg });
  await composer.getByLabel("Media title (optional)").fill("Meet our team");
  await composer.getByLabel("Caption", { exact: true }).fill("Behind the scenes.");
  if (screenshots) { await mkdir(screenshots, { recursive: true }); await composer.screenshot({ path: `${screenshots}/linkedin-photo-composer.png`, animations: "disabled", style: "header { visibility: hidden !important; }" }); }
  await composer.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
  expect(f.uploads).toEqual([expect.stringContaining("target=linkedin")]);
  expect(f.writes).toEqual([{ title: "Meet our team", caption: "Behind the scenes.", mediaUrls: [`nexaflow-social://business/${filename}.jpg`], targetAccountIds: ["li"], scheduledAt: null }]);
  await page.reload();
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "Grid", exact: true }).click();
  const image = posts.getByRole("img", { name: "Post attachment" });
  await expect(image).toBeVisible(); await expect(image).toHaveAttribute("src", /^blob:/);
  expect(f.privateReads.every(value => value === "Bearer linkedin-media-fixture")).toBe(true);
});

test("LinkedIn video uses private MP4, schedule and processing without a Reel option", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  await composer.getByRole("button", { name: "LinkedIn · Our member" }).click();
  await composer.getByRole("button", { name: "Video", exact: true }).click();
  await expect(composer.getByRole("button", { name: /Reel/ })).toHaveCount(0);
  const video = Buffer.alloc(80_000); video.write("ftyp", 4);
  await composer.getByLabel("Upload video").setInputFiles({ name: "team.mp4", mimeType: "video/mp4", buffer: video });
  await composer.getByLabel("Media title (optional)").fill("Our update");
  await composer.getByLabel("Caption", { exact: true }).fill("A short update.");
  await composer.getByLabel("Schedule for", { exact: true }).fill("2099-12-25T12:30");
  if (screenshots) { await mkdir(screenshots, { recursive: true }); await composer.screenshot({ path: `${screenshots}/linkedin-video-composer.png`, animations: "disabled", style: "header { visibility: hidden !important; }" }); }
  await composer.getByRole("button", { name: "Schedule post", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Post scheduled." })).toBeVisible();
  expect(f.uploads).toEqual([expect.stringContaining("target=linkedin")]);
  expect(f.writes[0]).toMatchObject({ format: "VIDEO", mediaUrls: [`nexaflow-social://business/${filename}.mp4`], title: "Our update", targetAccountIds: ["li"] });
  const posts = page.getByRole("region", { name: "Posts", exact: true });
  await posts.getByRole("button", { name: "List", exact: true }).click();
  await posts.getByRole("button", { name: "Publish now", exact: true }).click();
  await expect(posts.getByText("Processing", { exact: true })).toBeVisible();
  await expect(posts.getByRole("button", { name: "Publish now", exact: true })).toHaveCount(0);
});

test("a foreign upload reference cannot save or publish a LinkedIn post", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, true); await page.goto("/social");
  const composer = page.getByRole("region", { name: "Compose a post" });
  await composer.getByRole("button", { name: "LinkedIn · Our member" }).click();
  await composer.getByLabel("Upload image").setInputFiles({ name: "team.jpg", mimeType: "image/jpeg", buffer: f.jpeg });
  await composer.getByLabel("Caption", { exact: true }).fill("Our picture.");
  await composer.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Media storage did not confirm a private workspace upload." })).toBeVisible();
  expect(f.writes).toEqual([]);
  await expect(composer.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue("Our picture.");
});
