import express, { type Request, type Response, type NextFunction } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@nexaflow/shared";

const effects = vi.hoisted(() => ({ key: vi.fn(), factor: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { userId: "owner", tenantId: "customer", userRole: "BUSINESS_ADMIN", impersonating: req.get("x-test-support") === "true" }); next();
  },
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/apiKey.service", () => ({
  createApiKey: effects.key, updateApiKey: effects.key, revokeApiKey: effects.key,
  listApiKeys: async () => [], getApiUsageSummary: vi.fn(), listApiRequestLogs: vi.fn(),
}));
vi.mock("../services/twoFactor.service", () => ({
  beginEnrollment: effects.factor, confirmEnrollment: effects.factor, beginEmailEnrollment: effects.factor,
  confirmEmailEnrollment: effects.factor, disable: effects.factor, regenerateRecoveryCodes: effects.factor,
  sendEmailOtpForUser: effects.factor, getStatus: async () => ({ enabled: true }),
}));
vi.mock("../services/signInSecurity.service", () => ({ clearTrustedDevices: vi.fn() }));
vi.mock("../services/securityNotifications.service", () => ({ sendSecurityAlert: vi.fn() }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
import keys from "./api-keys.routes";
import factors from "./two-factor.routes";

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express(); app.use(express.json());
  // Mount without the application's global guard: the routers must protect
  // their credential boundary when mounted or reused independently, too.
  app.use("/api/v1/api-keys", keys); app.use("/api/v1/2fa", factors);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => res.status(error.statusCode ?? 500).json({ message: error.message }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Missing fixture server");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.clearAllMocks();
  effects.key.mockResolvedValue({ apiKey: { id: "key" }, id: "key", secret: "synthetic-only-key" });
  effects.factor.mockResolvedValue([]);
});

const mutations: [string, string, object][] = [
  ["POST", "/api/v1/api-keys", { name: "Support key" }],
  ["PATCH", "/api/v1/api-keys/key", { expiresAt: null }],
  ["DELETE", "/api/v1/api-keys/key", {}],
  ["POST", "/api/v1/2fa/enroll", {}],
  ["POST", "/api/v1/2fa/enroll/confirm", { token: "123456" }],
  ["POST", "/api/v1/2fa/enroll/email", {}],
  ["POST", "/api/v1/2fa/enroll/email/confirm", { token: "123456" }],
  ["POST", "/api/v1/2fa/email/send-code", {}],
  ["POST", "/api/v1/2fa/disable", { token: "123456" }],
  ["POST", "/api/v1/2fa/recovery-codes/regenerate", {}],
];
function request(method: string, path: string, body: object, support: boolean) {
  return fetch(base + path, { method, headers: { "Content-Type": "application/json", "x-test-support": String(support) }, body: JSON.stringify(body) });
}
describe("support cannot mutate persistent account credentials", () => {
  it.each(mutations)("rejects %s %s before any credential side effect", async (method, path, body) => {
    expect((await request(method, path, body, true)).status).toBe(403);
    expect(effects.key).not.toHaveBeenCalled(); expect(effects.factor).not.toHaveBeenCalled();
  });
  it("preserves owner key creation and recovery-code rotation", async () => {
    expect((await request("POST", "/api/v1/api-keys", { name: "Owner integration" }, false)).status).toBe(201);
    expect((await request("POST", "/api/v1/2fa/recovery-codes/regenerate", {}, false)).status).toBe(200);
    expect(effects.key).toHaveBeenCalledOnce(); expect(effects.factor).toHaveBeenCalledOnce();
  });
  it("preserves support reads and applies the guard to case variants", async () => {
    expect((await fetch(base + "/api/v1/2fa/status", { headers: { "x-test-support": "true" } })).status).toBe(200);
    expect((await request("POST", "/API/V1/API-KEYS/", { name: "Case variant" }, true)).status).toBe(403);
  });
});
