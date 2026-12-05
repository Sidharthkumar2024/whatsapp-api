import { afterEach, describe, expect, it, vi } from "vitest";
import { instagramMediaContainer, publishToInstagram } from "./socialInstagram";

afterEach(() => vi.unstubAllGlobals());

describe("instagramMediaContainer", () => {
  it("uses the first http(s) media url + caption", () => {
    expect(
      instagramMediaContainer({ caption: "hi", mediaUrls: ["x", "https://cdn/i.jpg"] }),
    ).toEqual({ imageUrl: "https://cdn/i.jpg", caption: "hi" });
  });
  it("returns null when there's no media URL (IG can't post text-only)", () => {
    expect(instagramMediaContainer({ caption: "hi", mediaUrls: [] })).toBeNull();
    expect(instagramMediaContainer({ caption: "hi", mediaUrls: ["not-a-url"] })).toBeNull();
  });
});

describe("publishToInstagram", () => {
  const account = { id: "account", platform: "INSTAGRAM", handle: "studio", hasToken: true, token: "fixture", externalId: "page" };
  const imageUrl = "https://media.example.test/photo.jpg";
  const post = { caption: "New location", mediaUrls: [imageUrl], locationId: "9007199254740993" };

  it("places the location on the container request and returns the final published ID", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "container" }))
      .mockResolvedValueOnce(Response.json({ id: "published" }));
    vi.stubGlobal("fetch", request);
    await expect(publishToInstagram(account, post)).resolves.toEqual({
      accountId: "account", ok: true, providerPostId: "published",
    });
    const [[containerRoute, container], [publishRoute, publish]] = request.mock.calls;
    expect(containerRoute).toMatch(/\/page\/media$/);
    expect(Object.fromEntries(new URLSearchParams(container.body))).toEqual({
      access_token: "fixture", image_url: imageUrl, caption: "New location", location_id: "9007199254740993",
    });
    expect(publishRoute).toMatch(/\/page\/media_publish$/);
    expect(Object.fromEntries(new URLSearchParams(publish.body))).toEqual({
      access_token: "fixture", creation_id: "container",
    });
  });

  it("keeps lost container responses retryable and treats a lost final receipt as uncertain", async () => {
    const request = vi.fn()
      .mockRejectedValueOnce(new Error("Connection reset during container creation"))
      .mockResolvedValueOnce(Response.json({ id: "container" }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ id: "container" }))
      .mockRejectedValueOnce(new Error("Connection reset during publish"))
      .mockResolvedValueOnce(Response.json({ id: "container" }))
      .mockResolvedValueOnce(Response.json({ error: { message: "Graph rejected the request" } }, { status: 400 }));
    vi.stubGlobal("fetch", request);
    await expect(publishToInstagram(account, post)).resolves.toEqual({
      accountId: "account", ok: false, error: "Connection reset during container creation",
    });
    expect(request).toHaveBeenCalledTimes(1);
    await expect(publishToInstagram(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    await expect(publishToInstagram(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    await expect(publishToInstagram(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
  });
});

describe("Instagram Reels", () => {
  const account = { id: "account", platform: "INSTAGRAM", handle: "studio", hasToken: true, token: "fixture", externalId: "page" };
  const post = { format: "REEL" as const, caption: "A reel", mediaUrls: ["https://media.example.test/demo.mp4"] };

  it("returns an unpublished container for deferred status checking", async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ id: "reel-container" }));
    vi.stubGlobal("fetch", request);
    await expect(publishToInstagram(account, post)).resolves.toEqual({
      accountId: "account", ok: false, pendingProviderId: "reel-container",
    });
    expect(request).toHaveBeenCalledOnce();
    const [[url, options]] = request.mock.calls;
    expect(url).toMatch(/\/page\/media$/);
    expect(Object.fromEntries(new URLSearchParams(options.body))).toEqual({
      media_type: "REELS", video_url: post.mediaUrls[0], caption: post.caption, access_token: "fixture",
    });
  });

  it("checks the same container until ready and reports only the published media ID", async () => {
    const request = vi.fn()
      .mockRejectedValueOnce(new Error("Temporary status lookup failure"))
      .mockResolvedValueOnce(Response.json({ status_code: "IN_PROGRESS" }))
      .mockResolvedValueOnce(Response.json({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(Response.json({ id: "published-reel" }));
    vi.stubGlobal("fetch", request);
    const pending = { ...post, pendingProviderId: "reel-container" };
    await expect(publishToInstagram(account, pending)).resolves.toEqual({ accountId: "account", ok: false, pendingProviderId: "reel-container" });
    await expect(publishToInstagram(account, pending)).resolves.toEqual({ accountId: "account", ok: false, pendingProviderId: "reel-container" });
    await expect(publishToInstagram(account, pending)).resolves.toEqual({ accountId: "account", ok: true, providerPostId: "published-reel" });
    expect(request).toHaveBeenCalledTimes(4);
    for (const [statusUrl, statusOptions] of request.mock.calls.slice(0, 3)) {
      expect(statusUrl).toMatch(/\/reel-container\?fields=status_code$/);
      expect(statusOptions.headers).toEqual({ Authorization: "Bearer fixture" });
    }
    const [publishUrl, publishOptions] = request.mock.calls[3];
    expect(publishUrl).toMatch(/\/page\/media_publish$/);
    expect(new URLSearchParams(publishOptions.body).get("creation_id")).toBe("reel-container");
  });

  it.each(["ERROR", "EXPIRED", "PUBLISHED"])("does not publish a container reporting %s", async (status_code) => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ status_code }));
    vi.stubGlobal("fetch", request);
    const result = await publishToInstagram(account, { ...post, pendingProviderId: "reel-container" });
    expect(result).toMatchObject({ ok: false });
    expect(result.pendingProviderId).toBeUndefined();
    expect(result.providerPostId).toBeUndefined();
    expect(result.outcomeUncertain).toBe(status_code === "PUBLISHED" ? true : undefined);
    expect(request).toHaveBeenCalledOnce();
  });

  it.each([
    ["missing ID", () => Response.json({})],
    ["server error", () => Response.json({ error: { message: "Internal error" } }, { status: 500 })],
    ["lost network response", () => Promise.reject(new Error("Connection reset"))],
  ])("blocks duplicate publishing after an ambiguous final write: %s", async (_case, reply) => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ status_code: "FINISHED" })).mockImplementationOnce(reply);
    vi.stubGlobal("fetch", request);
    const result = await publishToInstagram(account, { ...post, pendingProviderId: "reel-container" });
    expect(result).toMatchObject({ ok: false, outcomeUncertain: true });
    expect(result.pendingProviderId).toBeUndefined();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
