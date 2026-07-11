import { describe, expect, it, vi } from "vitest";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import {
  publicObjectUrl,
  putPublicObject,
  readPublicObjectStorageConfig,
  type PublicObjectStorageConfig,
} from "./publicObjectStorage";

const CONFIG: PublicObjectStorageConfig = {
  bucket: "nexaflow-media",
  region: "auto",
  endpoint: "https://account.r2.cloudflarestorage.com",
  publicBaseUrl: "https://media.example.com",
  forcePathStyle: false,
};

describe("readPublicObjectStorageConfig", () => {
  it("supports an S3-compatible R2 endpoint with a separate public base", () => {
    expect(
      readPublicObjectStorageConfig({
        S3_BUCKET_NAME: "nexaflow-media",
        S3_PUBLIC_BASE_URL: "https://media.example.com/",
        S3_ENDPOINT: "https://account.r2.cloudflarestorage.com",
        AWS_REGION: "auto",
      }),
    ).toEqual(CONFIG);
  });

  it("fails clearly on partial or insecure public hosting config", () => {
    expect(() => readPublicObjectStorageConfig({ S3_BUCKET_NAME: "bucket" })).toThrow(
      /S3_PUBLIC_BASE_URL/,
    );
    expect(() =>
      readPublicObjectStorageConfig({
        S3_BUCKET_NAME: "bucket",
        S3_PUBLIC_BASE_URL: "http://media.example.com",
      }),
    ).toThrow(/HTTPS/);
  });
});

describe("putPublicObject", () => {
  it("uploads immutable PNG bytes and returns the stable CDN URL", async () => {
    const commands: PutObjectCommand[] = [];
    const client = {
      send: vi.fn(async (command: PutObjectCommand) => {
        commands.push(command);
        return {};
      }),
    };
    const body = Buffer.from("png-bytes");
    const key = "gmb-posts/tenant-1/post-1/abc.png";

    await expect(
      putPublicObject({ key, body, contentType: "image/png" }, { config: CONFIG, client }),
    ).resolves.toBe(`https://media.example.com/${key}`);

    expect(commands).toHaveLength(1);
    expect(commands[0].input).toMatchObject({
      Bucket: "nexaflow-media",
      Key: key,
      Body: body,
      ContentLength: body.length,
      ContentType: "image/png",
      CacheControl: "public, max-age=31536000, immutable",
    });
    expect(commands[0].input).not.toHaveProperty("ACL");
  });

  it("rejects traversal-like object keys", () => {
    expect(() => publicObjectUrl(CONFIG, "gmb-posts/../secret.png")).toThrow(/Invalid/);
  });
});
