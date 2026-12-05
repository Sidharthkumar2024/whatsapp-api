import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFacebookFeedBody, publishToFacebook } from "./socialFacebook";

afterEach(() => vi.unstubAllGlobals());

describe("buildFacebookFeedBody", () => {
  it("uses the caption as the message", () => {
    expect(buildFacebookFeedBody({ caption: "Hello world", mediaUrls: [] })).toEqual({
      message: "Hello world",
    });
  });
  it("attaches the first http(s) media url as a link", () => {
    expect(
      buildFacebookFeedBody({ caption: "See this", mediaUrls: ["not-a-url", "https://x.com/p"] }),
    ).toEqual({ message: "See this", link: "https://x.com/p" });
  });
  it("ignores non-url media", () => {
    expect(buildFacebookFeedBody({ caption: "Hi", mediaUrls: ["media-id-123"] })).toEqual({
      message: "Hi",
    });
  });
});

describe("publishToFacebook", () => {
  const page = { id: "account", platform: "FACEBOOK", handle: "studio", hasToken: true, token: "fixture", externalId: "page" };

  it("publishes the hosted upload as a Page photo and keeps general links in the feed", async () => {
    const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ id: "meta-post" })));
    vi.stubGlobal("fetch", request);
    const imageUrl = "https://media.example.test/api/v1/media/file/tenant-a/photo.jpg";
    const linkUrl = "https://www.example.test/announcement";
    await expect(publishToFacebook(page, { caption: "Photo caption", mediaUrls: [imageUrl] })).resolves.toMatchObject({ ok: true });
    await expect(publishToFacebook(page, { caption: "Announcement", mediaUrls: [linkUrl] })).resolves.toMatchObject({ ok: true });
    const [[photoRoute, photo], [feedRoute, feed]] = request.mock.calls;
    expect(photoRoute).toMatch(/\/page\/photos$/);
    expect(Object.fromEntries(new URLSearchParams(photo.body))).toEqual({ access_token: "fixture", caption: "Photo caption", url: imageUrl });
    expect(feedRoute).toMatch(/\/page\/feed$/);
    expect(Object.fromEntries(new URLSearchParams(feed.body))).toEqual({ access_token: "fixture", message: "Announcement", link: linkUrl });
  });

  it.each([
    ["/feed", []],
    ["/photos", ["https://media.example.test/photo.jpg"]],
  ])("preserves the exact location ID on the %s request", async (route, mediaUrls) => {
    const request = vi.fn().mockResolvedValue(Response.json({ id: "photo-id", post_id: "post-id" }));
    vi.stubGlobal("fetch", request);
    await expect(publishToFacebook(page, {
      caption: "New location",
      mediaUrls,
      locationId: "9007199254740993",
    })).resolves.toEqual({ accountId: "account", ok: true, providerPostId: "post-id" });
    const [[url, options]] = request.mock.calls;
    expect(url).toMatch(new RegExp(`${route}$`));
    expect(new URLSearchParams(options.body).get("place")).toBe("9007199254740993");
  });

  it("distinguishes a Graph rejection from a missing publish receipt or lost response", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { message: "Invalid place" } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({}))
      .mockRejectedValueOnce(new Error("Connection reset"));
    vi.stubGlobal("fetch", request);
    const post = { caption: "Post", mediaUrls: [] };
    await expect(publishToFacebook(page, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    await expect(publishToFacebook(page, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    await expect(publishToFacebook(page, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
  });

  it("publishes a hosted video with its title and caption and keeps the returned Video ID", async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ id: "video-id" }));
    vi.stubGlobal("fetch", request);
    const videoUrl = "https://media.example.test/publishing/demo.mp4";
    await expect(publishToFacebook(page, {
      format: "VIDEO", caption: "A tour", title: "Open for business", mediaUrls: [videoUrl], locationId: "12345",
    })).resolves.toEqual({ accountId: "account", ok: true, providerPostId: "video-id" });
    expect(request).toHaveBeenCalledOnce();
    const [[url, options]] = request.mock.calls;
    expect(url).toMatch(/\/page\/videos$/);
    expect(options.method).toBe("POST");
    expect(Object.fromEntries(options.body)).toEqual({ access_token: "fixture", file_url: videoUrl,
      description: "A tour", title: "Open for business", published: "true" });
  });

  it("rejects unsupported Reel and missing-video requests before calling Meta", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(publishToFacebook(page, { format: "REEL", caption: "A Reel", mediaUrls: ["https://media.example.test/demo.mp4"] })).resolves.toMatchObject({ ok: false });
    await expect(publishToFacebook(page, { format: "VIDEO", caption: "Missing video", mediaUrls: [] })).resolves.toMatchObject({ ok: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("classifies video permission rejections and ambiguous publish responses separately", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { message: "Permission denied" } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: { message: "Internal error" } }, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ success: true }));
    vi.stubGlobal("fetch", request);
    const post = { format: "VIDEO" as const, caption: "A video", mediaUrls: ["https://media.example.test/demo.mp4"] };
    await expect(publishToFacebook(page, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    await expect(publishToFacebook(page, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    await expect(publishToFacebook(page, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    expect(request).toHaveBeenCalledTimes(3);
  });
});
