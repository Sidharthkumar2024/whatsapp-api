import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  logCreate: vi.fn(),
  redis: new Map<string, number>(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    apiKey: { findUnique: m.findUnique, update: m.update },
    apiRequestLog: { create: m.logCreate },
  },
}));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    incr: async (key: string) => { const v = (m.redis.get(key) ?? 0) + 1; m.redis.set(key, v); return v; },
    expire: async () => 1,
    get: async (key: string) => (m.redis.has(key) ? String(m.redis.get(key)) : null),
    set: async (key: string, value: string) => { m.redis.set(key, Number(value)); return "OK"; },
  }),
}));
vi.mock("../services/features.service", () => ({ isPartnerBasicPlanTenant: async () => false }));

import { ApiError } from "@nexaflow/shared";
import { isPublicApiKeyRequest, requireApiKey } from "./apiKeyAuth";
import { checkApiKeyRateLimit, hashApiKey, MAX_FAILED_KEY_ATTEMPTS_PER_MINUTE } from "../services/apiKey.service";

function call(headers: Record<string, string>, ip = "203.0.113.9") {
  const set = new Map<string, string>();
  const req = { headers, ip, socket: {}, method: "GET", originalUrl: "/api/public/v1/status" } as never;
  const res = { setHeader: (k: string, v: string) => set.set(k, v), on: () => undefined, statusCode: 200 } as never;
  return new Promise<{ err: unknown; headers: Map<string, string>; req: Record<string, unknown> }>((resolve) => {
    void requireApiKey(req, res, (err?: unknown) => resolve({ err, headers: set, req: req as Record<string, unknown> }));
  });
}

const validKey = { id: "key_1", tenantId: "t1", name: "Shop", rateLimit: 60, expiresAt: null, wabaNumberId: "num_1", tenant: { status: "ACTIVE" } };

beforeEach(() => {
  vi.clearAllMocks();
  m.redis.clear();
  m.update.mockResolvedValue({});
  m.logCreate.mockResolvedValue({});
});

describe("public API key limits (ADR-088)", () => {
  it("sends the key's limit headers and the key's number", async () => {
    m.findUnique.mockResolvedValue(validKey);
    const out = await call({ authorization: "Bearer nxf_live_good" });
    expect(out.err).toBeUndefined();
    expect(out.headers.get("RateLimit-Policy")).toBe("60;w=60");
    expect(out.headers.get("RateLimit-Limit")).toBe("60");
    expect(out.headers.get("RateLimit-Remaining")).toBe("59");
    expect(Number(out.headers.get("RateLimit-Reset"))).toBeGreaterThan(0);
    expect(out.req.apiKeyNumberId).toBe("num_1");
  });

  it("answers 429 with Retry-After once the key's minute is used up", async () => {
    m.findUnique.mockResolvedValue(validKey);
    for (let i = 0; i < 60; i++) expect((await call({ authorization: "Bearer nxf_live_good" })).err).toBeUndefined();
    const out = await call({ authorization: "Bearer nxf_live_good" });
    expect(out.err).toBeInstanceOf(ApiError);
    expect((out.err as ApiError).statusCode).toBe(429);
    expect(out.headers.get("RateLimit-Remaining")).toBe("0");
    expect(out.headers.get("Retry-After")).toBe(out.headers.get("RateLimit-Reset"));
  });

  it("caps wrong keys per IP without touching the database, and not other IPs", async () => {
    m.findUnique.mockResolvedValue(null);
    for (let i = 0; i < MAX_FAILED_KEY_ATTEMPTS_PER_MINUTE; i++) {
      expect(((await call({ authorization: "Bearer nxf_live_wrong" })).err as ApiError).statusCode).toBe(401);
    }
    m.findUnique.mockClear();
    const blocked = await call({ authorization: "Bearer nxf_live_wrong" });
    expect((blocked.err as ApiError).statusCode).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("60");
    expect(m.findUnique).not.toHaveBeenCalled();
    expect(((await call({ authorization: "Bearer nxf_live_wrong" }, "198.51.100.1")).err as ApiError).statusCode).toBe(401);
  });

  it("keeps a key that worked recently usable from a blocked address", async () => {
    m.findUnique.mockImplementation(async ({ where }: { where: { keyHash: string } }) =>
      where.keyHash === hashApiKey("nxf_live_good") ? validKey : null);
    expect((await call({ authorization: "Bearer nxf_live_good" })).err).toBeUndefined();
    for (let i = 0; i < MAX_FAILED_KEY_ATTEMPTS_PER_MINUTE; i++) await call({ authorization: "Bearer nxf_live_wrong" });
    expect(((await call({ authorization: "Bearer nxf_live_wrong" })).err as ApiError).statusCode).toBe(429);
    expect((await call({ authorization: "Bearer nxf_live_good" })).err).toBeUndefined();
    // A key never seen working waits out the block.
    expect(((await call({ authorization: "Bearer nxf_live_other" })).err as ApiError).statusCode).toBe(429);
  });

  it("doesn't count a wrong key against a real key's budget", async () => {
    m.findUnique.mockResolvedValueOnce(null);
    await call({ authorization: "Bearer nxf_live_wrong" });
    expect([...m.redis.keys()].some((k) => k.startsWith("rl:api-key:{"))).toBe(false);
  });

  it("windows reset each minute", async () => {
    const start = Date.UTC(2026, 10, 13, 10, 0, 50);
    const first = await checkApiKeyRateLimit({ apiKeyId: "k", rateLimit: 60 }, start);
    expect(first).toMatchObject({ allowed: true, remaining: 59, resetSeconds: 10 });
    const next = await checkApiKeyRateLimit({ apiKeyId: "k", rateLimit: 60 }, start + 15_000);
    expect(next).toMatchObject({ allowed: true, remaining: 59, resetSeconds: 55 });
  });
});

describe("which calls skip the general per-IP limiter", () => {
  const req = (url: string, headers: Record<string, string>) => ({ originalUrl: url, headers }) as never;
  it("only public API calls that carry an API key", () => {
    expect(isPublicApiKeyRequest(req("/api/public/v1/contacts", { authorization: "Bearer nxf_live_x" }))).toBe(true);
    expect(isPublicApiKeyRequest(req("/api/public/v1/contacts", { "x-nexaflow-api-key": "nxf_live_x" }))).toBe(true);
    expect(isPublicApiKeyRequest(req("/api/public/v1/contacts", { authorization: "Bearer eyJhbGciOi" }))).toBe(false);
    expect(isPublicApiKeyRequest(req("/api/public/v1/contacts", {}))).toBe(false);
    expect(isPublicApiKeyRequest(req("/api/v1/contacts", { authorization: "Bearer nxf_live_x" }))).toBe(false);
  });
});
