import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const mocks = vi.hoisted(() => ({ start: vi.fn(), complete: vi.fn(), readiness: vi.fn(), attempt: vi.fn(), select: vi.fn(), api: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in"));
    Object.assign(req, { tenantId: "tenant-a", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", authSessionVersion: 3,
      platformSessionId: "browser-a", impersonating: req.header("test-impersonating") === "true" }); next();
  }) satisfies RequestHandler,
  requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler,
}));
vi.mock("../services/platformSettings.service", () => ({ getWebUrl: async () => "https://portal.example.test", getApiUrl: mocks.api }));
vi.mock("../services/socialMetaOAuth.service", () => ({ startMetaConnect: mocks.start, completeMetaConnect: mocks.complete, metaConnectReadiness: mocks.readiness,
  getMetaConnectAttempt: mocks.attempt, selectMetaConnectAsset: mocks.select, META_CONNECT_NONCE: /^[A-Za-z0-9_-]{43}$/, META_CONNECT_TTL_SECONDS: 600 }));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}) }));
import router from "./social-meta-oauth.routes";

const state = "s".repeat(43), nonce = "n".repeat(43), attemptId = "i".repeat(43);
const signed = { Authorization: "Bearer fixture", "Content-Type": "application/json" };
const cookie = `__Host-nx_meta_connect_${state}=${nonce}`;
let server: Server, origin: string;
beforeAll(async () => {
  const app = express(); app.use(express.json());
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false });
  app.use("/api/v1/social/meta/oauth", router, errors);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/social/meta/oauth`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.resetAllMocks();
  mocks.api.mockResolvedValue("https://api.example.test");
  mocks.start.mockResolvedValue({ authorizationUrl: `https://www.facebook.com/v25.0/dialog/oauth?state=${state}`, attemptId, expiresInSeconds: 600, state, browserNonce: nonce, secure: true });
  mocks.complete.mockResolvedValue(`https://portal.example.test/channels?metaConnect=${attemptId}`);
  mocks.readiness.mockResolvedValue({ configured: false, missing: ["Meta app ID"], callbackUrl: "https://api.example.test/api/v1/social/meta/oauth/callback" });
  mocks.attempt.mockResolvedValue({ status: "SELECT_ASSET", platform: "FACEBOOK", assets: [{ id: "101", name: "Page", pageId: "101", pageName: "Page" }] });
  mocks.select.mockResolvedValue({ accountId: "saved", platform: "FACEBOOK", externalId: "101" });
});

describe("Meta publishing OAuth route boundary", () => {
  it("requires authenticated social managers for readiness, attempts and selection", async () => {
    for (const path of ["/readiness", `/attempts/${attemptId}`]) {
      expect((await fetch(origin + path)).status).toBe(401);
      expect((await fetch(origin + path, { headers: { ...signed, "test-role": "AGENT" } })).status).toBe(403);
    }
    expect((await fetch(`${origin}/attempts/${attemptId}/select`, { method: "POST", body: '{"assetId":"101"}', headers: { ...signed, "test-role": "AGENT" } })).status).toBe(403);
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it("keeps readiness about configuration and does not expose approval claims", async () => {
    const response = await fetch(`${origin}/readiness`, { headers: signed });
    expect(await response.json()).toEqual({ success: true, data: { configured: false, missing: ["Meta app ID"], callbackUrl: "https://api.example.test/api/v1/social/meta/oauth/callback" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("issues a callback-only HttpOnly binding while returning no browser nonce", async () => {
    const response = await fetch(`${origin}/start`, { method: "POST", headers: signed, body: '{"platform":"FACEBOOK","returnTo":"channels"}' });
    expect(response.status).toBe(200); const body = await response.json();
    expect(body.data).toEqual({ authorizationUrl: `https://www.facebook.com/v25.0/dialog/oauth?state=${state}`, attemptId, expiresInSeconds: 600 });
    expect(JSON.stringify(body)).not.toContain(nonce); expect(response.headers.get("set-cookie")).toContain(`${cookie}; Max-Age=600; Path=/;`);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax");
    expect(mocks.start).toHaveBeenCalledExactlyOnceWith({ tenantId: "tenant-a", userId: "owner", authSessionVersion: 3, platformSessionId: "browser-a" }, "FACEBOOK", "channels", undefined);
  });

  it("rejects invented return URLs, caller tenant IDs, unsupported platforms and impersonation", async () => {
    for (const body of [{ platform: "FACEBOOK", returnTo: "https://evil.example.test" }, { platform: "FACEBOOK", tenantId: "victim" }, { platform: "WHATSAPP" }]) {
      expect((await fetch(`${origin}/start`, { method: "POST", headers: signed, body: JSON.stringify(body) })).status).toBe(400);
    }
    expect((await fetch(`${origin}/start`, { method: "POST", headers: { ...signed, "test-impersonating": "true" }, body: '{"platform":"FACEBOOK"}' })).status).toBe(403);
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it("requires exactly one matching browser cookie and does not echo arbitrary callback data", async () => {
    const url = `${origin}/callback?state=${state}&code=provider-secret&returnTo=https://evil.example.test`;
    const missing = await fetch(url, { redirect: "manual" });
    expect(missing.headers.get("location")).toBe("https://portal.example.test/social?metaConnectError=1"); expect(mocks.complete).not.toHaveBeenCalled();
    const duplicate = await fetch(url, { redirect: "manual", headers: { Cookie: `${cookie}; ${cookie}` } });
    expect(duplicate.headers.get("location")).toContain("metaConnectError=1"); expect(mocks.complete).not.toHaveBeenCalled();
    const valid = await fetch(url, { redirect: "manual", headers: { Cookie: cookie } });
    expect(valid.headers.get("location")).toBe(`https://portal.example.test/channels?metaConnect=${attemptId}`);
    expect(valid.headers.get("referrer-policy")).toBe("no-referrer"); expect(valid.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce: nonce, code: "provider-secret", denied: false });
  });

  it("rejects an unprefixed sibling-domain cookie on HTTPS and ignores it beside the host cookie", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const url = `${origin}/callback?state=${state}&code=provider-code`;
    const plain = `nx_meta_connect_${state}=${nonce}`;
    const rejected = await fetch(url, { redirect: "manual", headers: { Cookie: plain } });
    expect(rejected.headers.get("location")).toContain("metaConnectError=1"); expect(mocks.complete).not.toHaveBeenCalled();
    await fetch(url, { redirect: "manual", headers: { Cookie: `${plain}; ${cookie}` } });
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce: nonce, code: "provider-code", denied: false });
  });

  it("allows the plain cookie only for explicitly local nonproduction HTTP", async () => {
    vi.stubEnv("NODE_ENV", "test"); mocks.api.mockResolvedValue("http://127.0.0.1:3001");
    const url = `${origin}/callback?state=${state}&code=provider-code`;
    const plain = `nx_meta_connect_${state}=${nonce}`;
    await fetch(url, { redirect: "manual", headers: { Cookie: plain } }); expect(mocks.complete).toHaveBeenCalledTimes(1);
    mocks.complete.mockClear(); mocks.api.mockResolvedValue("http://outside.example.test");
    await fetch(url, { redirect: "manual", headers: { Cookie: plain } }); expect(mocks.complete).not.toHaveBeenCalled();
    mocks.api.mockResolvedValue("http://127.0.0.1:3001"); vi.stubEnv("NODE_ENV", "production");
    await fetch(url, { redirect: "manual", headers: { Cookie: plain } }); expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("consumes a declined consent through the bound attempt and sanitizes unexpected failure", async () => {
    const url = `${origin}/callback?state=${state}&error=provider-secret`;
    await fetch(url, { redirect: "manual", headers: { Cookie: cookie } });
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce: nonce, denied: true });
    mocks.complete.mockRejectedValue(new Error("provider token secret"));
    const failed = await fetch(url, { redirect: "manual", headers: { Cookie: cookie } });
    expect(failed.headers.get("location")).toBe("https://portal.example.test/social?metaConnectError=1"); expect(await failed.text()).not.toContain("provider token secret");
  });

  it("passes only the authenticated actor, selected ID and request audit metadata", async () => {
    const response = await fetch(`${origin}/attempts/${attemptId}/select`, { method: "POST", headers: signed, body: '{"assetId":"101"}' });
    expect(await response.json()).toEqual({ success: true, data: { accountId: "saved", platform: "FACEBOOK", externalId: "101" } });
    expect(mocks.select).toHaveBeenCalledExactlyOnceWith({ tenantId: "tenant-a", userId: "owner", authSessionVersion: 3, platformSessionId: "browser-a" }, attemptId, "101", {});
    expect((await fetch(`${origin}/attempts/${attemptId}/select`, { method: "POST", headers: signed, body: '{"assetId":"101","accessToken":"injected"}' })).status).toBe(400);
  });
});
