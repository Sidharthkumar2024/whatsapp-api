import { beforeEach, expect, it, vi } from "vitest";
const read = vi.hoisted(() => vi.fn());
vi.mock("../lib/mediaStorage", () => ({ readMedia: read }));
import { loadLinkedInAsset, validateLinkedInPost } from "./socialLinkedInPost";

const id = "21fa5123-abcd-4123-abcd-123456789012";
const post = { tenantId: "tenant-a", format: "FEED", caption: "Hello", mediaUrls: [] as string[] };
beforeEach(() => vi.clearAllMocks());
it("preserves text and validates exactly one private image or video", () => {
  expect(validateLinkedInPost(post, true)).toBeNull();
  expect(validateLinkedInPost({ ...post, mediaUrls: [`nexaflow-social://tenant-a/${id}.jpg`] })).toEqual({ tenantId: "tenant-a", fileName: `${id}.jpg`, kind: "image" });
  expect(validateLinkedInPost({ ...post, format: "VIDEO", mediaUrls: [`nexaflow-social://tenant-a/${id}.mp4`] }, true)).toMatchObject({ kind: "video" });
});
it.each([
  { mediaUrls: [`nexaflow-social://tenant-b/${id}.jpg`] }, { mediaUrls: [`https://public.test/${id}.jpg`] },
  { mediaUrls: [`nexaflow-youtube://tenant-a/${id}.mp4`] }, { mediaUrls: [`nexaflow-social://tenant-a/../${id}.jpg`] },
  { mediaUrls: [`nexaflow-social://tenant-a/${id}.mp4`] }, { caption: "a".repeat(3001) }, { locationId: "123" },
  { format: "VIDEO" }, { format: "REEL" },
])("rejects a foreign, invalid or unsupported LinkedIn input %j", patch => {
  expect(() => validateLinkedInPost({ ...post, ...patch }, true)).toThrow();
});
it("loads bounded private bytes and rejects an undersized or invalid MP4", async () => {
  read.mockResolvedValueOnce(Buffer.from([255, 216, 255, 1]));
  await expect(loadLinkedInAsset({ tenantId: "tenant-a", fileName: `${id}.jpg`, kind: "image" })).resolves.toMatchObject({ kind: "image" });
  expect(read).toHaveBeenCalledWith({ tenantId: "tenant-a", fileName: `${id}.jpg`, kind: "image", privateSocial: true, maxBytes: 5 * 1024 * 1024 });
  read.mockResolvedValueOnce(Buffer.from("0000ftypisom"));
  await expect(loadLinkedInAsset({ tenantId: "tenant-a", fileName: `${id}.mp4`, kind: "video" })).rejects.toThrow(/75 KB/);
  read.mockResolvedValueOnce(Buffer.alloc(80_000));
  await expect(loadLinkedInAsset({ tenantId: "tenant-a", fileName: `${id}.mp4`, kind: "video" })).rejects.toThrow(/contents/);
});
