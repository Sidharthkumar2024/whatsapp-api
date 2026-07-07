// AI Search Visibility — the answer-scoring logic (fuzzy business match,
// position, competitor extraction).

import { describe, it, expect, vi } from "vitest";

vi.mock("./ai.service", () => ({ runTenantLlmJson: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {} }));
vi.mock("../lib/queue", () => ({
  getQueueConnection: vi.fn(),
  getAiVisibilityQueue: vi.fn(),
  QueueNames: { AI_VISIBILITY: "ai-visibility" },
  trackWorker: vi.fn(),
}));

import { scoreAnswer } from "./aiVisibility.service";

describe("scoreAnswer", () => {
  it("finds the business by fuzzy name and reports its 1-based position", () => {
    const r = scoreAnswer(
      "Glow Salon",
      ["Elite Cuts", "Glow Salon & Spa", "Trendy Trims"],
      "Here are the best salons…",
    );
    expect(r.mentioned).toBe(true);
    expect(r.position).toBe(2);
    expect(r.competitors).toEqual(["Elite Cuts", "Trendy Trims"]);
  });

  it("reports not mentioned when the business is absent", () => {
    const r = scoreAnswer("Glow Salon", ["Elite Cuts", "Trendy Trims"], "…");
    expect(r.mentioned).toBe(false);
    expect(r.position).toBeNull();
    expect(r.competitors).toEqual(["Elite Cuts", "Trendy Trims"]);
  });

  it("matches when the AI name is shorter than the tracked name", () => {
    // tracked "Glow Salon & Spa Indiranagar", AI said "Glow Salon"
    const r = scoreAnswer(
      "Glow Salon & Spa Indiranagar",
      ["Glow Salon", "Elite Cuts"],
      "…",
    );
    expect(r.mentioned).toBe(true);
    expect(r.position).toBe(1);
  });

  it("truncates the answer snippet to 500 chars", () => {
    const long = "x".repeat(900);
    const r = scoreAnswer("A", ["B"], long);
    expect(r.answerSnippet.length).toBe(500);
  });

  it("handles an empty business list", () => {
    const r = scoreAnswer("Glow Salon", [], "no recommendations");
    expect(r.mentioned).toBe(false);
    expect(r.competitors).toEqual([]);
  });
});
