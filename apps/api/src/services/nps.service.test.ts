// NPS — score parsing, category derivation, capture gating, and the
// NPS summary math.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  contactFindFirst: vi.fn(),
  contactUpdate: vi.fn(),
  npsCreate: vi.fn(),
  npsGroupBy: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    contact: { findFirst: mocks.contactFindFirst, update: mocks.contactUpdate },
    npsResponse: { create: mocks.npsCreate, groupBy: mocks.npsGroupBy },
    $transaction: mocks.transaction,
  },
}));
vi.mock("./conversationSend.service", () => ({ sendConversationReply: vi.fn() }));

import {
  npsCategory,
  parseNpsScore,
  captureNpsReply,
  getNpsSummary,
} from "./nps.service";

describe("parseNpsScore", () => {
  it("parses 0–10 from a reply", () => {
    expect(parseNpsScore("9")).toBe(9);
    expect(parseNpsScore("I'd say 10!")).toBe(10);
    expect(parseNpsScore("maybe a 7 out of 10")).toBe(7);
    expect(parseNpsScore("0")).toBe(0);
  });
  it("rejects non-scores", () => {
    expect(parseNpsScore("great service")).toBeNull();
    // "11" has no word boundary around a single digit, so it's not
    // mistaken for a 1 — out-of-range multi-digit numbers are rejected.
    expect(parseNpsScore("11")).toBeNull();
    expect(parseNpsScore("")).toBeNull();
  });
});

describe("npsCategory", () => {
  it("buckets by the standard NPS bands", () => {
    expect(npsCategory(0)).toBe("DETRACTOR");
    expect(npsCategory(6)).toBe("DETRACTOR");
    expect(npsCategory(7)).toBe("PASSIVE");
    expect(npsCategory(8)).toBe("PASSIVE");
    expect(npsCategory(9)).toBe("PROMOTER");
    expect(npsCategory(10)).toBe("PROMOTER");
  });
});

describe("captureNpsReply", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockResolvedValue([]);
  });

  it("records a score when the contact was recently asked", async () => {
    mocks.contactFindFirst.mockResolvedValue({
      id: "c1",
      npsAskedAt: new Date(),
    });
    const result = await captureNpsReply({ tenantId: "t1", contactId: "c1", text: "9" });
    expect(result).toEqual({ score: 9, category: "PROMOTER" });
    expect(mocks.transaction).toHaveBeenCalled();
  });

  it("returns null when the contact was never asked", async () => {
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", npsAskedAt: null });
    const result = await captureNpsReply({ tenantId: "t1", contactId: "c1", text: "9" });
    expect(result).toBeNull();
  });

  it("clears a stale ask and ignores the number", async () => {
    mocks.contactFindFirst.mockResolvedValue({
      id: "c1",
      npsAskedAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
    });
    const result = await captureNpsReply({ tenantId: "t1", contactId: "c1", text: "9" });
    expect(result).toBeNull();
    expect(mocks.contactUpdate).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { npsAskedAt: null },
    });
  });

  it("returns null when a recent ask gets a non-numeric reply", async () => {
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", npsAskedAt: new Date() });
    const result = await captureNpsReply({ tenantId: "t1", contactId: "c1", text: "thanks!" });
    expect(result).toBeNull();
  });
});

describe("getNpsSummary", () => {
  it("computes NPS = %promoters − %detractors", async () => {
    mocks.npsGroupBy.mockResolvedValue([
      { category: "PROMOTER", _count: { _all: 6 } },
      { category: "PASSIVE", _count: { _all: 2 } },
      { category: "DETRACTOR", _count: { _all: 2 } },
    ]);
    const summary = await getNpsSummary("t1");
    expect(summary.responses).toBe(10);
    // 60% promoters − 20% detractors = 40
    expect(summary.nps).toBe(40);
  });

  it("returns null NPS with no responses", async () => {
    mocks.npsGroupBy.mockResolvedValue([]);
    const summary = await getNpsSummary("t1");
    expect(summary.nps).toBeNull();
  });
});
