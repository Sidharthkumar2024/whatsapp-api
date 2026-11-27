import { describe, expect, it } from "vitest";
import { pipelineKpis } from "./pipelineKpis";

describe("pipeline number cards", () => {
  it("adds up open, weighted and won values and the win rate", () => {
    const k = pipelineKpis([
      { kind: "OPEN", count: 2, totalValue: 10000, winPercent: 20 },
      { kind: "OPEN", count: 1, totalValue: 5000, winPercent: 60 },
      { kind: "WON", count: 3, totalValue: 30000, winPercent: 100 },
      { kind: "LOST", count: 1, totalValue: 2000, winPercent: 0 },
    ]);
    expect(k).toMatchObject({ openValue: 15000, weightedValue: 5000, openDeals: 3, wonValue: 30000, wonDeals: 3, winRate: 75 });
    expect(k.openValueByStage).toEqual([10000, 5000]);
  });

  it("has no win rate until a deal is won or lost", () => {
    expect(pipelineKpis([{ kind: "OPEN", count: 1, totalValue: 100, winPercent: 10 }]).winRate).toBeNull();
  });
});
