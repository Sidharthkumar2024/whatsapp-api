import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pipelinesRouter } from "./pipelines.routes";

const mocks = vi.hoisted(() => ({ findPipeline: vi.fn(), findDeals: vi.fn() }));

vi.mock("@nexaflow/db", () => ({ prisma: { pipeline: { findFirst: mocks.findPipeline }, lead: { findMany: mocks.findDeals } } }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { userRole: req.get("x-test-role") ?? "AGENT", tenantId: "tenant-a", userId: "agent-a" });
    next();
  },
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/pipeline.service", () => ({ ensureDefaultPipeline: vi.fn() }));
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchFlowTriggers: vi.fn() }));
vi.mock("../services/audit.service", () => ({}));

let server: Server;
let boardUrl: string;

beforeAll(async () => {
  const app = express();
  app.use("/pipelines", pipelinesRouter);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Pipeline HTTP fixture could not start.");
  boardUrl = `http://127.0.0.1:${address.port}/pipelines/pipeline-a/board`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findPipeline.mockResolvedValue({ id: "pipeline-a", stages: [{ id: "open-stage" }] });
  const deals = [
    { id: "own", tenantId: "tenant-a", assigneeId: "agent-a" },
    { id: "other-agent", tenantId: "tenant-a", assigneeId: "agent-b" },
    { id: "unassigned", tenantId: "tenant-a", assigneeId: null },
    { id: "other-tenant", tenantId: "tenant-b", assigneeId: "agent-a" },
  ].map((deal) => ({ ...deal, pipelineId: "pipeline-a", stageId: "open-stage" }));
  mocks.findDeals.mockImplementation(async ({ where }) => deals.filter((deal) =>
    deal.tenantId === where.tenantId && deal.pipelineId === where.pipelineId &&
    (where.assigneeId === undefined || where.assigneeId === deal.assigneeId) &&
    (where.AND ?? []).every((scope: { assigneeId: string | null }) => scope.assigneeId === deal.assigneeId),
  ));
});

describe("Pipeline board access", () => {
  it.each([["", ["own"]], ["?ownerId=agent-a", ["own"]], ["?ownerId=agent-b", []], ["?ownerId=none", []]])(
    "keeps the Agent assignment boundary for %s", async (query, expected) => {
      const response = await fetch(`${boardUrl}${query}`);
      expect(response.status).toBe(200);
      const { data } = await response.json();
      expect(data.stages[0].deals.map(({ id }: { id: string }) => id)).toEqual(expected);
    },
  );

  it("still lets a Business Admin filter unassigned deals in their tenant", async () => {
    const response = await fetch(`${boardUrl}?ownerId=none`, { headers: { "x-test-role": "BUSINESS_ADMIN" } });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.stages[0].deals.map(({ id }: { id: string }) => id)).toEqual(["unassigned"]);
  });
});
