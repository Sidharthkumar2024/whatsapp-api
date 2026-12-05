import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { readMedia, storeMedia } from "../lib/mediaStorage";
import { loadYouTubeVideo, validateYouTubePost } from "./socialYouTubePost";

it("keeps draft bytes out of the public store and scopes the reference to the original workspace", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nexa-youtube-private-"));
  vi.stubEnv("MEDIA_STORAGE_DIR", dir);
  try {
    const video = Buffer.alloc(32);
    video.write("ftyp", 4);
    const stored = await storeMedia({ tenantId: "workspace-a", ext: "mp4", buffer: video, privateVideo: true });
    await expect(readMedia({ tenantId: "workspace-a", fileName: stored.fileName })).rejects.toMatchObject({ code: "ENOENT" });
    const post = { tenantId: "workspace-a", title: "🎥".repeat(100), caption: "Description", mediaUrls: [stored.url],
      youtubeOptions: { categoryId: "22", privacyStatus: "private", madeForKids: false } };
    expect(stored.url).toMatch(/^nexaflow-youtube:\/\/workspace-a\//);
    await expect(loadYouTubeVideo(validateYouTubePost(post).asset)).resolves.toEqual(video);
    expect(() => validateYouTubePost({ ...post, tenantId: "workspace-b" })).toThrow("this workspace");
    expect(() => validateYouTubePost({ ...post, title: post.title + "x" })).toThrow("100 characters");
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
