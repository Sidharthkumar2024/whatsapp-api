import { createHash } from "node:crypto";
import type { Server } from "node:http";
import express, { type NextFunction, type Response } from "express";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import adminRouter from "./admin-storage-config.routes";
import mediaRouter from "./media.routes";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn(), putObject: vi.fn(), storeMedia: vi.fn(), audit: vi.fn(), findAudit: vi.fn(), gifReady: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { objectStorageConfig: { findUnique: mocks.findUnique, upsert: mocks.upsert }, auditLog: { findMany: mocks.findAudit } } }));
vi.mock("../lib/publicObjectStorage", () => ({ putPublicObject: mocks.putObject }));
vi.mock("../lib/mediaStorage", async (original) => ({ ...await original<typeof import("../lib/mediaStorage")>(), storeMedia: mocks.storeMedia }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const role = req.get("x-test-role");
    if (!role) return next(new ApiError("UNAUTHORIZED", 401, "Authentication required"));
    req.userId = "user-a";
    req.userRole = role as UserRole;
    req.tenantId = req.get("x-test-tenant") ?? "tenant-a";
    req.platformRole = req.get("x-test-platform-role") as RequestWithAuth["platformRole"];
    next();
  },
  requireTenantScope: (_req: RequestWithAuth, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({ requireFeature: (feature: string) => (req: RequestWithAuth, _res: Response, next: NextFunction) => {
  if (feature === "flows" && req.get("x-test-flows-disabled")) return next(new ApiError("FORBIDDEN", 403, "Flows feature required"));
  next();
} }));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/whatsapp/metaMarketingMessages", () => ({ canUseNativeGifTemplates: mocks.gifReady }));

type StorageRow = {
  id: string;
  bucket: string;
  region: string;
  endpoint: string | null;
  publicBaseUrl: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKeyCipher: string | null;
  secretAccessKeyLast4: string | null;
  enabled: boolean;
};

const providerId = "chat-upload-provider";
const configPath = "/admin/storage-config/chat-media";
const localFetch = globalThis.fetch;
const fixtureSecret = "example-cloudinary-test-secret";
const rows = new Map<string, StorageRow>();
const mediaBytes = Buffer.from([1, 2, 3]);
let server: Server;
let base: string;

function row(id: string, overrides: Partial<StorageRow> = {}): StorageRow {
  return {
    id, bucket: "fixture-bucket", region: "us-east-1", endpoint: null,
    publicBaseUrl: "https://media.example.test", forcePathStyle: false,
    accessKeyId: "example-key", secretAccessKeyCipher: encryptToken(fixtureSecret), secretAccessKeyLast4: null,
    enabled: true, ...overrides,
  };
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin/storage-config", adminRouter);
  app.use("/api/v1/media", mediaRouter);
  app.use((error: ApiError | ZodError, _req: RequestWithAuth, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Chat media HTTP fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TENANT_TOKEN_ENCRYPTION_KEY", "isolated-chat-media-storage-test-key");
  rows.clear();
  mocks.findUnique.mockImplementation(({ where }) => rows.get(where.id) ?? null);
  mocks.upsert.mockImplementation(({ where, create, update }) => {
    const existing = rows.get(where.id);
    const stored = existing ? { ...existing, ...update } : row(where.id, { secretAccessKeyCipher: null, ...create });
    rows.set(where.id, stored);
    return stored;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function configRequest(role: UserRole | null, body?: unknown, operator = "OWNER") {
  const headers = new Headers({ "content-type": "application/json", "x-test-platform-role": operator });
  if (role) headers.set("x-test-role", role);
  return localFetch(`${base}${configPath}`, { method: body ? "PUT" : "GET", headers, body: JSON.stringify(body) });
}

function upload(kind: string, mimeType: string, ext: string, role: UserRole = UserRole.AGENT, path = "upload", body = mediaBytes) {
  return localFetch(`${base}/media/${path}?kind=${kind}&fileName=example.${ext}`, {
    method: "POST", headers: { "content-type": mimeType, "x-test-role": role }, body,
  });
}

function library(kind: string | null, role: UserRole | null = UserRole.BUSINESS_ADMIN, headers: Record<string, string> = {}) {
  return localFetch(`${base}/media/flow-library${kind ? `?kind=${kind}` : ""}`, {
    headers: { ...(role && { "x-test-role": role }), ...headers },
  });
}

describe("WhatsApp upload provider API", () => {
  it("limits campaign GIF uploads to authorized senders and MP4 files of 3.5 MB", async () => {
    const mp4 = Buffer.alloc(3_500_000);
    mp4.write("ftyp", 4);
    const oversized = Buffer.concat([mp4, Buffer.from([0])]);
    const role = UserRole.BUSINESS_ADMIN;
    const path = "campaign-upload";
    expect((await upload("gif", "video/mp4", "mp4", UserRole.AGENT, path, mp4)).status).toBe(403);
    expect((await upload("gif", "video/mp4", "mp4", role, path, oversized)).status).toBe(400);
    expect((await upload("gif", "image/gif", "gif", role, path, Buffer.from("GIF89a"))).status).toBe(400);
    expect(mocks.gifReady).not.toHaveBeenCalled();
    mocks.gifReady.mockResolvedValue(false);
    expect((await upload("gif", "video/mp4", "mp4", role, path, mp4)).status).toBe(400);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
    mocks.gifReady.mockResolvedValue(true);
    mocks.storeMedia.mockResolvedValue({ id: "sample-id", fileName: "sample-id.mp4", url: "/api/v1/media/file/tenant-a/sample-id.mp4", sizeBytes: mp4.length });
    expect((await upload("gif", "video/mp4", "mp4", role, path, mp4)).status).toBe(201);
    expect(mocks.gifReady).toHaveBeenCalledWith("tenant-a");
    expect(mocks.storeMedia).toHaveBeenCalledWith({ tenantId: "tenant-a", mimeType: "video/mp4", ext: "mp4", buffer: mp4 });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", resource: "CampaignMedia", resourceId: "sample-id" }));
  });

  it("accepts template sample files only with template permission and validates actual file signatures", async () => {
    const sample = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    mocks.storeMedia.mockResolvedValue({ id: "sample-id", fileName: "sample-id.png", url: "/api/v1/media/file/tenant-a/sample-id.png", sizeBytes: sample.length });
    expect((await upload("image", "image/png", "png", UserRole.AGENT, "template-upload", sample)).status).toBe(403);
    expect((await upload("image", "image/png", "png", UserRole.BUSINESS_ADMIN, "template-upload")).status).toBe(400);
    expect((await upload("gif", "image/gif", "gif", UserRole.BUSINESS_ADMIN, "template-upload")).status).toBe(400);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
    const response = await upload("image", "image/png", "png", UserRole.BUSINESS_ADMIN, "template-upload", sample);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { kind: "image", sizeBytes: sample.length, url: "/api/v1/media/file/tenant-a/sample-id.png" } });
    expect(mocks.storeMedia).toHaveBeenCalledWith({ tenantId: "tenant-a", mimeType: "image/png", ext: "png", buffer: sample });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", resource: "TemplateMedia", resourceId: "sample-id" }));
  });

  it("uses disk by default, forwards the authenticated tenant, and retains flow-upload authorization", async () => {
    mocks.storeMedia.mockResolvedValue({ id: "disk-id", fileName: "disk-id.png", url: "/api/v1/media/file/tenant-a/disk-id.png", sizeBytes: 3 });
    expect((await upload("image", "image/png", "png", UserRole.AGENT, "flow-upload")).status).toBe(403);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
    const inbox = await upload("image", "image/png", "png");
    expect(inbox.status).toBe(201);
    expect(await inbox.json()).toMatchObject({ data: { url: "/api/v1/media/file/tenant-a/disk-id.png", mimeType: "image/png" } });
    expect(mocks.storeMedia).toHaveBeenCalledWith({ tenantId: "tenant-a", ext: "png", buffer: mediaBytes, mimeType: "image/png" });
    const flow = await upload("image", "image/png", "png", UserRole.BUSINESS_ADMIN, "flow-upload");
    expect(flow.status).toBe(201);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", resource: "FlowMedia", resourceId: "disk-id", newValues: {
      kind: "image", sizeBytes: 3, mimeType: "image/png", url: "/api/v1/media/file/tenant-a/disk-id.png", fileName: "example.png",
    } }));
  });

  it("keeps the flow library private, validates kind and enforces access before reading", async () => {
    expect((await library("image", null)).status).toBe(401);
    expect((await library("image", UserRole.AGENT)).status).toBe(403);
    expect((await library("image", UserRole.BUSINESS_ADMIN, { "x-test-flows-disabled": "true" })).status).toBe(403);
    expect((await library("gif")).status).toBe(400);
    expect((await library(null)).status).toBe(400);
    expect(mocks.findAudit).not.toHaveBeenCalled();
  });

  it("lists only complete, scoped upload records for the requested kind and retains stable provider URLs", async () => {
    const createdAt = new Date("2026-11-13T12:00:00Z");
    const meta = { kind: "image", mimeType: "image/png", fileName: "greeting.png", sizeBytes: 3 };
    const localUrl = "/api/v1/media/file/tenant-b/local.png";
    const cloudUrl = "https://res.cloudinary.com/demo/image/upload/v1/whatsapp-media/tenant-b/cloud.png";
    const records = [
      { resourceId: "cloud", newValues: JSON.stringify({ ...meta, url: cloudUrl }), createdAt },
      { resourceId: "local", newValues: JSON.stringify({ ...meta, url: localUrl }), createdAt },
      { resourceId: "old", newValues: JSON.stringify({ kind: "image", sizeBytes: 3 }), createdAt },
      { resourceId: "broken", newValues: "{bad json", createdAt },
      { resourceId: "foreign", newValues: JSON.stringify({ ...meta, url: "/api/v1/media/file/tenant-a/foreign.png" }), createdAt },
      { resourceId: "insecure", newValues: JSON.stringify({ ...meta, url: "https://example.test/asset?secret=token" }), createdAt },
      { resourceId: "different-kind", newValues: JSON.stringify({ ...meta, kind: "video", url: cloudUrl }), createdAt },
    ];
    mocks.findAudit.mockResolvedValue(records);
    const response = await library("image", UserRole.BUSINESS_ADMIN, { "x-test-tenant": "tenant-b" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ success: true, data: [
      { id: "cloud", ...meta, url: cloudUrl, createdAt: createdAt.toISOString() },
      { id: "local", ...meta, url: localUrl, createdAt: createdAt.toISOString() },
    ] });
    expect(mocks.findAudit).toHaveBeenCalledWith({
      where: { tenantId: "tenant-b", action: "CREATE", resource: "FlowMedia", resourceId: { not: null }, newValues: { contains: '"kind":"image"' } },
      select: { resourceId: true, newValues: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    });
  });

  it.each([
    { provider: "S3", endpoint: null },
    { provider: "R2", endpoint: "https://fixture-account.r2.cloudflarestorage.com" },
  ])("saves and uses the default bucket for $provider uploads", async ({ provider, endpoint }) => {
    rows.set("default", row("default", { endpoint }));
    const saved = await configRequest(UserRole.SUPER_ADMIN, { provider }, "OPERATIONS");
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ data: { provider } });
    mocks.putObject.mockResolvedValue("https://media.example.test/uploaded.png");
    const response = await upload("image", "image/png", "png");
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { url: "https://media.example.test/uploaded.png" } });
    expect(mocks.putObject).toHaveBeenCalledWith({
      key: expect.stringMatching(/^whatsapp-media\/tenant-a\/[a-f0-9-]+\.png$/), body: mediaBytes, contentType: "image/png",
    }, { config: expect.objectContaining({
      bucket: "fixture-bucket", endpoint: endpoint ?? undefined, publicBaseUrl: "https://media.example.test",
      credentials: { accessKeyId: "example-key", secretAccessKey: fixtureSecret },
    }) });
    expect(mocks.storeMedia).not.toHaveBeenCalled();
  });

  it("rejects a mismatched bucket at save and never falls back to disk after provider failure", async () => {
    rows.set("default", row("default", { endpoint: "https://fixture-account.r2.cloudflarestorage.com" }));
    expect((await configRequest(UserRole.SUPER_ADMIN, { provider: "S3" })).status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
    rows.set(providerId, row(providerId, { region: "S3" }));
    expect((await upload("image", "image/png", "png")).status).toBe(502);
    expect(mocks.putObject).not.toHaveBeenCalled();
    rows.set(providerId, row(providerId, { region: "R2" }));
    mocks.putObject.mockRejectedValue(new Error("Provider failed"));
    expect((await upload("image", "image/png", "png")).status).toBe(502);
    expect(mocks.putObject).toHaveBeenCalledTimes(1);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
  });

  it("encrypts the Cloudinary secret, preserves it when omitted, and keeps it out of responses and audit", async () => {
    const credentials = { provider: "CLOUDINARY", cloudName: "fixture-cloud", cloudinaryApiKey: "example-key" };
    expect((await configRequest(null)).status).toBe(401);
    expect((await configRequest(UserRole.BUSINESS_ADMIN)).status).toBe(403);
    expect((await configRequest(UserRole.SUPER_ADMIN, credentials, "AUDITOR")).status).toBe(403);
    expect((await configRequest(UserRole.SUPER_ADMIN, credentials)).status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
    const put = await configRequest(UserRole.SUPER_ADMIN, { ...credentials, cloudinaryApiSecret: fixtureSecret });
    expect(put.status).toBe(200);
    const safe = { success: true, data: { ...credentials, hasCloudinarySecret: true } };
    expect(await put.json()).toEqual(safe);
    const encrypted = rows.get(providerId)!.secretAccessKeyCipher!;
    expect(encrypted).toMatch(/^v1:/);
    expect(decryptToken(encrypted)).toBe(fixtureSecret);
    const get = await configRequest(UserRole.SUPER_ADMIN, undefined, "AUDITOR");
    expect(await get.json()).toEqual(safe);
    expect((await configRequest(UserRole.SUPER_ADMIN, { ...credentials, cloudinaryApiKey: "new-key" })).status).toBe(400);
    expect((await configRequest(UserRole.SUPER_ADMIN, credentials)).status).toBe(200);
    expect(rows.get(providerId)!.secretAccessKeyCipher).toBe(encrypted);
    expect(mocks.audit).toHaveBeenLastCalledWith(expect.objectContaining({ newValues: { provider: "CLOUDINARY", hasCloudinarySecret: true } }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(fixtureSecret);
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(encrypted);
  });

  it.each([
    { kind: "image", mimeType: "image/png", ext: "png", resource: "image" },
    { kind: "video", mimeType: "video/mp4", ext: "mp4", resource: "video" },
    { kind: "audio", mimeType: "audio/ogg", ext: "ogg", resource: "video" },
    { kind: "document", mimeType: "application/pdf", ext: "pdf", resource: "raw" },
  ])("signs the $kind upload against Cloudinary's $resource endpoint", async ({ kind, mimeType, ext, resource }) => {
    rows.set(providerId, row(providerId, { region: "CLOUDINARY", bucket: "fixture-cloud" }));
    const secureUrl = `https://res.cloudinary.com/fixture-cloud/${resource}/upload/test.${ext}`;
    const providerFetch = vi.fn().mockResolvedValue(Response.json({ secure_url: secureUrl }));
    vi.stubGlobal("fetch", providerFetch);
    const response = await upload(kind, mimeType, ext);
    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data).toMatchObject({ url: secureUrl, mimeType, kind });
    expect(providerFetch).toHaveBeenCalledTimes(1);
    const [url, options] = providerFetch.mock.calls[0];
    expect(url).toBe(`https://api.cloudinary.com/v1_1/fixture-cloud/${resource}/upload`);
    expect(options).toMatchObject({ method: "POST", redirect: "error" });
    const form: FormData = options.body;
    const publicId = `whatsapp-media/tenant-a/${data.id}${resource === "raw" ? `.${ext}` : ""}`;
    expect(form.get("public_id")).toBe(publicId);
    expect(form.get("api_key")).toBe("example-key");
    expect(form.get("signature")).toBe(createHash("sha256").update(`overwrite=false&public_id=${publicId}&timestamp=${form.get("timestamp")}${fixtureSecret}`).digest("hex"));
    expect((form.get("file") as File).type).toBe(mimeType);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
  });

  it("does not serve a provider response outside Cloudinary's delivery host", async () => {
    rows.set(providerId, row(providerId, { region: "CLOUDINARY", bucket: "fixture-cloud" }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ secure_url: "https://untrusted.example.test/image.png" })));
    expect((await upload("image", "image/png", "png")).status).toBe(502);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
  });
});
