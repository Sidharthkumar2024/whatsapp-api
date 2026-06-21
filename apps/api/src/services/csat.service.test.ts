import { describe, expect, it } from "vitest";
import { computeCsatSummary } from "./csat.service";

describe("computeCsatSummary", () => {
  it("is all zeros with no responses", () => {
    expect(computeCsatSummary([], 10)).toEqual({
      totalResponses: 0,
      satisfactionScorePct: 0,
      responseRatePct: 0,
    });
  });

  it("scores % rated >= 4 and rounds", () => {
    // 5,4,3,2 -> 2 satisfied of 4 = 50%
    expect(computeCsatSummary([5, 4, 3, 2], 8).satisfactionScorePct).toBe(50);
    // 5,5,4 -> all satisfied = 100%
    expect(computeCsatSummary([5, 5, 4], 3).satisfactionScorePct).toBe(100);
  });

  it("computes response rate against surveyable and clamps to <=100%", () => {
    expect(computeCsatSummary([5, 4], 4).responseRatePct).toBe(50);
    // more responses than surveyable proxy -> 100%, never above
    expect(computeCsatSummary([5, 4, 3], 1).responseRatePct).toBe(100);
  });
});
