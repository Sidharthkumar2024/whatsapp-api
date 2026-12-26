import express, { type RequestHandler } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getTask: vi.fn(), deleteTask: vi.fn(), audit: vi.fn() }));
vi.mock("../services/agentTask.service", () => ({
  TASK_PRIORITIES: ["LOW", "MEDIUM", "HIGH"], TASK_STATUSES: ["TODO", "IN_PROGRESS", "DONE"],
  getTask: mocks.getTask, deleteTask: mocks.deleteTask,
  listTasks: vi.fn(), createTask: vi.fn(), setStatus: vi.fn(), updateTask: vi.fn(),
  taskViewer: () => undefined, addTaskComment: vi.fn(), listTaskComments: vi.fn(),
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: { tenantId: string; userId: string }, _res: unknown, next: () => void) => { req.tenantId = "workspace-a"; req.userId = "manager-a"; next(); },
  requireTenantScope: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../middleware/rbac", () => ({
  requireRole: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  requirePermission: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));
import routes from "./agent-tasks.routes";

describe("Team Tasks deletion response", () => {
  let server: Server;
  let origin: string;
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/agent-tasks", routes as RequestHandler);
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));

  it("returns data after a successful audited delete so the shared API client accepts it", async () => {
    mocks.getTask.mockResolvedValue({ id: "task-a", title: "Call back", assigneeId: "agent-a" });
    mocks.deleteTask.mockResolvedValue(undefined);
    mocks.audit.mockResolvedValue(undefined);
    const response = await fetch(`${origin}/api/v1/agent-tasks/task-a`, { method: "DELETE" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { id: "task-a" } });
    expect(mocks.getTask).toHaveBeenCalledWith("workspace-a", "task-a", undefined);
    expect(mocks.deleteTask).toHaveBeenCalledWith("workspace-a", "task-a", undefined);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "workspace-a", userId: "manager-a", action: "DELETE", resourceId: "task-a" }));
  });
});
