import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import router from "./flows.routes";

const mocks = vi.hoisted(() => ({ findFlow: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { chatbotFlow: { findFirst: mocks.findFlow } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

const savedNodes = [
  { id: "start", type: "START", next: "reply" },
  { id: "reply", type: "MESSAGE", config: { text: "Saved reply" } },
];

let server: Server;
let url: string;

beforeAll(async () => {
  mocks.findFlow.mockImplementation(async ({ where }) =>
    where.tenantId === "tenant-a" ? { nodes: JSON.stringify(savedNodes), edges: null } : null,
  );
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, {
      tenantId: req.get("x-test-tenant"),
      userId: "tester",
      userRole: req.get("x-test-role") ?? UserRole.BUSINESS_ADMIN,
    });
    next();
  });
  app.use("/flows", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Flow HTTP fixture did not start.");
  url = `http://127.0.0.1:${address.port}/flows/flow-a/test-run`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function testRun(body: Record<string, unknown>, tenant = "tenant-a", role: UserRole = UserRole.BUSINESS_ADMIN) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-tenant": tenant, "x-test-role": role },
    body: JSON.stringify(body),
  });
}

describe("test a chatbot draft", () => {
  it("uses unsaved edits and stops at a webhook without persisting or running it", async () => {
    const response = await testRun({ definition: { nodes: [
      savedNodes[0],
      { id: "reply", type: "MESSAGE", config: { text: "Unsaved reply" }, next: "webhook" },
      { id: "webhook", type: "WEBHOOK", config: { url: "http://127.0.0.1:1" } },
    ] } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { status: "PAUSED", steps: [
        { nodeId: "start" },
        { nodeId: "reply", detail: "Unsaved reply" },
        { nodeId: "webhook", detail: expect.stringContaining("A live run calls") },
      ] },
    });

    const saved = await testRun({});
    expect(await saved.json()).toMatchObject({
      data: { status: "COMPLETED", steps: [{ nodeId: "start" }, { nodeId: "reply", detail: "Saved reply" }] },
    });
  });

  it("keeps tenant and role checks on the preview endpoint", async () => {
    const definition = { nodes: savedNodes };
    expect((await testRun({ definition }, "tenant-b")).status).toBe(404);
    expect((await testRun({ definition }, "tenant-a", UserRole.TEAM_LEAD)).status).toBe(403);
  });

  it("returns validation feedback for a broken draft connection", async () => {
    const response = await testRun({ definition: { nodes: [savedNodes[0]] } });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Node "start" .next references unknown id "reply".' });
  });
});
