import { afterAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { contentTypeForExt, extForContentType, extFromName, readMedia, storeMedia } from "./mediaStorage";

const SCRATCH = path.join(os.tmpdir(), `media-test-${process.pid}`);
process.env.MEDIA_STORAGE_DIR = SCRATCH;

afterAll(async () => {
  await fs.rm(SCRATCH, { recursive: true, force: true });
});

describe("extFromName", () => {
  it("extracts a lowercased extension, defaulting to bin", () => {
    expect(extFromName("photo.PNG")).toBe("png");
    expect(extFromName("a.b.mp4")).toBe("mp4");
    expect(extFromName("noext")).toBe("bin");
  });
});

describe("contentTypeForExt", () => {
  it("serves uploads with the validated MIME even when the filename is wrong or missing an extension", () => {
    expect(extForContentType("video/mp4", "clip.jpg")).toBe("mp4");
    expect(extForContentType("image/jpeg", "photo.jpeg")).toBe("jpeg");
    expect(extForContentType("audio/mpeg", "recording")).toBe("mp3");
  });
  it("maps known extensions and falls back to octet-stream", () => {
    expect(contentTypeForExt("png")).toBe("image/png");
    expect(contentTypeForExt("pdf")).toBe("application/pdf");
    expect(contentTypeForExt("xyz")).toBe("application/octet-stream");
  });

  it("maps every Meta-sendable audio extension to a real audio/* type", () => {
    // Regression: .m4a used to fall through to octet-stream, which breaks both
    // Meta link-send (non-audio Content-Type) and inbound <audio> playback.
    expect(contentTypeForExt("mp3")).toBe("audio/mpeg");
    expect(contentTypeForExt("m4a")).toBe("audio/mp4");
    expect(contentTypeForExt("aac")).toBe("audio/aac");
    expect(contentTypeForExt("ogg")).toBe("audio/ogg");
    expect(contentTypeForExt("amr")).toBe("audio/amr");
  });
});

describe("storeMedia / readMedia", () => {
  it("separates private Social uploads from public and YouTube files", async () => {
    const buffer = Buffer.from("private-social-image");
    const stored = await storeMedia({ tenantId: "t1", ext: "jpg", buffer, privateSocial: true });
    expect(stored.url).toBe(`nexaflow-social://t1/${stored.fileName}`);
    await expect(readMedia({ tenantId: "t1", fileName: stored.fileName })).rejects.toThrow();
    await expect(readMedia({ tenantId: "t1", fileName: stored.fileName, privateVideo: true })).rejects.toThrow();
    await expect(readMedia({ tenantId: "t2", fileName: stored.fileName, privateSocial: true })).rejects.toThrow();
    expect(await readMedia({ tenantId: "t1", fileName: stored.fileName, privateSocial: true, maxBytes: buffer.length })).toEqual(buffer);
    await expect(readMedia({ tenantId: "t1", fileName: stored.fileName, privateSocial: true, maxBytes: buffer.length - 1 })).rejects.toThrow(/size limit/);
  });
  it("rejects a path-traversal tenantId", async () => {
    await expect(
      storeMedia({ tenantId: "../etc", ext: "png", buffer: Buffer.from("x") }),
    ).rejects.toThrow(/Invalid tenantId/);
  });

  it("rejects a path-traversal fileName on read", async () => {
    await expect(readMedia({ tenantId: "t1", fileName: "../../secret" })).rejects.toThrow(
      /Invalid fileName/,
    );
  });

  it("stores a file and reads it back with a public url", async () => {
    const buffer = Buffer.from("hello-bytes");
    const stored = await storeMedia({ tenantId: "t1", ext: "png", buffer });
    expect(stored.url).toBe(`/api/v1/media/file/t1/${stored.fileName}`);
    expect(stored.sizeBytes).toBe(buffer.length);
    const back = await readMedia({ tenantId: "t1", fileName: stored.fileName });
    expect(back.equals(buffer)).toBe(true);
  });
});
