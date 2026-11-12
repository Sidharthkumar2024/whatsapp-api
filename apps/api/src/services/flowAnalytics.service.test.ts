import { describe, expect, it } from "vitest";
import { summarizeFlowRuns } from "./flowAnalytics.service";

const d = (s: string) => new Date(s);

describe("summarizeFlowRuns", () => {
  it("returns zeros for no runs", () => {
    const r = summarizeFlowRuns([]);
    expect(r.totalSessions).toBe(0);
    expect(r.dropOffRate).toBe(0);
    expect(r.avgDurationSec).toBe(0);
    expect(r.dailyInteractions).toEqual([]);
    expect(r.mostReachedSteps).toEqual([]);
  });

  it("aggregates status, users, duration, daily + steps", () => {
    const r = summarizeFlowRuns([
      {
        status: "COMPLETED",
        contactId: "c1",
        startedAt: d("2026-06-15T10:00:00Z"),
        completedAt: d("2026-06-15T10:00:30Z"),
        trail: JSON.stringify([{ type: "MESSAGE" }, { type: "BUTTONS" }]),
      },
      {
        status: "FAILED",
        contactId: "c2",
        startedAt: d("2026-06-15T11:00:00Z"),
        completedAt: null,
        trail: JSON.stringify([{ type: "MESSAGE" }]),
      },
      {
        status: "RUNNING",
        contactId: "c1",
        startedAt: d("2026-06-16T09:00:00Z"),
        completedAt: null,
        trail: "[]",
      },
    ]);

    expect(r.totalSessions).toBe(3);
    expect(r.completed).toBe(1);
    expect(r.dropped).toBe(1); // FAILED
    expect(r.running).toBe(1); // RUNNING
    expect(r.uniqueUsers).toBe(2);
    expect(r.avgDurationSec).toBe(30);
    expect(r.dropOffRate).toBeCloseTo(1 / 3, 5);
    expect(r.dailyInteractions).toEqual([
      { date: "2026-06-15", count: 2 },
      { date: "2026-06-16", count: 1 },
    ]);
    expect(r.mostReachedSteps[0]).toEqual({ step: "MESSAGE", count: 2 });
    expect(r.mostReachedSteps.find((s) => s.step === "BUTTONS")?.count).toBe(1);
  });

  it("tolerates malformed trail JSON", () => {
    const r = summarizeFlowRuns([
      {
        status: "COMPLETED",
        contactId: null,
        startedAt: d("2026-06-15T10:00:00Z"),
        completedAt: d("2026-06-15T10:00:10Z"),
        trail: "not json",
      },
    ]);
    expect(r.totalSessions).toBe(1);
    expect(r.uniqueUsers).toBe(0);
    expect(r.mostReachedSteps).toEqual([]);
  });
});

describe("stepStats", () => {
  it("counts each session once per step and where unfinished sessions stopped", () => {
    const d = (s: string) => new Date(s);
    const r = summarizeFlowRuns([
      { status: "COMPLETED", contactId: "a", startedAt: d("2026-11-01T00:00:00Z"), completedAt: d("2026-11-01T00:01:00Z"),
        trail: JSON.stringify([{ nodeId: "q", type: "ASK_QUESTION" }, { nodeId: "q", type: "ASK_QUESTION" }, { nodeId: "m" }]) },
      { status: "WAITING", contactId: "b", startedAt: d("2026-11-01T00:00:00Z"), completedAt: null,
        trail: JSON.stringify([{ nodeId: "q" }]) },
      { status: "FAILED", contactId: "c", startedAt: d("2026-11-01T00:00:00Z"), completedAt: null,
        trail: JSON.stringify([{ nodeId: "q" }, { nodeId: "m" }]) },
    ]);
    expect(r.stepStats).toEqual({ q: { reached: 3, stopped: 1 }, m: { reached: 2, stopped: 1 } });
  });
});
