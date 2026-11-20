import type { Server } from "node:http";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const mocks = vi.hoisted(() => ({ createProvider: vi.fn(), updateProvider: vi.fn() }));

vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required."));
    Object.assign(req, {
      tenantId: "signed-workspace",
      userId: "signed-admin",
      userRole: req.header("test-role") ?? "BUSINESS_ADMIN",
      actorUserId: req.header("test-support-actor"),
      impersonating: req.header("test-impersonation") === "yes",
    });
    next();
  }) satisfies RequestHandler,
}));
vi.mock("../services/aiProviderHub.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/aiProviderHub.service")>(),
  ...mocks,
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: vi.fn() }));
vi.mock("../services/aiProviderKeyLog.service", () => ({ listKeyEvents: vi.fn(), logKeyEvent: vi.fn() }));

import router from "./ai-providers.routes";

let server: Server;
let url: string;
const signedIn = { "Content-Type": "application/json", Authorization: "Bearer test" };
const create = { provider: "OPENAI", label: "Workspace provider", modules: ["AI_AGENTS"] };

beforeAll(async () => {
  const app = express();
  app.use(express.json(), router);
  const errors: ErrorRequestHandler = (err: ApiError, _req, res, _next) => {
    res.status(err.statusCode ?? 500).json({ success: false });
  };
  app.use(errors);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createProvider.mockResolvedValue({ id: "provider", kind: "TEXT", ...create });
  mocks.updateProvider.mockResolvedValue({ id: "provider", kind: "TEXT", ...create, modules: [] });
});

describe("workspace AI provider module writes", () => {
  it("accepts a module preference and an empty selection using the signed-in workspace", async () => {
    const response = await fetch(url, { method: "POST", headers: signedIn, body: JSON.stringify({ ...create, tenantId: "foreign" }) });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { modules: ["AI_AGENTS"] } });
    const ctx = { scope: "CUSTOMER", tenantId: "signed-workspace" };
    expect(mocks.createProvider).toHaveBeenCalledExactlyOnceWith(ctx, { ...create, createdByUserId: "signed-admin" });

    const updated = await fetch(`${url}/provider`, { method: "PATCH", headers: signedIn, body: JSON.stringify({ modules: [] }) });
    expect(await updated.json()).toMatchObject({ data: { modules: [] } });
    expect(mocks.updateProvider).toHaveBeenCalledExactlyOnceWith(ctx, "provider", { modules: [] });
  });

  it("blocks support and impersonation from writing or clearing module preferences", async () => {
    for (const headers of [
      { ...signedIn, "test-support-actor": "platform-operator" },
      { ...signedIn, "test-impersonation": "yes" },
      { ...signedIn, "test-role": "AGENT" },
    ]) {
      const created = await fetch(url, { method: "POST", headers, body: JSON.stringify(create) });
      const updated = await fetch(`${url}/provider`, { method: "PATCH", headers, body: JSON.stringify({ modules: null }) });
      expect(created.status).toBe(403);
      expect(updated.status).toBe(403);
    }
    expect(mocks.createProvider).not.toHaveBeenCalled();
    expect(mocks.updateProvider).not.toHaveBeenCalled();
  });
});
