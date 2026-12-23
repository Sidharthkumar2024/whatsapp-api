import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ actor: vi.fn(), overview: vi.fn(), settings: vi.fn(), rule: vi.fn(), handoff: vi.fn(), remove: vi.fn(), authorize: vi.fn() }));
vi.mock("../middleware/auth", () => ({ requireAuth: ((req: RequestWithAuth, _res, next) => {
  if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
  Object.assign(req, { tenantId: "tenant-a", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", platformRole: req.header("test-platform-role"), authSessionVersion: 3, impersonating: req.header("test-impersonating") === "true" }); next();
}) satisfies RequestHandler, requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler }));
vi.mock("../services/socialCommentActor.service", () => ({ assertSocialCommentActor: m.actor }));
vi.mock("../services/socialCommentAutomation.service", () => ({ socialCommentOverview: m.overview, saveSocialCommentSettings: m.settings, saveSocialCommentRule: m.rule, handoffSocialComment: m.handoff, deleteSocialCommentData: m.remove }));
vi.mock("../services/socialYouTubeOAuth.service", () => ({ startYouTubeOAuth: m.authorize, YOUTUBE_OAUTH_TTL_SECONDS: 600 }));
import router from "./social-comment-automation.routes";
let server: Server, origin: string;
const headers = { Authorization: "Bearer fixture", "Content-Type": "application/json" };
beforeAll(async () => { const app = express(); app.use(express.json()); app.use(router); app.use(((error, _req, res, _next) => { res.status(error.statusCode ?? 400).json({ success: false }); }) satisfies ErrorRequestHandler); server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve)); origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`; });
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.overview.mockResolvedValue({ accounts: [], receipts: [], featureEnabled: false }); m.settings.mockResolvedValue({ id: "settings" }); m.rule.mockResolvedValue({ id: "rule" }); });
it("requires normal sign-in and Social management role", async () => {
  expect((await fetch(origin)).status).toBe(401); expect((await fetch(origin, { headers: { ...headers, "test-role": "AGENT" } })).status).toBe(403); expect(m.overview).not.toHaveBeenCalled();
  const response = await fetch(origin, { headers }); expect(response.headers.get("cache-control")).toBe("no-store"); expect((await response.json()).data.featureEnabled).toBe(false);
});
it("never accepts tenant or policy fields outside the strict settings contract", async () => {
  const body = { enabled: false, allOwnVideos: false, videoIds: [], dailyCap: 10, expectedRevision: 0, tenantId: "foreign" };
  expect((await fetch(`${origin}/accounts/a/settings`, { method: "PUT", headers, body: JSON.stringify(body) })).status).toBe(400); expect(m.settings).not.toHaveBeenCalled();
});
it.each(["settings", "rules", "authorize", "handoff", "delete"])("blocks impersonated %s effects", async operation => {
  const path = operation === "handoff" ? "/receipts/r/handoff" : operation === "delete" ? "/accounts/a/data" : `/accounts/a/${operation}`;
  const method = operation === "settings" ? "PUT" : operation === "delete" ? "DELETE" : "POST";
  expect((await fetch(`${origin}${path}`, { method, headers: { ...headers, "test-impersonating": "true" }, body: method === "DELETE" ? undefined : "{}" })).status).toBe(403);
  for (const mock of [m.settings, m.rule, m.authorize, m.handoff, m.remove]) expect(mock).not.toHaveBeenCalled();
});
it("dry-runs deterministic text only with no provider or policy mutation", async () => {
  const response = await fetch(`${origin}/test`, { method: "POST", headers, body: JSON.stringify({ rule: { name: "Pricing", matchType: "CONTAINS", keywords: ["price"], replyText: "See our pricing.", expectedRevision: 0 }, text: "price please" }) });
  expect(await response.json()).toEqual({ success: true, data: { matches: true, replyText: "See our pricing.", sent: false } }); expect(m.actor).toHaveBeenCalled(); expect(m.authorize).not.toHaveBeenCalled(); expect(m.rule).not.toHaveBeenCalled();
});
it("uses the exact actor/account and HttpOnly PKCE binding cookie for explicit authorization", async () => {
  m.authorize.mockResolvedValue({ authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth", state: "state", browserNonce: "nonce", secure: true });
  const response = await fetch(`${origin}/accounts/account/authorize`, { method: "POST", headers, body: "{}" });
  expect(m.authorize).toHaveBeenCalledWith({ tenantId: "tenant-a", userId: "owner", authSessionVersion: 3, platformSessionId: undefined }, { commentAccountId: "account" });
  expect(response.headers.get("set-cookie")).toContain("__Host-nx_youtube_oauth_state=nonce"); expect(response.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax");
});

it.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("platform %s cannot enter a new comment effect before service/provider work", async role => {
  const h = { ...headers, "test-role": "SUPER_ADMIN", "test-platform-role": role };
  for (const [method, path] of [["PUT", "/accounts/a/settings"], ["POST", "/accounts/a/rules"], ["PATCH", "/accounts/a/rules/r"], ["POST", "/accounts/a/authorize"], ["POST", "/receipts/r/handoff"], ["DELETE", "/accounts/a/data"], ["POST", "/test"]]) {
    expect((await fetch(origin + path, { method, headers: h, ...(method !== "DELETE" ? { body: "{}" } : {}) })).status, `${role} ${path}`).toBe(403);
  }
  for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled();
  expect((await fetch(origin, { headers: h })).status).toBe(200); expect(m.overview).toHaveBeenCalledOnce();
});
it.each(["OWNER", undefined])("platform %s keeps Owner/legacy comment mutation reachability", async role => { const h = { ...headers, "test-role": "SUPER_ADMIN", ...(role ? { "test-platform-role": role } : {}) }; expect((await fetch(`${origin}/accounts/a/settings`, { method: "PUT", headers: h, body: JSON.stringify({ enabled: false, allOwnVideos: true, videoIds: [], dailyCap: 10, expectedRevision: 0 }) })).status).toBe(200); expect(m.settings).toHaveBeenCalledOnce(); });
