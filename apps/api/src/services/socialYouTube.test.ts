import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_YOUTUBE_UPLOAD_BYTES, publishToYouTube, type YouTubePublishVideo } from "./socialYouTube";

const account = { id: "youtube-account", token: "fixture-token", channelId: `UC${"x".repeat(22)}` };
const video = Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0xff, 0, 0x80, 0x01]);
const post: YouTubePublishVideo = { title: "Salon video", description: "Nexa के साथ", categoryId: "22", madeForKids: false, privacyStatus: "private", video, due: true };

afterEach(() => vi.unstubAllGlobals());

describe("publishToYouTube", () => {
  it("keeps private visibility and audience on the selected channel's upload", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ id: "video-id", snippet: { channelId: account.channelId }, status: { privacyStatus: "private" } }));
    vi.stubGlobal("fetch", request);

    await expect(publishToYouTube(account, post)).resolves.toEqual({ accountId: account.id, ok: true, providerPostId: "video-id" });
    expect(request).toHaveBeenCalledTimes(1);
    const [[url, options]] = request.mock.calls;
    expect(url).toMatch(/^https:\/\/www\.googleapis\.com\/upload\/youtube\/v3\/videos\?/);
    expect(new URL(url).searchParams.get("uploadType")).toBe("multipart");
    expect(new URL(url).searchParams.get("part")).toBe("snippet,status");
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: "Bearer fixture-token" } });
    const boundary = options.headers["Content-Type"].split("boundary=")[1];
    const boundaryBuffer = Buffer.from(`\r\n--${boundary}`);
    const body = options.body as Buffer;
    const metadataStart = body.indexOf("\r\n\r\n") + 4;
    const metadataEnd = body.indexOf(boundaryBuffer, metadataStart);
    expect(JSON.parse(body.toString("utf8", metadataStart, metadataEnd))).toEqual({
      snippet: { title: post.title, description: post.description, categoryId: post.categoryId },
      status: { privacyStatus: post.privacyStatus, selfDeclaredMadeForKids: false },
    });
    const mediaStart = body.indexOf("\r\n\r\n", metadataEnd + boundaryBuffer.length) + 4;
    expect(body.subarray(mediaStart, body.indexOf(boundaryBuffer, mediaStart))).toEqual(video);
  });

  it.each<Partial<YouTubePublishVideo>>([
    { due: false },
    { title: " 🎬".repeat(51) },
    { title: "Title <with brackets>" },
    { description: "é".repeat(2501) },
    { categoryId: "abc" },
    { video: Buffer.alloc(14) },
    { video: Buffer.alloc(MAX_YOUTUBE_UPLOAD_BYTES + 1) },
  ])("blocks invalid or early uploads before making a request", async patch => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(publishToYouTube(account, { ...post, ...patch })).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects an unverified channel before transport", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(publishToYouTube({ ...account, channelId: "not-a-channel" }, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("allows review and retry after an explicit provider rejection without surfacing provider content", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ error: { code: 403, message: "sensitive provider details" } }, { status: 403 }));
    vi.stubGlobal("fetch", request);
    const result = await publishToYouTube(account, post);
    expect(result).toMatchObject({ ok: false, outcomeUncertain: false });
    expect(result.error).not.toContain("sensitive");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    () => Response.json({}, { status: 200 }),
    () => Response.json({ id: "video-id", snippet: { channelId: `UC${"y".repeat(22)}` }, status: { privacyStatus: "private" } }),
    () => Response.json({ id: "video-id", snippet: { channelId: account.channelId }, status: { privacyStatus: "public" } }),
    () => Response.json({ error: { code: 408 } }, { status: 408 }),
    () => Response.json({ error: { code: 503 } }, { status: 503 }),
    () => new Response("unknown", { status: 401 }),
  ])("requires review after a missing or inconsistent receipt", async reply => {
    const request = vi.fn().mockResolvedValue(reply());
    vi.stubGlobal("fetch", request);
    await expect(publishToYouTube(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("never resends on a lost final response", async () => {
    const request = vi.fn().mockRejectedValue(new Error("connection reset"));
    vi.stubGlobal("fetch", request);
    await expect(publishToYouTube(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
