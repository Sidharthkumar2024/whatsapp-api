import { afterEach, describe, expect, it, vi } from "vitest";
import { linkedInPartId, prepareLinkedInMedia } from "./socialLinkedInMedia";
import { publishToLinkedIn } from "./socialLinkedIn";

const account = { id: "member", token: "local-fixture-token", authorUrn: "urn:li:person:abc" };
const image = { kind: "image" as const, bytes: Buffer.from([255, 216, 255, 1]) };
const video = { kind: "video" as const, bytes: Buffer.alloc(80_000) };
const upload = "https://www.linkedin.com/dms-uploads/asset/part";
const expires = () => Date.now() + 600_000;
afterEach(() => vi.unstubAllGlobals());

describe("LinkedIn media preparation and exact author posting", () => {
  it("uploads a photo and creates one post without a forbidden member Images GET", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ value: { image: "urn:li:image:photo", uploadUrl: upload, uploadUrlExpiresAt: expires() } }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:123" } }));
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn(account, { commentary: "Photo", title: "Our team", due: true, media: image })).resolves.toMatchObject({ ok: true, providerPostId: "urn:li:share:123" });
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[1][1]).toMatchObject({ method: "PUT", redirect: "error", headers: { Authorization: `Bearer ${account.token}` } });
    expect(JSON.parse(request.mock.calls[2][1].body)).toMatchObject({ author: account.authorUrn, content: { media: { id: "urn:li:image:photo", title: "Our team" } } });
  });

  it("uploads exact contiguous parts without OAuth on signed video URLs and persists processing", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ value: { video: "urn:li:video:clip", uploadUrlsExpireAt: expires(), uploadToken: "", uploadInstructions: [
        { uploadUrl: upload + "1", firstByte: 0, lastByte: 39_999 }, { uploadUrl: upload + "2", firstByte: 40_000, lastByte: 79_999 },
      ] } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { etag: '"part-one"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { etag: '"part-two"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", request);
    await expect(prepareLinkedInMedia(account, video)).resolves.toEqual({ pending: "urn:li:video:clip" });
    for (const [, options] of request.mock.calls.slice(1, 3)) {
      expect(options.headers.Authorization).toBeUndefined(); expect(options.body.byteLength).toBe(40_000);
    }
    expect(JSON.parse(request.mock.calls[3][1].body)).toEqual({ finalizeUploadRequest: { video: "urn:li:video:clip", uploadToken: "", uploadedPartIds: ["part-one", "part-two"] } });
  });

  it.each([null, "", '""', 'W/"weak"', '"unfinished', 'unfinished"', '"has space"', "has\u0000control", "has\nnewline", "has\u007fdelete"])("rejects an invalid multipart ETag %j", etag => {
    expect(linkedInPartId(etag)).toBeNull();
  });
  it.each(['"hash-with/opaque+=value"', "hash-with/opaque+=value"])("accepts a strong opaque part ID %j", etag => {
    expect(linkedInPartId(etag)).toBe("hash-with/opaque+=value");
  });
  it("does not finalize or create a post after a weak upload receipt", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ value: { video: "urn:li:video:clip", uploadUrlsExpireAt: expires(), uploadToken: "", uploadInstructions: [{ uploadUrl: upload, firstByte: 0, lastByte: 79_999 }] } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { etag: 'W/"weak"' } }));
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn(account, { commentary: "Video", due: true, media: video })).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("polls the same video and posts only after exact owner and AVAILABLE confirmation", async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ owner: account.authorUrn, id: "urn:li:video:clip", status: "PROCESSING" }))
      .mockResolvedValueOnce(Response.json({ owner: account.authorUrn, id: "urn:li:video:clip", status: "AVAILABLE" }))
      .mockResolvedValueOnce(new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:ugcPost:123" } }));
    vi.stubGlobal("fetch", request);
    const post = { commentary: "Video", due: true, media: video, pendingProviderId: "urn:li:video:clip" };
    await expect(publishToLinkedIn(account, post)).resolves.toMatchObject({ ok: false, pendingProviderId: post.pendingProviderId });
    await expect(publishToLinkedIn(account, post)).resolves.toMatchObject({ ok: true });
    expect(request.mock.calls.filter(([url]) => String(url).includes("initialize"))).toHaveLength(0);
    expect(request.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
  });

  it.each(["https://evil.test/dms-uploads/a/part", "https://www.linkedin.com.evil.test/dms-uploads/a/part", "http://www.linkedin.com/dms-uploads/a/part", "https://www.linkedin.com/other/a/part"])("never leaks a token or bytes to %s", async uploadUrl => {
    const request = vi.fn().mockResolvedValue(Response.json({ value: { image: "urn:li:image:photo", uploadUrl, uploadUrlExpiresAt: expires() } }));
    vi.stubGlobal("fetch", request);
    await expect(prepareLinkedInMedia(account, image)).rejects.toThrow(/could not be prepared/); expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([[1, 79_999], [0, 80_000], [0, 39_999]])("rejects partial or invalid byte coverage %j before uploading", async (firstByte, lastByte) => {
    const request = vi.fn().mockResolvedValue(Response.json({ value: { video: "urn:li:video:clip", uploadUrlsExpireAt: expires(), uploadToken: "", uploadInstructions: [{ uploadUrl: upload, firstByte, lastByte }] } }));
    vi.stubGlobal("fetch", request);
    await expect(prepareLinkedInMedia(account, video)).rejects.toThrow(); expect(request).toHaveBeenCalledTimes(1);
  });

  it.each(["urn:li:person:foreign", account.authorUrn])("rejects foreign owner or failed processing without posting (%s)", async owner => {
    const request = vi.fn().mockResolvedValue(Response.json({ owner, id: "urn:li:video:clip", status: owner === account.authorUrn ? "PROCESSING_FAILED" : "AVAILABLE" }));
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn(account, { commentary: "Video", due: true, media: video, pendingProviderId: "urn:li:video:clip" })).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps a timed-out poll pending, and a lost post receipt uncertain", async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error("timeout")); vi.stubGlobal("fetch", request);
    await expect(prepareLinkedInMedia(account, video, "urn:li:video:clip")).resolves.toEqual({ pending: "urn:li:video:clip" });
    request.mockResolvedValueOnce(Response.json({ owner: account.authorUrn, id: "urn:li:video:clip", status: "AVAILABLE" })).mockRejectedValueOnce(new Error("lost receipt"));
    await expect(publishToLinkedIn(account, { commentary: "Video", due: true, media: video, pendingProviderId: "urn:li:video:clip" })).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("rechecks scope after upload preparation and never posts on revocation", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ owner: account.authorUrn, id: "urn:li:video:clip", status: "AVAILABLE" })); vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn(account, { commentary: "Video", due: true, media: video, pendingProviderId: "urn:li:video:clip", beforePublish: async () => { throw new Error("revoked"); } })).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
