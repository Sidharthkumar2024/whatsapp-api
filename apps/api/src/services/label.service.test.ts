import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  convoCount: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    label: {
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
    conversation: { count: mocks.convoCount },
  },
}));

import {
  createLabel,
  deleteLabel,
  isValidColor,
  listLabels,
  toLabelPublic,
  updateLabel,
} from "./label.service";

function dbLabel(overrides: Record<string, unknown> = {}) {
  return {
    id: "lbl_1",
    tenantId: "t1",
    name: "Billing",
    color: "#ef4444",
    description: null,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isValidColor", () => {
  it("accepts #RRGGBB and #RGB, rejects others", () => {
    expect(isValidColor("#64748b")).toBe(true);
    expect(isValidColor("#abc")).toBe(true);
    expect(isValidColor("blue")).toBe(false);
    expect(isValidColor("#12g")).toBe(false);
  });
});

describe("toLabelPublic", () => {
  it("projects row + usage and serializes dates", () => {
    expect(toLabelPublic(dbLabel(), 7)).toMatchObject({
      id: "lbl_1",
      name: "Billing",
      color: "#ef4444",
      usageCount: 7,
      createdAt: "2026-06-01T00:00:00.000Z",
    });
  });
});

describe("createLabel", () => {
  it("rejects an invalid color", async () => {
    await expect(createLabel("t1", { name: "X", color: "red" })).rejects.toThrow(/color/i);
  });

  it("rejects a duplicate name", async () => {
    mocks.findUnique.mockResolvedValue(dbLabel());
    await expect(createLabel("t1", { name: "Billing" })).rejects.toThrow(/already exists/i);
  });

  it("creates with a default color + 0 usage", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbLabel(args.data),
    );
    const l = await createLabel("t1", { name: "  VIP  " });
    expect(l.name).toBe("VIP");
    expect(l.color).toBe("#64748b");
    expect(l.usageCount).toBe(0);
  });
});

describe("listLabels", () => {
  it("attaches per-label conversation usage counts", async () => {
    mocks.findMany.mockResolvedValue([dbLabel({ name: "Billing" }), dbLabel({ id: "lbl_2", name: "VIP" })]);
    mocks.convoCount.mockResolvedValueOnce(5).mockResolvedValueOnce(2);
    const res = await listLabels("t1");
    expect(res[0].usageCount).toBe(5);
    expect(res[1].usageCount).toBe(2);
  });
});

describe("updateLabel / deleteLabel", () => {
  it("404s on update when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(updateLabel("t1", "x", { color: "#000000" })).rejects.toThrow("not found");
  });

  it("404s on delete when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(deleteLabel("t1", "x")).rejects.toThrow("not found");
  });
});
