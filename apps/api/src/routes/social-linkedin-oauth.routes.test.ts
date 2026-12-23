import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const mocks = vi.hoisted(() => ({ start: vi.fn(), complete: vi.fn(), audit: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
    Object.assign(req, {
      tenantId: "workspace-a", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN",
      authSessionVersion: 5, platformSessionId: "browser-session", impersonating: req.header("test-impersonating") === "true",
    });
    next();
  }) satisfies RequestHandler,
  requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler,
}));
vi.mock("../services/socialLinkedInOAuth.service", () => ({
  startLinkedInOAuth: mocks.start, completeLinkedInOAuth: mocks.complete,
  linkedinOAuthEnabled: async () => true,
  linkedinOAuthRedirect: async (outcome: string) => `https://portal.example.test/social?linkedin=${outcome}`,
  LINKEDIN_OAUTH_NONCE: /^[A-Za-z0-9_-]{43}$/, LINKEDIN_OAUTH_TTL_SECONDS: 600,
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: mocks.audit }));

import router from "./social-linkedin-oauth.routes";

const signed = { Authorization: "Bearer fixture" };
const state = "y".repeat(43);
const browserNonce = "x".repeat(43);
const authorizationUrl = `https://www.linkedin.com/oauth/v2/authorization?state=${state}`;
const cookie = `__Host-nx_linkedin_oauth_${state}=${browserNonce}`;
let server: Server;
let origin: string;

beforeAll(async () => {
  const app = express();
  const errors: ErrorRequestHandler = (error, _req, res, _next) => { res.status(error.statusCode ?? 500).json({ success: false }); };
  app.use("/api/v1/social/linkedin/oauth", router, errors);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/social/linkedin/oauth`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.start.mockResolvedValue({ authorizationUrl, state, browserNonce, secure: true });
  mocks.complete.mockResolvedValue({ accountId: "linkedin-account", tenantId: "workspace-a", userId: "owner" });
});

describe("LinkedIn OAuth routes", () => {
  it("gates availability and authorization to social managers and blocks impersonation", async () => {
    expect((await fetch(`${origin}/enabled`)).status).toBe(401);
    expect((await fetch(`${origin}/start`, { method: "POST", headers: { ...signed, "test-role": "AGENT" } })).status).toBe(403);
    expect((await fetch(`${origin}/start`, { method: "POST", headers: { ...signed, "test-impersonating": "true" } })).status).toBe(403);
    expect(await (await fetch(`${origin}/enabled`, { headers: signed })).json()).toEqual({ success: true, data: { enabled: true } });
    const response = await fetch(`${origin}/start`, { method: "POST", headers: signed });
    expect(await response.json()).toEqual({ success: true, data: { authorizationUrl } });
    expect(response.headers.get("set-cookie")).toContain(`${cookie}; Max-Age=600; Path=/;`);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax");
    expect(mocks.start).toHaveBeenCalledExactlyOnceWith({
      tenantId: "workspace-a", userId: "owner", authSessionVersion: 5, platformSessionId: "browser-session",
    });
  });

  it("requires the state-bound cookie and redirects without echoing data from LinkedIn", async () => {
    const callback = `${origin}/callback?state=${state}&code=provider-code&returnTo=https://other.example.test`;
    const missing = await fetch(callback, { redirect: "manual" });
    expect(missing.headers.get("location")).toBe("https://portal.example.test/social?linkedin=error");
    expect(mocks.complete).not.toHaveBeenCalled();
    const response = await fetch(callback, { headers: { Cookie: cookie }, redirect: "manual" });
    expect(response.headers.get("location")).toBe("https://portal.example.test/social?linkedin=connected");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith({ state, browserNonce, code: "provider-code" });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: "workspace-a", resourceId: "linkedin-account" }));
  });

  it("clears the binding without creating a connection after a declined consent", async () => {
    const response = await fetch(`${origin}/callback?state=${state}&error=user_cancelled_authorize`, { headers: { Cookie: cookie }, redirect: "manual" });
    expect(response.headers.get("location")).toBe("https://portal.example.test/social?linkedin=error");
    expect(response.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});
