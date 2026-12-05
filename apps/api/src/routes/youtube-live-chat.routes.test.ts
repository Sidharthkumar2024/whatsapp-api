import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ actor: vi.fn(), overview: vi.fn(), save: vi.fn(), handoff: vi.fn(), authorize: vi.fn() }));
vi.mock("../middleware/auth", () => ({ requireAuth: ((req: RequestWithAuth, _res, next) => {
  if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
  Object.assign(req, { tenantId: "tenant", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", platformRole: req.header("test-platform-role"), authSessionVersion: 3, impersonating: req.header("test-impersonating") === "true" }); next();
}) satisfies RequestHandler, requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler }));
vi.mock("../services/socialCommentActor.service", () => ({ assertSocialCommentActor: m.actor }));
vi.mock("../services/youtubeLiveChat.service", () => ({ youtubeLiveOverview: m.overview, saveYouTubeLiveSettings: m.save, handoffYouTubeLiveReceipt: m.handoff }));
vi.mock("../services/socialYouTubeOAuth.service", () => ({ startYouTubeOAuth: m.authorize, YOUTUBE_OAUTH_TTL_SECONDS: 600 }));
import router from "./youtube-live-chat.routes";
let server: Server, origin: string;
const headers = { Authorization: "Bearer fixture", "Content-Type": "application/json" };
const body = { videoId: "video000001", enabled: false, dailyCap: 20, rules: [], expectedRevision: 0 };
beforeAll(async () => { const app = express(); app.use(express.json()); app.use(router); app.use(((error, _req, res, _next) => { res.status(error.statusCode ?? 400).json({ success: false }); }) satisfies ErrorRequestHandler); server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve)); origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`; });
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.overview.mockResolvedValue({ accounts: [], settings: [], receipts: [], featureEnabled: false }); m.save.mockResolvedValue({ id: "settings" }); });
it("requires sign-in and Social permissions even for stored live-chat history", async () => {
  expect((await fetch(origin)).status).toBe(401); expect((await fetch(origin, { headers: { ...headers, "test-role": "AGENT" } })).status).toBe(403); expect(m.overview).not.toHaveBeenCalled();
  const result = await fetch(origin, { headers }); expect(result.headers.get("cache-control")).toBe("no-store"); expect((await result.json()).data.featureEnabled).toBe(false);
});
it("rejects injected tenant, liveChatId, foreign rule fields and unsupported DM delivery", async () => {
  for (const extra of [{ tenantId: "foreign" }, { liveChatId: "foreign-room" }, { private: true }]) expect((await fetch(origin + "/accounts/owned/settings", { method: "PUT", headers, body: JSON.stringify({ ...body, ...extra }) })).status).toBe(400);
  expect(m.save).not.toHaveBeenCalled();
});
it("passes the authenticated actor only and preserves a service's foreign-account denial", async () => {
  m.save.mockRejectedValueOnce(new ApiError(ErrorCodes.NOT_FOUND, 404, "Saved channel not found"));
  expect((await fetch(origin + "/accounts/foreign/settings", { method: "PUT", headers, body: JSON.stringify(body) })).status).toBe(404);
  expect(m.save).toHaveBeenCalledWith({ tenantId: "tenant", userId: "owner", authSessionVersion: 3, platformSessionId: undefined }, "foreign", expect.objectContaining(body), expect.anything());
});
it.each(["settings", "authorize", "handoff"])("blocks impersonated %s effects before service work", async operation => {
  const path = operation === "handoff" ? "/receipts/r/handoff" : `/accounts/a/${operation}`;
  expect((await fetch(origin + path, { method: operation === "settings" ? "PUT" : "POST", headers: { ...headers, "test-impersonating": "true" }, body: "{}" })).status).toBe(403);
  for (const fn of [m.save, m.handoff, m.authorize]) expect(fn).not.toHaveBeenCalled();
});
it("previews enabled keyword rules with no provider or settings effect", async () => {
  const result = await fetch(origin + "/preview", { method: "POST", headers, body: JSON.stringify({ rules: [{ key: "price", name: "Price", enabled: true, matchType: "EXACT", keywords: ["price"], replyText: "Approved reply", priority: 0 }], text: "Price" }) });
  expect(await result.json()).toEqual({ success: true, data: { matched: "price", replyText: "Approved reply", sent: false } }); expect(m.save).not.toHaveBeenCalled(); expect(m.authorize).not.toHaveBeenCalled();
});
it("requests the live purpose with an HttpOnly browser nonce and no other scope intent", async () => {
  m.authorize.mockResolvedValue({ authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth", state: "state", browserNonce: "nonce", secure: true });
  const result = await fetch(origin + "/accounts/owned/authorize", { method: "POST", headers, body: "{}" });
  expect(m.authorize).toHaveBeenCalledWith({ tenantId: "tenant", userId: "owner", authSessionVersion: 3, platformSessionId: undefined }, { liveChatAccountId: "owned" });
  expect(result.headers.get("set-cookie")).toContain("__Host-nx_youtube_oauth_state=nonce"); expect(result.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax");
});
it.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("platform %s cannot mutate lowercase or case-alias live routes", async role => {
  const h = { ...headers, "test-role": "SUPER_ADMIN", "test-platform-role": role };
  for (const [method, path] of [["PUT", "/accounts/a/settings"], ["PUT", "/ACCOUNTS/a/SETTINGS"], ["POST", "/accounts/a/authorize"], ["POST", "/RECEIPTS/r/HANDOFF"], ["POST", "/PREVIEW"]]) expect((await fetch(origin + path, { method, headers: h, body: "{}" })).status).toBe(403);
  for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled();
});
