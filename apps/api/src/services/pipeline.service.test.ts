import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ leadFind: vi.fn(), stageFind: vi.fn(), leadUpdate: vi.fn(), activity: vi.fn(), dispatch: vi.fn() }));
vi.mock("@nexaflow/db", () => {
  const tx = { lead: { findFirst: m.leadFind, update: m.leadUpdate }, pipelineStage: { findFirst: m.stageFind }, leadActivity: { create: m.activity } };
  return { prisma: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) }, Prisma: {}, LeadStatus: {} };
});
vi.mock("./flow/flowTrigger.service", () => ({ dispatchFlowTriggers: m.dispatch }));

import { DEFAULT_STAGES, moveDeal, pipelineReport, stageDurationsFrom, validateStages, type StageInput } from "./pipeline.service";

const stages: StageInput[] = DEFAULT_STAGES.map(({ name, color, winPercent, kind }) => ({ name, color, winPercent, kind }));

describe("validateStages", () => {
  it("accepts the defaults", () => expect(validateStages(stages)).toBeNull());
  it("keeps Won and Lost, once each, at the end", () => {
    expect(validateStages([stages[4], ...stages.slice(0, 4), stages[5]])).toMatch(/end/);
    expect(validateStages(stages.filter((s) => s.kind !== "LOST"))).toMatch(/exactly one/);
    expect(validateStages([stages[4], stages[5]])).toMatch(/at least one open/);
  });
  it("needs distinct names, sane win chances and hex colours", () => {
    expect(validateStages([{ ...stages[0], name: "Won" }, ...stages.slice(1)])).toMatch(/different/);
    expect(validateStages([{ ...stages[0], winPercent: 120 }, ...stages.slice(1)])).toMatch(/between 0 and 100/);
    expect(validateStages([{ ...stages[0], color: "red" }, ...stages.slice(1)])).toMatch(/colour/);
  });
});

describe("moveDeal", () => {
  const lead = { id: "l1", tenantId: "t1", contactId: "c1", stageId: "s-open", status: "NEW", closedWonAt: null };
  beforeEach(() => {
    vi.clearAllMocks();
    m.leadFind.mockResolvedValue(lead);
    m.leadUpdate.mockImplementation(async ({ data }) => ({ ...lead, ...data }));
  });

  it("needs a reason to mark a deal lost", async () => {
    m.stageFind.mockResolvedValue({ id: "s-lost", pipelineId: "p1", kind: "LOST", status: "CLOSED_LOST", winPercent: 0, name: "Lost", pipeline: { name: "Sales" } });
    await expect(moveDeal("t1", "l1", "s-lost", { type: "user", userId: "u1" })).rejects.toMatchObject({ statusCode: 400 });
    const d = await moveDeal("t1", "l1", "s-lost", { type: "user", userId: "u1" }, { lostReason: " Price too high " });
    expect(d).toMatchObject({ status: "CLOSED_LOST", lostReason: "Price too high", stageId: "s-lost" });
    expect(m.activity).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "lost", note: "Price too high", fromStageId: "s-open", toStageId: "s-lost" }) });
    expect(m.dispatch).toHaveBeenCalledWith(expect.objectContaining({ trigger: "lead_stage_changed", initialVars: expect.objectContaining({ stageName: "Lost", pipelineName: "Sales" }) }));
  });

  it("keeps the status in step and reopens closed deals", async () => {
    m.leadFind.mockResolvedValue({ ...lead, stageId: "s-won", status: "CLOSED_WON", closedWonAt: new Date() });
    m.stageFind.mockResolvedValue({ id: "s-neg", pipelineId: "p1", kind: "OPEN", status: "NEGOTIATION", winPercent: 75, name: "Negotiation", pipeline: { name: "Sales" } });
    const d = await moveDeal("t1", "l1", "s-neg", { type: "automation" });
    expect(d).toMatchObject({ status: "NEGOTIATION", closedAt: null, closedWonAt: null, lostReason: null, probability: 0.75 });
    expect(m.activity.mock.calls[0][0].data).toMatchObject({ kind: "reopened", actorType: "automation" });
  });

  it("only lets an agent move their own deals", async () => {
    m.leadFind.mockResolvedValue(null);
    m.stageFind.mockResolvedValue({ id: "s-x", kind: "OPEN", pipeline: { name: "Sales" } });
    await expect(moveDeal("t1", "l1", "s-x", { type: "user", userId: "a1" }, { onlyAssigneeId: "a1" })).rejects.toMatchObject({ statusCode: 404 });
    expect(m.leadFind.mock.calls[0][0].where).toEqual({ id: "l1", tenantId: "t1", assigneeId: "a1" });
  });

  it("does nothing when the deal is already there", async () => {
    m.stageFind.mockResolvedValue({ id: "s-open", kind: "OPEN", pipeline: { name: "Sales" } });
    await moveDeal("t1", "l1", "s-open", { type: "user" });
    expect(m.leadUpdate).not.toHaveBeenCalled();
    expect(m.dispatch).not.toHaveBeenCalled();
  });
});

describe("reports", () => {
  const st = [
    { id: "a", name: "New", kind: "OPEN", winPercent: 10 },
    { id: "b", name: "Quote", kind: "OPEN", winPercent: 50 },
    { id: "w", name: "Won", kind: "WON", winPercent: 100 },
    { id: "l", name: "Lost", kind: "LOST", winPercent: 0 },
  ];
  const d0 = new Date("2026-10-01T00:00:00Z");
  const deal = (o: Partial<Parameters<typeof pipelineReport>[1][number]>) => ({
    value: 1000, stageId: "a", status: "NEW", assigneeId: "u1", createdAt: d0, closedWonAt: null, closedAt: null, lostReason: null, ...o,
  });

  it("adds up open, weighted and won value, win rate and lost reasons", () => {
    const r = pipelineReport(st, [
      deal({}), deal({ stageId: "b", value: 2000 }),
      deal({ stageId: "w", status: "CLOSED_WON", value: 5000, closedWonAt: new Date("2026-10-11T00:00:00Z") }),
      deal({ stageId: "l", status: "CLOSED_LOST", lostReason: "Price too high" }),
      deal({ stageId: "l", status: "CLOSED_LOST", lostReason: "Price too high", assigneeId: null }),
    ], []);
    expect(r).toMatchObject({ openValue: 3000, weightedValue: 1100, wonValue: 5000, wonCount: 1, lostCount: 2, winRate: 33, avgDaysToWin: 10 });
    expect(r.lostReasons).toEqual([{ reason: "Price too high", count: 2 }]);
    expect(r.perAgent.find((a) => a.assigneeId === "unassigned")).toMatchObject({ open: 0, won: 0 });
  });

  it("measures time in each stage from the timeline", () => {
    const t = (h: number) => new Date(d0.getTime() + h * 3_600_000);
    const durations = stageDurationsFrom([
      { leadId: "x", toStageId: "a", createdAt: t(0) },
      { leadId: "x", toStageId: "b", createdAt: t(48) },
      { leadId: "x", toStageId: "w", createdAt: t(72) },
    ], t(96));
    expect(durations).toEqual([{ stageId: "a", ms: 48 * 3_600_000 }, { stageId: "b", ms: 24 * 3_600_000 }, { stageId: "w", ms: 24 * 3_600_000 }]);
    expect(pipelineReport(st, [], durations).byStage.find((s) => s.stageId === "a")?.avgDaysInStage).toBe(2);
  });
});
