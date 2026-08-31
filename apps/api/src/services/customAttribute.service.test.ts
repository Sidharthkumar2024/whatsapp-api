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
  Prisma: {
    DbNull: { kind: "DbNull" },
  },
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
  normalizeDefaultValue,
  normalizeOptions,
  toPublic,
  updateAttribute,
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
    defaultValue: null,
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
    expect(normalizeOptions("LIST", [" High ", "high", "Low", "", 5])).toEqual([
      "High",
      "Low",
    ]);
  });
});

describe("normalizeDefaultValue", () => {
  it("normalizes typed scalar defaults", () => {
    expect(normalizeDefaultValue("TEXT", "  hello  ")).toBe("hello");
    expect(normalizeDefaultValue("NUMBER", "42.5")).toBe(42.5);
    expect(normalizeDefaultValue("CHECKBOX", "false")).toBe(false);
    expect(normalizeDefaultValue("DATE", "2026-08-26")).toBe("2026-08-26");
    expect(normalizeDefaultValue("LIST", "high", ["Low", "High"])).toBe("High");
    expect(normalizeDefaultValue("LINK", "https://example.com/order")).toBe(
      "https://example.com/order",
    );
  });

  it("rejects unsafe or incompatible defaults", () => {
    expect(() => normalizeDefaultValue("LINK", "javascript:alert(1)")).toThrow(
      /HTTPS/i,
    );
    expect(() => normalizeDefaultValue("DATE", "2026-02-31")).toThrow(
      /calendar/i,
    );
    expect(() =>
      normalizeDefaultValue("LIST", "Urgent", ["Low", "High"]),
    ).toThrow(/saved options/i);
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
      createAttribute("t1", {
        appliesTo: "CONTACT",
        label: "X",
        type: "BOGUS",
      }),
    ).rejects.toThrow(/type/i);
  });

  it("rejects an invalid appliesTo", async () => {
    await expect(
      createAttribute("t1", { appliesTo: "PLANET", label: "X" }),
    ).rejects.toThrow(/appliesTo/i);
  });

  it("derives an underscore key from the label and rejects duplicates", async () => {
    mocks.findUnique.mockResolvedValue(dbAttr());
    await expect(
      createAttribute("t1", { appliesTo: "CONVERSATION", label: "Order ID" }),
    ).rejects.toThrow(/already exists/i);
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: {
        tenantId_appliesTo_key: {
          tenantId: "t1",
          appliesTo: "CONVERSATION",
          key: "order_id",
        },
      },
    });
  });

  it("creates a LIST attribute with normalized options", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbAttr(args.data),
    );
    const a = await createAttribute("t1", {
      appliesTo: "CONTACT",
      label: "Priority",
      type: "list",
      options: ["Low", "low", " High "],
      defaultValue: "high",
    });
    expect(a.key).toBe("priority");
    expect(a.type).toBe("LIST");
    expect(a.options).toEqual(["Low", "High"]);
    expect(a.defaultValue).toBe("High");
  });
});

describe("updateAttribute", () => {
  it("revalidates the saved default when options change", async () => {
    mocks.findFirst.mockResolvedValue(
      dbAttr({ type: "LIST", options: ["Low", "High"], defaultValue: "High" }),
    );

    await expect(
      updateAttribute("t1", "attr_1", { options: ["Low"] }),
    ).rejects.toThrow(/saved options/i);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("clears a default with database null", async () => {
    mocks.findFirst.mockResolvedValue(dbAttr({ defaultValue: "existing" }));
    mocks.update.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbAttr({ ...args.data, defaultValue: null }),
    );

    const updated = await updateAttribute("t1", "attr_1", {
      defaultValue: null,
    });
    expect(updated.defaultValue).toBeNull();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "attr_1" },
        data: expect.objectContaining({ defaultValue: expect.anything() }),
      }),
    );
  });
});

describe("listAttributes / deleteAttribute", () => {
  it("filters by appliesTo when provided", async () => {
    mocks.findMany.mockResolvedValue([dbAttr()]);
    await listAttributes("t1", "conversation");
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "t1", appliesTo: "CONVERSATION" },
      }),
    );
  });

  it("404s on delete when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(deleteAttribute("t1", "x")).rejects.toThrow("not found");
  });
});
