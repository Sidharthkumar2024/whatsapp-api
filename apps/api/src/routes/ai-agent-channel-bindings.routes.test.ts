import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import routes from "./ai-agents.routes";

const m = vi.hoisted(() => ({ options: vi.fn(), list: vi.fn(), replace: vi.fn(), audit: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {} }));
// Fixture authentication supplies an already-verified context; real RBAC is used.
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (req: Request & { userId?: string; tenantId?: string }, _res: Response, next: NextFunction) => {
    if (!req.userId) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
    if (!req.tenantId) return next(new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required."));
    next();
  },
}));
vi.mock("../services/features.service", () => ({ requireFeature: () => (req: Request, _res: Response, next: NextFunction) =>
  next(req.get("x-feature-disabled") === "1" ? new ApiError(ErrorCodes.FORBIDDEN, 403, "Feature disabled.") : undefined) }));
vi.mock("../services/aiAgentChannelBinding.service", () => ({
  NATIVE_AI_CHANNELS: ["INSTAGRAM", "FACEBOOK", "WEBCHAT"],
  listNativeChannelOptions: m.options, listNativeChannelBindings: m.list, replaceNativeChannelBindings: m.replace,
}));
vi.mock("../services/conversationTemplate.service", () => ({ listApprovedTextTemplates: async () => [] }));
vi.mock("../services/aiAgent.service", () => ({}));
vi.mock("../services/aiAgentRunner.service", () => ({}));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    const authenticated = req.get("x-anonymous") !== "1";
    Object.assign(req, {
      userId: authenticated ? "operator-a" : undefined,
      userRole: authenticated ? req.get("x-role") ?? UserRole.BUSINESS_ADMIN : undefined,
      tenantId: req.get("x-no-tenant") === "1" ? undefined : "tenant-a",
      ...(req.get("x-custom-readonly") === "1" ? { customRole: { permissions: [Permissions.CONTACT_READ] } } : {}),
    });
    next();
  });
  app.use("/api/v1/ai-agents", routes);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).end();
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Binding route fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1/ai-agents`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  m.options.mockResolvedValue({ options: [] });
  m.list.mockResolvedValue({ bindings: [] });
  m.replace.mockResolvedValue({ bindings: [] });
});
const save = (body: unknown, headers: Record<string, string> = {}) => fetch(`${base}/bot-a/channel-bindings`, {
  method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
});

it.each([UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD])("allows %s to read and explicitly save only their authenticated tenant", async role => {
  expect((await fetch(`${base}/channel-options?tenantId=tenant-b`, { headers: { "x-role": role } })).status).toBe(200);
  expect(m.options).toHaveBeenCalledExactlyOnceWith("tenant-a", "aiAgents", { tenantId: "tenant-a", userId: "operator-a", impersonating: false });
  expect((await fetch(`${base}/bot-a/channel-bindings?tenantId=tenant-b`, { headers: { "x-role": role } })).status).toBe(200);
  expect(m.list).toHaveBeenCalledExactlyOnceWith("tenant-a", "bot-a", { tenantId: "tenant-a", userId: "operator-a", impersonating: false });
  expect(m.replace).not.toHaveBeenCalled();
  const binding = { channel: "INSTAGRAM", accountId: "ig-a", enabled: true };
  expect((await save({ bindings: [binding] }, { "x-role": role })).status).toBe(200);
  expect(m.replace).toHaveBeenCalledExactlyOnceWith("tenant-a", "bot-a", [binding], { tenantId: "tenant-a", userId: "operator-a", impersonating: false });
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", userId: "operator-a", resource: "AiAgentChannelBinding", resourceId: "bot-a" }));
});

it.each([UserRole.AGENT, UserRole.WHITE_LABEL_ADMIN])("blocks %s from managing child/customer bindings through this API", async role => {
  const headers = { "x-role": role };
  expect((await fetch(`${base}/channel-options`, { headers })).status).toBe(403);
  expect((await fetch(`${base}/bot-a/channel-bindings`, { headers })).status).toBe(403);
  expect((await save({ bindings: [] }, headers)).status).toBe(403);
  expect(m.options).not.toHaveBeenCalled(); expect(m.list).not.toHaveBeenCalled(); expect(m.replace).not.toHaveBeenCalled();
});

it("requires a tenant even for a platform administrator and honors trimmed custom permissions", async () => {
  expect((await fetch(`${base}/channel-options`, { headers: { "x-anonymous": "1" } })).status).toBe(401);
  expect((await fetch(`${base}/channel-options`, { headers: { "x-role": UserRole.SUPER_ADMIN, "x-no-tenant": "1" } })).status).toBe(400);
  expect((await save({ bindings: [] }, { "x-custom-readonly": "1" })).status).toBe(403);
  expect((await save({ bindings: [] }, { "x-feature-disabled": "1" })).status).toBe(403);
  expect(m.replace).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
});

it.each([
  { bindings: [{ channel: "WHATSAPP", accountId: "number-a", enabled: true }] },
  { bindings: [{ channel: "INSTAGRAM", accountId: "", enabled: true }] },
  { bindings: [{ channel: "INSTAGRAM", accountId: "ig-a", enabled: "true" }] },
  { bindings: [], tenantId: "tenant-b" },
])("rejects malformed or tenant-overriding binding requests", async body => {
  expect((await save(body)).status).toBe(400);
  expect(m.replace).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
});

it("defaults omitted enabled to off and retains service ownership/conflict errors", async () => {
  expect((await save({ bindings: [{ channel: "WEBCHAT", accountId: "tenant-a" }] })).status).toBe(200);
  expect(m.replace).toHaveBeenCalledWith("tenant-a", "bot-a", [{ channel: "WEBCHAT", accountId: "tenant-a", enabled: false }], { tenantId: "tenant-a", userId: "operator-a", impersonating: false });
  m.audit.mockClear();
  m.replace.mockRejectedValueOnce(new ApiError(ErrorCodes.CONFLICT, 409, "Account belongs to another bot."));
  expect((await save({ bindings: [] })).status).toBe(409);
  expect(m.audit).not.toHaveBeenCalled();
});
