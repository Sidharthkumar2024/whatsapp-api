import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-only-jwt-secret";
  process.env.JWT_REFRESH_SECRET ??= "test-only-jwt-refresh-secret";
});

const redis = vi.hoisted(() => ({ counts: new Map<string, number>() }));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    incr: async (key: string) => {
      const next = (redis.counts.get(key) ?? 0) + 1;
      redis.counts.set(key, next);
      return next;
    },
    expire: async () => 1,
  }),
}));
vi.mock("../services/securitySignal.service", () => ({ recordRateLimitSignal: async () => undefined }));

import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import { apiRateLimitKey, apiRateLimitMax } from "./apiRateLimit";
import { redisRateLimit } from "./redisRateLimit";

const secret = process.env.JWT_SECRET!;
const req = (authorization?: string, ip = "203.0.113.7") =>
  ({ ip, headers: authorization ? { authorization } : {}, socket: { remoteAddress: ip }, path: "/api/v1/x", originalUrl: "/api/v1/x" }) as unknown as Request;
const bearer = (payload: Record<string, unknown>, key = secret) => `Bearer ${jwt.sign(payload, key, { algorithm: "HS256", expiresIn: 60 })}`;

beforeEach(() => redis.counts.clear());

describe("apiRateLimitKey", () => {
  it("keys a verified access token by user", () => {
    expect(apiRateLimitKey(req(bearer({ userId: "u1", role: "AGENT", tenantId: "t1" })))).toBe("user:u1");
  });
  it("counts impersonation against the real actor", () => {
    expect(apiRateLimitKey(req(bearer({ userId: "target", role: "BUSINESS_ADMIN", actorUserId: "admin", actorRole: "SUPER_ADMIN" })))).toBe("user:admin");
  });
  it("treats forged, expired or missing tokens as anonymous per-IP traffic", () => {
    expect(apiRateLimitKey(req(bearer({ userId: "u1" }, "wrong-secret")))).toBe("ip:203.0.113.7");
    const expired = `Bearer ${jwt.sign({ userId: "u1", exp: Math.floor(Date.now() / 1000) - 10 }, secret)}`;
    expect(apiRateLimitKey(req(expired))).toBe("ip:203.0.113.7");
    expect(apiRateLimitKey(req())).toBe("ip:203.0.113.7");
    expect(apiRateLimitKey(req("Basic abc"))).toBe("ip:203.0.113.7");
  });
  it("chooses the budget by caller", () => {
    const max = apiRateLimitMax({ perUser: 1500, perIp: 300 });
    expect(max(req(bearer({ userId: "u1", role: "AGENT" })))).toBe(1500);
    expect(max(req())).toBe(300);
  });
});

describe("redisRateLimit with per-user budgets", () => {
  function run(limiter: ReturnType<typeof redisRateLimit>, request: Request) {
    const res = { statusCode: 200, headers: {} as Record<string, string>, setHeader(k: string, v: string) { this.headers[k] = v; },
      status(code: number) { this.statusCode = code; return this; }, json() { return this; } };
    let passed = false;
    return limiter(request, res as unknown as Response, () => { passed = true; }).then(() => ({ passed, res }));
  }

  it("lets two users behind one IP each use their own budget", async () => {
    const limiter = redisRateLimit({ name: "api-test", windowMs: 60_000, key: apiRateLimitKey, max: apiRateLimitMax({ perUser: 3, perIp: 2 }) });
    const alice = bearer({ userId: "alice", role: "AGENT" });
    const bob = bearer({ userId: "bob", role: "AGENT" });
    for (let i = 0; i < 3; i++) expect((await run(limiter, req(alice))).passed).toBe(true);
    const blocked = await run(limiter, req(alice));
    expect(blocked.passed).toBe(false);
    expect(blocked.res.statusCode).toBe(429);
    expect(blocked.res.headers["RateLimit-Limit"]).toBe("3");
    expect((await run(limiter, req(bob))).passed).toBe(true);
    // Anonymous traffic from the same IP has its own, smaller budget.
    expect((await run(limiter, req())).passed).toBe(true);
    expect((await run(limiter, req())).passed).toBe(true);
    expect((await run(limiter, req())).passed).toBe(false);
  });
});
