import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const mocks = vi.hoisted(() => ({ capabilities: vi.fn(), generate: vi.fn(), audit: vi.fn(), feature: vi.fn(), limiter: vi.fn() }));
vi.mock("../services/adCreative.service", () => ({ AD_CREATIVE_MAX_BYTES: 5 * 1024 * 1024, getAdCreativeCapabilities: mocks.capabilities, generateAdCreativeVariants: mocks.generate }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
    Object.assign(req, { userId: "owner-a", tenantId: req.header("test-no-tenant") ? undefined : "workspace-a", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", actorUserId: req.header("test-actor"), impersonating: req.header("test-impersonating") === "yes" });
    next();
  }) satisfies RequestHandler,
  requireTenantScope: ((req: RequestWithAuth, _res, next) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required"))) satisfies RequestHandler,
}));
vi.mock("../services/features.service", () => ({ requireFeature: (feature: string) => ((req, _res, next) => {
  mocks.feature(feature);
  next(req.header("test-disabled-feature") === feature ? new ApiError(ErrorCodes.FORBIDDEN, 403, "Feature unavailable") : undefined);
}) satisfies RequestHandler }));
vi.mock("../middleware/redisRateLimit", () => ({ redisRateLimit: (options: unknown) => ((req, _res, next) => {
  mocks.limiter(options);
  next(req.header("test-rate-limited") ? new ApiError(ErrorCodes.BAD_REQUEST, 429, "Rate limited") : undefined);
}) satisfies RequestHandler }));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));
import router from "./ad-creative.routes";

let server: Server, origin: string;
const signed = { Authorization: "Bearer fixture", "Content-Type": "image/png", "X-Nexa-Creative-Brief": encodeURIComponent("Fresh product layout") };
const output = { model: "gpt-image-1.5", format: "FEED", variants: [{ id: "variant", url: "/api/v1/media/file/workspace-a/variant.jpg", mimeType: "image/jpeg", width: 1440, height: 1800, sizeBytes: 2000 }] };
beforeAll(async () => {
  const app = express();
  app.use(express.json()); // Match production's global parser before this raw-image route.
  app.use("/api/v1/ad-creative", router);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode ?? error.status ?? 400).json({ success: false, error: { message: error instanceof ApiError ? error.message : "Invalid request" } });
  app.use(errors);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/ad-creative`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.clearAllMocks(); mocks.capabilities.mockResolvedValue({ available: true, model: "gpt-image-1.5", reason: "Your key" }); mocks.generate.mockResolvedValue(output); mocks.audit.mockResolvedValue(undefined); });
const post = (headers: Record<string, string> = signed, query = "format=FEED", body: Buffer | string = Buffer.from("sample raw bytes")) => fetch(`${origin}/variants?${query}`, { method: "POST", headers, body: new Uint8Array(Buffer.from(body)) });

describe("authenticated explicit AI creative endpoints", () => {
  it("reads readiness without generating and returns no-store", async () => {
    const response = await fetch(`${origin}/capabilities`, { headers: signed });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ success: true, data: { available: true, model: "gpt-image-1.5" } });
    expect(mocks.capabilities).toHaveBeenCalledExactlyOnceWith("workspace-a"); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("uses signed tenant/user and decoded header brief, then audits only metadata", async () => {
    const brief = "प्रोडक्ट का साफ़ विज्ञापन";
    const response = await post({ ...signed, "X-Nexa-Creative-Brief": encodeURIComponent(brief) });
    expect(response.status).toBe(201); expect(await response.json()).toEqual({ success: true, data: output });
    expect(mocks.generate).toHaveBeenCalledExactlyOnceWith({ tenantId: "workspace-a", userId: "owner-a", mimeType: "image/png", format: "FEED", brief, image: Buffer.from("sample raw bytes") });
    expect(mocks.audit).toHaveBeenCalledWith({ tenantId: "workspace-a", userId: "owner-a", action: "CREATE", resource: "AdCreativeVariants", newValues: { model: "gpt-image-1.5", format: "FEED", variantIds: ["variant"], count: 1 } });
    expect(mocks.feature.mock.calls.flat()).toEqual(["aiStudio", "adsIntegration"]);
    expect(mocks.limiter).toHaveBeenCalledWith(expect.objectContaining({ max: 3, windowMs: 60_000 }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(brief);
  });

  it.each([
    [{}, 401], [{ ...signed, "test-no-tenant": "yes" }, 400], [{ ...signed, "test-role": "AGENT" }, 403],
    [{ ...signed, "test-actor": "support" }, 403], [{ ...signed, "test-impersonating": "yes" }, 403],
    [{ ...signed, "test-disabled-feature": "aiStudio" }, 403], [{ ...signed, "test-disabled-feature": "adsIntegration" }, 403], [{ ...signed, "test-rate-limited": "yes" }, 429],
  ] as Array<[Record<string, string>, number]>)("rejects unauthorized/unavailable requests before generation (%s)", async (headers, status) => {
    expect((await post(headers)).status).toBe(status); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("rejects query prompts, unknown model/format, invalid header encoding and unsupported/oversized bodies", async () => {
    for (const [headers, query, body] of [
      [signed, "format=FEED&brief=private-plan", "raw"],
      [signed, "format=FEED&model=unknown", "raw"], [signed, "format=INVALID", "raw"],
      [{ ...signed, "X-Nexa-Creative-Brief": "%E0%A4%A" }, "format=FEED", "raw"],
      [{ ...signed, "X-Nexa-Creative-Brief": "tiny" }, "format=FEED", "raw"],
      [{ ...signed, "Content-Type": "application/json" }, "format=FEED", "{}"],
      [signed, "format=FEED", Buffer.alloc(5 * 1024 * 1024 + 1)],
    ] as Array<[Record<string, string>, string, Buffer | string]>) expect((await post(headers, query, body)).status).toBeGreaterThanOrEqual(400);
    expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
});
