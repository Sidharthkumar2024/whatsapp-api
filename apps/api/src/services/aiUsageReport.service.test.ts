import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {} }));

import { summarizeUsage, type UsageRow } from "./aiUsageReport.service";

const rows: UsageRow[] = [
  { model: "claude", feature: "copywriting", inputTokens: 100, outputTokens: 50, costInCents: 30 },
  { model: "claude", feature: "copywriting", inputTokens: 200, outputTokens: 100, costInCents: 60 },
  { model: "gpt-4", feature: "intent", inputTokens: 10, outputTokens: 5, costInCents: 200 },
];

describe("summarizeUsage", () => {
  it("separates estimated costs for own keys and Nexa Flow AI", () => {
    const row = { model: "gpt-4", feature: "ai_agent", inputTokens: 10, outputTokens: 5, costInCents: 4 };
    const result = summarizeUsage([{ ...row, ownKey: true }, { ...row, costInCents: 2 }]);
    expect(result.byBillingSource.map(({ key, costCents }) => [key, costCents])).toEqual([
      ["Own provider key", 4],
      ["Nexa Flow AI", 2],
    ]);
  });

  it("totals tokens, cost and request count", () => {
    const s = summarizeUsage(rows);
    expect(s.totalRequests).toBe(3);
    expect(s.inputTokens).toBe(310);
    expect(s.outputTokens).toBe(155);
    expect(s.totalTokens).toBe(465);
    expect(s.costCents).toBe(290);
  });

  it("groups by feature and model, sorted by cost desc", () => {
    const s = summarizeUsage(rows);
    expect(s.byFeature.map((b) => b.key)).toEqual(["intent", "copywriting"]); // 200c > 90c
    const copy = s.byFeature.find((b) => b.key === "copywriting")!;
    expect(copy).toMatchObject({ requests: 2, tokens: 450, costCents: 90 });
    expect(s.byModel.map((b) => b.key)).toEqual(["gpt-4", "claude"]); // 200c > 90c
  });

  it("handles an empty window", () => {
    const s = summarizeUsage([]);
    expect(s).toMatchObject({ totalRequests: 0, totalTokens: 0, costCents: 0, byFeature: [], byModel: [] });
  });
});
