import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findResponses: vi.fn(), groupRatings: vi.fn(), countClosed: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: {
    csatResponse: { findMany: mocks.findResponses, groupBy: mocks.groupRatings },
    conversation: { count: mocks.countClosed },
  },
}));

import { computeCsatSummary, getCsatReport } from "./csat.service";

describe("computeCsatSummary", () => {
  it("is all zeros with no responses", () => {
    expect(computeCsatSummary(0, 0, 10)).toEqual({
      totalResponses: 0,
      satisfactionScorePct: 0,
      responseRatePct: 0,
    });
  });

  it("scores % rated >= 4 and rounds", () => {
    // 5,4,3,2 -> 2 satisfied of 4 = 50%
    expect(computeCsatSummary(4, 2, 8).satisfactionScorePct).toBe(50);
    // 5,5,4 -> all satisfied = 100%
    expect(computeCsatSummary(3, 3, 3).satisfactionScorePct).toBe(100);
  });

  it("computes response rate against surveyable and clamps to <=100%", () => {
    expect(computeCsatSummary(2, 2, 4).responseRatePct).toBe(50);
    // more responses than surveyable proxy -> 100%, never above
    expect(computeCsatSummary(3, 2, 1).responseRatePct).toBe(100);
  });
});

describe("getCsatReport", () => {
  it("uses all account responses in range for the score while capping displayed details", async () => {
    const tenantId = "account-a";
    const since = new Date("2026-11-01T00:00:00Z");
    const createdAt = new Date("2026-11-05T00:00:00Z");
    mocks.findResponses.mockResolvedValue(Array.from({ length: 100 }, () => ({
      contactName: "Customer", agentName: "Agent", rating: 5, comment: null, createdAt,
    })));
    mocks.groupRatings.mockResolvedValue([
      { rating: 3, _count: { _all: 25 } },
      { rating: 5, _count: { _all: 100 } },
    ]);
    mocks.countClosed.mockResolvedValue(200);

    const report = await getCsatReport(tenantId, since);
    expect(report).toMatchObject({ totalResponses: 125, satisfactionScorePct: 80, responseRatePct: 63 });
    expect(report.rows).toHaveLength(100);
    expect(report.rows[0]).toEqual({
      contactName: "Customer", agentName: "Agent", rating: 5, comment: null, at: createdAt.toISOString(),
    });
    const where = { tenantId, createdAt: { gte: since } };
    expect(mocks.findResponses).toHaveBeenCalledWith(expect.objectContaining({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    }));
    expect(mocks.groupRatings).toHaveBeenCalledWith({ by: ["rating"], where, _count: { _all: true } });
    expect(mocks.countClosed).toHaveBeenCalledWith({
      where: { tenantId, isActive: false, updatedAt: { gte: since } },
    });
  });
});
