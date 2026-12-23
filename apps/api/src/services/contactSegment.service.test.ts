import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  count: vi.fn(),
  groupBy: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    segment: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
    contact: { count: mocks.count, groupBy: mocks.groupBy },
  },
}));

import {
  countMatches,
  createSegment,
  getSegment,
  getSourceBreakdown,
  normalizeSources,
  updateSegment,
} from "./contactSegment.service";

function dbSegment(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    tenantId: "t1",
    name: "Ads",
    description: null,
    sources: ["META_ADS"],
    createdAt: new Date("2026-06-27T00:00:00.000Z"),
    updatedAt: new Date("2026-06-27T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.count.mockResolvedValue(0);
});

describe("normalizeSources", () => {
  it("keeps only valid sources, uppercased + deduped", () => {
    expect(normalizeSources(["meta_ads", "META_ADS", "WEBSITE", "bogus", 42])).toEqual([
      "META_ADS",
      "WEBSITE",
    ]);
  });
  it("returns [] for non-arrays", () => {
    expect(normalizeSources("WEBSITE")).toEqual([]);
  });
  it("preserves inbound social, website chat and click-to-WhatsApp sources", () => {
    expect(normalizeSources(["instagram", "facebook", "webchat", "ctwa", "INSTAGRAM"])).toEqual([
      "INSTAGRAM", "FACEBOOK", "WEBCHAT", "CTWA",
    ]);
  });
});

describe("countMatches", () => {
  it("counts all contacts when no sources given", async () => {
    mocks.count.mockResolvedValue(120);
    await countMatches("t1", []);
    expect(mocks.count).toHaveBeenCalledWith({ where: { tenantId: "t1" } });
  });
  it("filters by source when sources given", async () => {
    await countMatches("t1", ["META_ADS", "WEBSITE"]);
    expect(mocks.count).toHaveBeenCalledWith({
      where: { tenantId: "t1", source: { in: ["META_ADS", "WEBSITE"] } },
    });
  });
});

describe("createSegment / updateSegment / getSegment", () => {
  it("normalizes sources on create and includes a match count", async () => {
    mocks.count.mockResolvedValue(7);
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbSegment(a.data));
    const seg = await createSegment("t1", { name: "Ads", sources: ["meta_ads", "junk"] });
    expect(seg.sources).toEqual(["META_ADS"]);
    expect(seg.matchCount).toBe(7);
  });

  it("keeps a saved social audience limited to the same tenant and sources", async () => {
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbSegment(a.data));
    const seg = await createSegment("t1", { name: "Social contacts", sources: ["instagram", "facebook", "webchat"] });
    expect(seg.sources).toEqual(["INSTAGRAM", "FACEBOOK", "WEBCHAT"]);
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", sources: seg.sources });
    expect(mocks.count).toHaveBeenCalledWith({ where: { tenantId: "t1", source: { in: seg.sources } } });
  });

  it("404s on a missing segment", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(getSegment("t1", "nope")).rejects.toThrow(/not found/i);
  });

  it("re-normalizes sources on update", async () => {
    mocks.findFirst.mockResolvedValue(dbSegment());
    mocks.update.mockImplementation((a: { data: Record<string, unknown> }) => dbSegment(a.data));
    const seg = await updateSegment("t1", "s1", { sources: ["website", "WEBSITE", "x"] });
    expect(seg.sources).toEqual(["WEBSITE"]);
  });
});

describe("getSourceBreakdown", () => {
  it("maps null source to UNKNOWN and sorts by count desc", async () => {
    mocks.groupBy.mockResolvedValue([
      { source: "WHATSAPP", _count: { _all: 3 } },
      { source: null, _count: { _all: 9 } },
      { source: "META_ADS", _count: { _all: 5 } },
    ]);
    const breakdown = await getSourceBreakdown("t1");
    expect(breakdown).toEqual([
      { source: "UNKNOWN", count: 9 },
      { source: "META_ADS", count: 5 },
      { source: "WHATSAPP", count: 3 },
    ]);
  });
});
