import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    customAttribute: {
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
  },
}));

import {
  createAttribute,
  deleteAttribute,
  listAttributes,
  normalizeOptions,
  toPublic,
} from "./customAttribute.service";

function dbAttr(overrides: Record<string, unknown> = {}) {
  return {
    id: "attr_1",
    tenantId: "t1",
    appliesTo: "CONVERSATION",
    key: "order_id",
    label: "Order ID",
    type: "TEXT",
    description: null,
    options: [] as string[],
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("normalizeOptions", () => {
  it("returns [] for non-LIST types", () => {
    expect(normalizeOptions("TEXT", ["a", "b"])).toEqual([]);
  });
  it("trims, drops blanks, and dedupes case-insensitively for LIST", () => {
    expect(normalizeOptions("LIST", [" High ", "high", "Low", "", 5])).toEqual(["High", "Low"]);
  });
});

describe("toPublic", () => {
  it("maps fields and serializes dates", () => {
    expect(toPublic(dbAttr({ options: ["x"] }))).toMatchObject({
      id: "attr_1",
      appliesTo: "CONVERSATION",
      key: "order_id",
      type: "TEXT",
      options: ["x"],
      createdAt: "2026-06-01T00:00:00.000Z",
    });
  });
});

describe("createAttribute", () => {
  it("rejects an invalid type", async () => {
    await expect(
      createAttribute("t1", { appliesTo: "CONTACT", label: "X", type: "BOGUS" }),
    ).rejects.toThrow(/type/i);
  });

  it("rejects an invalid appliesTo", async () => {
    await expect(createAttribute("t1", { appliesTo: "PLANET", label: "X" })).rejects.toThrow(
      /appliesTo/i,
    );
  });

  it("derives an underscore key from the label and rejects duplicates", async () => {
    mocks.findUnique.mockResolvedValue(dbAttr());
    await expect(
      createAttribute("t1", { appliesTo: "CONVERSATION", label: "Order ID" }),
    ).rejects.toThrow(/already exists/i);
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { tenantId_appliesTo_key: { tenantId: "t1", appliesTo: "CONVERSATION", key: "order_id" } },
    });
  });

  it("creates a LIST attribute with normalized options", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) => dbAttr(args.data));
    const a = await createAttribute("t1", {
      appliesTo: "CONTACT",
      label: "Priority",
      type: "list",
      options: ["Low", "low", " High "],
    });
    expect(a.key).toBe("priority");
    expect(a.type).toBe("LIST");
    expect(a.options).toEqual(["Low", "High"]);
  });
});

describe("listAttributes / deleteAttribute", () => {
  it("filters by appliesTo when provided", async () => {
    mocks.findMany.mockResolvedValue([dbAttr()]);
    await listAttributes("t1", "conversation");
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "t1", appliesTo: "CONVERSATION" } }),
    );
  });

  it("404s on delete when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(deleteAttribute("t1", "x")).rejects.toThrow("not found");
  });
});
