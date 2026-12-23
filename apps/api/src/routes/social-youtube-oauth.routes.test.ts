import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const mocks = vi.hoisted(() => ({ start: vi.fn(), complete: vi.fn(), audit: vi.fn(), api: vi.fn() }));
vi.mock("../services/platformSettings.service", () => ({ getApiUrl: mocks.api }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
    Object.assign(req, { tenantId: "workspace-a", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", authSessionVersion: 5, impersonating: req.header("test-impersonating") === "true" });
    next();
  }) satisfies RequestHandler,
  requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler,
}));
vi.mock("../services/socialYouTubeOAuth.service", () => ({
  startYouTubeOAuth: mocks.start, completeYouTubeOAuth: mocks.complete,
  youtubeOAuthEnabled: async () => true, youtubeOAuthRedirect: async (result: string) => `https://portal.example.test/social?youtube=${result}`,
  YOUTUBE_OAUTH_NONCE: /^[A-Za-z0-9_-]{43}$/, YOUTUBE_OAUTH_TTL_SECONDS: 600,
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: mocks.audit }));

import router from "./social-youtube-oauth.routes";

const state = "y".repeat(43);
const browserNonce = "x".repeat(43);
const authorizationUrl = `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`;
const cookie = `__Host-nx_youtube_oauth_${state}=${browserNonce}`;
const signed = { Authorization: "Bearer fixture" };
let server: Server;
let origin: string;

beforeAll(async () => {
  const app = express();
  const errors: ErrorRequestHandler = (error, _req, res, _next) => { res.status(error.statusCode ?? 500).json({ success: false }); };
  app.use("/api/v1/social/youtube/oauth", router, errors);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/social/youtube/oauth`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.clearAllMocks();
  mocks.api.mockResolvedValue("https://api.example.test");
  mocks.start.mockResolvedValue({ authorizationUrl, state, browserNonce, secure: true });
  mocks.complete.mockResolvedValue({ accountId: "yt-account", tenantId: "workspace-a", userId: "owner" });
});

describe("YouTube OAuth endpoints", () => {
  it("reports availability only with Social Publishing permission", async () => {
    expect((await fetch(`${origin}/enabled`)).status).toBe(401);
    expect((await fetch(`${origin}/enabled`, { headers: { ...signed, "test-role": "AGENT" } })).status).toBe(403);
    const response = await fetch(`${origin}/enabled`, { headers: signed });
    expect(await response.json()).toEqual({ success: true, data: { enabled: true } });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("blocks impersonation and binds a normal start to the authenticated actor", async () => {
    expect((await fetch(`${origin}/start`, { method: "POST", headers: { ...signed, "test-impersonating": "true" } })).status).toBe(403);
    const response = await fetch(`${origin}/start`, { method: "POST", headers: signed });
    expect(await response.json()).toEqual({ success: true, data: { authorizationUrl } });
    expect(mocks.start).toHaveBeenCalledExactlyOnceWith({ tenantId: "workspace-a", userId: "owner", authSessionVersion: 5 });
    expect(response.headers.get("set-cookie")).toContain(cookie);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax");
  });

  it("requires the binding cookie and returns only a fixed status on callback", async () => {
    const callback = `${origin}/callback?code=fixture-code&state=${state}&tenantId=other&returnTo=https://elsewhere.test`;
    const failure = await fetch(callback, { redirect: "manual" });
    expect(failure.headers.get("location")).toBe("https://portal.example.test/social?youtube=error");
    expect(mocks.complete).not.toHaveBeenCalled();
    const success = await fetch(callback, { redirect: "manual", headers: { Cookie: cookie } });
    expect(success.headers.get("location")).toBe("https://portal.example.test/social?youtube=connected");
    expect(success.headers.get("referrer-policy")).toBe("no-referrer");
    expect(success.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce, code: "fixture-code" });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: "workspace-a", resourceId: "yt-account" }));
  });

  it("rejects a plain sibling-domain nonce on HTTPS and ignores it beside the host cookie", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const callback = `${origin}/callback?code=fixture-code&state=${state}`;
    const plain = `nx_youtube_oauth_${state}=${browserNonce}`;
    const rejected = await fetch(callback, { redirect: "manual", headers: { Cookie: plain } });
    expect(rejected.headers.get("location")).toBe("https://portal.example.test/social?youtube=error");
    expect(mocks.complete).not.toHaveBeenCalled();
    const accepted = await fetch(callback, { redirect: "manual", headers: { Cookie: `${plain}; ${cookie}` } });
    expect(accepted.headers.get("location")).toBe("https://portal.example.test/social?youtube=connected");
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce, code: "fixture-code" });
  });

  it("rejects duplicate host cookies rather than choosing an arbitrary browser binding", async () => {
    const result = await fetch(`${origin}/callback?code=fixture-code&state=${state}`, { redirect: "manual", headers: { Cookie: `${cookie}; ${cookie}` } });
    expect(result.headers.get("location")).toBe("https://portal.example.test/social?youtube=error");
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("permits the plain cookie only on explicitly local nonproduction HTTP", async () => {
    vi.stubEnv("NODE_ENV", "test"); mocks.api.mockResolvedValue("http://127.0.0.1:3001");
    const callback = `${origin}/callback?code=fixture-code&state=${state}`;
    const plain = `nx_youtube_oauth_${state}=${browserNonce}`;
    await fetch(callback, { redirect: "manual", headers: { Cookie: plain } });
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce, code: "fixture-code" });
    mocks.complete.mockClear(); mocks.api.mockResolvedValue("http://outside.example.test");
    await fetch(callback, { redirect: "manual", headers: { Cookie: plain } });
    expect(mocks.complete).not.toHaveBeenCalled();
    mocks.api.mockResolvedValue("http://127.0.0.1:3001"); vi.stubEnv("NODE_ENV", "production");
    await fetch(callback, { redirect: "manual", headers: { Cookie: plain } });
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});
