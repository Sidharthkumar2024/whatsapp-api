import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  groupBy: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    callAssistant: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
      groupBy: mocks.groupBy,
    },
  },
}));

import {
  createAssistant,
  getAssistant,
  getStats,
  normalizeProvider,
  normalizeStatus,
  normalizeTools,
  updateAssistant,
} from "./callAssistant.service";

function dbAssistant(over: Record<string, unknown> = {}) {
  return {
    id: "a1",
    name: "Sales bot",
    role: null,
    greeting: null,
    systemPrompt: null,
    model: "gemini-1.5-flash",
    voiceProvider: "ELEVENLABS",
    voiceId: null,
    tools: [],
    recordCalls: true,
    status: "DRAFT",
    createdAt: new Date("2026-06-27T00:00:00.000Z"),
    updatedAt: new Date("2026-06-27T00:00:00.000Z"),
    ...over,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("pure normalizers", () => {
  it("normalizeStatus → valid or DRAFT", () => {
    expect(normalizeStatus("live")).toBe("LIVE");
    expect(normalizeStatus("nope")).toBe("DRAFT");
  });
  it("normalizeProvider → valid or ELEVENLABS", () => {
    expect(normalizeProvider("gemini")).toBe("GEMINI");
    expect(normalizeProvider("x")).toBe("ELEVENLABS");
  });
  it("normalizeTools keeps known keys, deduped", () => {
    expect(normalizeTools(["capture_lead", "CAPTURE_LEAD", "bogus", "TRANSFER_TO_HUMAN"])).toEqual([
      "CAPTURE_LEAD",
      "TRANSFER_TO_HUMAN",
    ]);
    expect(normalizeTools("nope")).toEqual([]);
  });
});

describe("createAssistant", () => {
  it("normalizes provider/tools/status and defaults the model", async () => {
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbAssistant(a.data));
    const a = await createAssistant("t1", {
      name: "Triage",
      voiceProvider: "gemini",
      tools: ["capture_lead", "junk"],
      status: "weird",
    });
    expect(a.voiceProvider).toBe("GEMINI");
    expect(a.tools).toEqual(["CAPTURE_LEAD"]);
    expect(a.status).toBe("DRAFT");
    expect(a.model).toBe("gemini-1.5-flash");
  });

  it.each([
    { model: null, expected: "" },
    { model: "", expected: "gemini-1.5-flash" },
    { model: " gpt-4o-mini ", expected: "gpt-4o-mini" },
  ])("saves model $model as $expected on create and update", async ({ model, expected }) => {
    mocks.create.mockImplementation(({ data }) => dbAssistant(data));
    mocks.findFirst.mockResolvedValue(dbAssistant());
    mocks.update.mockImplementation(({ data }) => dbAssistant(data));
    const created = await createAssistant("t1", { name: "Triage", model });
    expect(created.model).toBe(expected);
    const updated = await updateAssistant("t1", "a1", { model });
    expect(updated.model).toBe(expected);
  });
});

describe("getStats", () => {
  it("totals + per-status counts from groupBy", async () => {
    mocks.groupBy.mockResolvedValue([
      { status: "LIVE", _count: { _all: 2 } },
      { status: "DRAFT", _count: { _all: 3 } },
    ]);
    const stats = await getStats("t1");
    expect(stats).toEqual({ total: 5, live: 2, draft: 3, paused: 0 });
  });
});

describe("getAssistant", () => {
  it("404s when missing", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(getAssistant("t1", "nope")).rejects.toThrow(/not found/i);
  });
});
