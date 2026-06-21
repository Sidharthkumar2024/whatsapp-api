import { describe, expect, it } from "vitest";
import { computeBotSummary } from "./reportsBot.service";

describe("computeBotSummary", () => {
  it("is all zeros with no bot conversations", () => {
    expect(computeBotSummary([], 0)).toEqual({
      conversations: 0,
      totalResponses: 0,
      resolutionCount: 0,
      handoffCount: 0,
      resolutionRatePct: 0,
      handoffRatePct: 0,
    });
  });

  it("counts handoff (has agent) vs resolution (closed, no agent) + rates", () => {
    const s = computeBotSummary(
      [
        { agentId: "a1", isActive: true }, // handoff
        { agentId: null, isActive: false }, // resolution
        { agentId: null, isActive: true }, // still open with bot — neither
        { agentId: "a2", isActive: false }, // handoff (agent took it)
      ],
      9,
    );
    expect(s.conversations).toBe(4);
    expect(s.totalResponses).toBe(9);
    expect(s.handoffCount).toBe(2);
    expect(s.resolutionCount).toBe(1);
    expect(s.handoffRatePct).toBe(50);
    expect(s.resolutionRatePct).toBe(25);
  });
});
