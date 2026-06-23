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
    macro: {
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
  createMacro,
  deleteMacro,
  toPublic,
  updateMacro,
  validateActions,
} from "./macro.service";

function dbMacro(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    tenantId: "t1",
    name: "Escalate",
    description: null,
    actions: [{ type: "RESOLVE", value: "" }],
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("validateActions", () => {
  it("throws when not an array", () => {
    expect(() => validateActions("nope")).toThrow(/array/i);
  });
  it("throws when empty", () => {
    expect(() => validateActions([])).toThrow(/at least one/i);
  });
  it("rejects an unknown action type", () => {
    expect(() => validateActions([{ type: "EXPLODE", value: "x" }])).toThrow(/invalid action type/i);
  });
  it("uppercases types, trims values, coerces missing value to ''", () => {
    expect(validateActions([{ type: "send_message", value: "  hi  " }, { type: "RESOLVE" }])).toEqual([
      { type: "SEND_MESSAGE", value: "hi" },
      { type: "RESOLVE", value: "" },
    ]);
  });
  it("caps to 25 actions", () => {
    const many = Array.from({ length: 40 }, () => ({ type: "REOPEN", value: "" }));
    expect(validateActions(many)).toHaveLength(25);
  });
});

describe("toPublic", () => {
  it("maps fields, serializes dates, and defaults non-array actions to []", () => {
    expect(toPublic(dbMacro({ actions: "broken" }))).toMatchObject({
      id: "m1",
      name: "Escalate",
      actions: [],
      createdAt: "2026-06-01T00:00:00.000Z",
    });
  });
});

describe("createMacro", () => {
  it("rejects a duplicate name", async () => {
    mocks.findUnique.mockResolvedValue(dbMacro());
    await expect(
      createMacro("t1", { name: "Escalate", actions: [{ type: "RESOLVE", value: "" }] }),
    ).rejects.toThrow(/already exists/i);
  });

  it("creates with validated actions", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) => dbMacro(args.data));
    const m = await createMacro("t1", {
      name: "  Tag VIP  ",
      actions: [{ type: "add_label", value: " vip " }],
    });
    expect(m.name).toBe("Tag VIP");
    expect(m.actions).toEqual([{ type: "ADD_LABEL", value: "vip" }]);
  });
});

describe("updateMacro / deleteMacro", () => {
  it("blocks renaming onto an existing macro name", async () => {
    mocks.findFirst.mockResolvedValue(dbMacro({ id: "m1", name: "Old" }));
    mocks.findUnique.mockResolvedValue(dbMacro({ id: "m2", name: "Taken" }));
    await expect(updateMacro("t1", "m1", { name: "Taken" })).rejects.toThrow(/already exists/i);
  });

  it("404s on delete when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(deleteMacro("t1", "x")).rejects.toThrow("not found");
  });
});
