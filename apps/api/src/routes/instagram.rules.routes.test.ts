import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes, Permissions, type UserRole } from "@nexaflow/shared";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";

const m = vi.hoisted(() => ({ summary: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), audit: vi.fn(), ruleFind: vi.fn() }));
vi.mock("@nexaflow/db", async original => {
  const actual = await original<typeof import("@nexaflow/db")>();
  return { ...actual, prisma: { ...actual.prisma, instagramAutoReply: { ...actual.prisma.instagramAutoReply, findFirst: m.ruleFind } } };
});
vi.mock("../services/commentAutomationSummary.service", () => ({ getCommentAutomationSummary: m.summary }));
vi.mock("../services/instagram.service", () => ({
  IG_MATCH_TYPES: ["CONTAINS", "EXACT", "ANY", "AI_INTENT"], IG_REPLY_VIA: ["DM", "COMMENT"], IG_TRIGGERS: ["DM", "COMMENT"],
  createRule: m.create, deleteRule: m.remove, disconnectAccount: vi.fn(), getAccount: vi.fn(), listRules: vi.fn(),
  parseInstagramWebhook: vi.fn(), previewMatch: vi.fn(), processInstagramEvents: vi.fn(), updateRule: m.update, upsertAccount: vi.fn(),
}));
vi.mock("../services/commentAutomation.service", () => ({
  COMMENT_PLATFORMS: ["INSTAGRAM", "FACEBOOK", "ALL"], handleCommentEvents: vi.fn(), listCommentReplies: vi.fn(), listRecentPosts: vi.fn(), parseInstagramComments: vi.fn(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/whatsappWebhook.service", () => ({ verifyMetaSignature: vi.fn() }));
vi.mock("../services/platformSettings.service", () => ({ getMetaAppCredentials: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const role = req.get("x-fixture-role");
    if (!role) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
    Object.assign(req, { userId: "signed-in-operator", userRole: role as UserRole, tenantId: req.get("x-fixture-tenant") });
    const permissions = req.get("x-fixture-permissions");
    if (permissions) req.customRole = { permissions: JSON.parse(permissions) } as RequestWithAuth["customRole"];
    next();
  },
  requireTenantScope: (req: RequestWithAuth, _res: Response, next: NextFunction) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.FORBIDDEN, 403, "Workspace required.")),
}));
import router from "./instagram.routes";

let server: Server;
let origin: string;
const headers = { "x-fixture-role": "BUSINESS_ADMIN", "x-fixture-tenant": "owned-workspace", "Content-Type": "application/json" };
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api/v1/instagram", router);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ success: false });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Instagram route fixture did not start.");
  origin = `http://127.0.0.1:${address.port}/api/v1/instagram`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  m.summary.mockResolvedValue({ recordedComments: 12, successfulRuns: 7, failedRuns: 3 });
  m.update.mockResolvedValue({ id: "rule-a", enabled: true, trigger: "COMMENT", matchType: "AI_INTENT" });
  m.ruleFind.mockResolvedValue({ continuationType: "NONE" });
});

it("requires authenticated workspace management before reading recorded counts", async () => {
  expect((await fetch(`${origin}/rules/summary`)).status).toBe(401);
  expect((await fetch(`${origin}/rules/summary`, { headers: { "x-fixture-role": "BUSINESS_ADMIN" } })).status).toBe(403);
  expect((await fetch(`${origin}/rules/summary`, { headers: { ...headers, "x-fixture-role": "AGENT" } })).status).toBe(403);
  expect(m.summary).not.toHaveBeenCalled();
});

it("returns the exact documented count shape for the authenticated tenant without caching", async () => {
  const response = await fetch(`${origin}/rules/summary?tenantId=foreign-workspace`, { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ success: true, data: { recordedComments: 12, successfulRuns: 7, failedRuns: 3 } });
  expect(m.summary).toHaveBeenCalledExactlyOnceWith("owned-workspace");
});

it("propagates disabled-channel and storage errors instead of returning success with zero", async () => {
  m.summary.mockRejectedValueOnce(new ApiError(ErrorCodes.FORBIDDEN, 403, "Channel unavailable."));
  const disabled = await fetch(`${origin}/rules/summary`, { headers }); expect(disabled.status).toBe(403);
  m.summary.mockRejectedValueOnce(new Error("Database unavailable"));
  const unavailable = await fetch(`${origin}/rules/summary`, { headers }); expect(unavailable.status).toBe(500);
  expect(await unavailable.json()).toEqual({ success: false });
});

it("PATCH accepts every current editor field and obtains the tenant only from auth", async () => {
  const body = { name: "Edited comment rule", trigger: "COMMENT", replyVia: "DM", matchType: "AI_INTENT", keywords: [], responseText: "Your reply", enabled: true, order: 4, platform: "FACEBOOK", postIds: ["post_a"], publicReply: "Check your inbox", publicReplyVariants: ["I sent the details."], oncePerSender: true, intent: "Wants a quote", waNumberId: null, waText: null };
  const response = await fetch(`${origin}/rules/rule-a`, { method: "PATCH", headers, body: JSON.stringify({ ...body, tenantId: "foreign-workspace" }) });
  expect(response.status).toBe(200);
  expect(m.update).toHaveBeenCalledExactlyOnceWith("owned-workspace", "rule-a", body);
  expect(m.ruleFind).toHaveBeenCalledExactlyOnceWith({ where: { id: "rule-a", tenantId: "owned-workspace" }, select: { continuationType: true } });
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "owned-workspace", userId: "signed-in-operator", resourceId: "rule-a" }));
});

it.each([
  { reason: "empty", publicReplyVariants: [" "] },
  { reason: "oversized", publicReplyVariants: ["X".repeat(501)] },
  { reason: "too many", publicReplyVariants: ["One", "Two", "Three", "Four", "Five"] },
])("rejects $reason rotation variants before modifying a rule", async ({ publicReplyVariants }) => {
  const response = await fetch(`${origin}/rules/rule-a`, { method: "PATCH", headers, body: JSON.stringify({ publicReplyVariants }) });
  expect(response.status).toBe(400);
  expect(m.update).not.toHaveBeenCalled();
});

it("acknowledges a deleted rule in the standard client response format", async () => {
  const response = await fetch(`${origin}/rules/rule-a`, { method: "DELETE", headers });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true, data: null });
  expect(m.remove).toHaveBeenCalledExactlyOnceWith("owned-workspace", "rule-a");
  expect(m.ruleFind).toHaveBeenCalledExactlyOnceWith({ where: { id: "rule-a", tenantId: "owned-workspace" }, select: { continuationType: true } });
});

it("rejects a non-boolean once-per-sender value before updating a rule", async () => {
  const response = await fetch(`${origin}/rules/rule-a`, { method: "PATCH", headers, body: JSON.stringify({ oncePerSender: "true" }) });
  expect(response.status).toBe(400);
  expect(m.update).not.toHaveBeenCalled();
});

it.each(["PATCH", "DELETE"])("requires native AI management before %s of an existing continuation rule", async method => {
  m.ruleFind.mockResolvedValue({ continuationType: "AI_AGENT" });
  const restricted = { ...headers, "x-fixture-permissions": JSON.stringify([Permissions.TEAM_MANAGE]) };
  const response = await fetch(`${origin}/rules/rule-a?tenantId=foreign-workspace`, { method, headers: restricted, ...(method === "PATCH" ? { body: JSON.stringify({ name: "Changed title" }) } : {}) });
  expect(response.status).toBe(403);
  expect(m.ruleFind).toHaveBeenCalledExactlyOnceWith({ where: { id: "rule-a", tenantId: "owned-workspace" }, select: { continuationType: true } });
  expect(m.update).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
});

it("requires flow publishing permission before creating a visual continuation rule", async () => {
  const response = await fetch(`${origin}/rules`, { method: "POST", headers: { ...headers, "x-fixture-permissions": JSON.stringify([Permissions.TEAM_MANAGE]) },
    body: JSON.stringify({ name: "Flow continuation", trigger: "COMMENT", replyVia: "DM", responseText: "Reply to continue", continuationType: "VISUAL_FLOW", continuationTargetId: "ckfixture00000000000000001" }) });
  expect(response.status).toBe(403);
  expect(m.create).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
});
