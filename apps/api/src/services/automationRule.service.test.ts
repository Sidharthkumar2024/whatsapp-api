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
    automationRule: {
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
  createRule,
  deleteRule,
  toPublic,
  updateRule,
  validateConditions,
  validateEventType,
} from "./automationRule.service";

function dbRule(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    tenantId: "t1",
    name: "Auto-assign",
    description: null,
    eventType: "CONVERSATION_CREATED",
    conditions: [],
    actions: [{ type: "ASSIGN_TEAM", value: "Support" }],
    active: true,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("validateConditions", () => {
  it("allows null/empty (matches all)", () => {
    expect(validateConditions(null)).toEqual([]);
    expect(validateConditions([])).toEqual([]);
  });
  it("throws when not an array", () => {
    expect(() => validateConditions("nope")).toThrow(/array/i);
  });
  it("requires a field", () => {
    expect(() => validateConditions([{ operator: "EQUALS", value: "x" }])).toThrow(/field/i);
  });
  it("rejects an unknown operator", () => {
    expect(() => validateConditions([{ field: "p", operator: "WAT", value: "x" }])).toThrow(/operator/i);
  });
  it("uppercases operators and blanks the value for valueless operators", () => {
    expect(
      validateConditions([
        { field: " priority ", operator: "contains", value: " high " },
        { field: "assignee", operator: "IS_PRESENT", value: "ignored" },
      ]),
    ).toEqual([
      { field: "priority", operator: "CONTAINS", value: "high" },
      { field: "assignee", operator: "IS_PRESENT", value: "" },
    ]);
  });
});

describe("validateEventType", () => {
  it("accepts a known event, uppercased", () => {
    expect(validateEventType("message_created")).toBe("MESSAGE_CREATED");
  });
  it("rejects an unknown event", () => {
    expect(() => validateEventType("ORDER_SHIPPED")).toThrow(/eventType/i);
  });
});

describe("toPublic", () => {
  it("maps fields and defaults broken json to []", () => {
    expect(toPublic(dbRule({ conditions: "x", actions: "y" }))).toMatchObject({
      id: "r1",
      eventType: "CONVERSATION_CREATED",
      conditions: [],
      actions: [],
      active: true,
      createdAt: "2026-06-01T00:00:00.000Z",
    });
  });
});

describe("createRule", () => {
  it("rejects empty actions (via reused validateActions)", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(
      createRule("t1", { name: "X", eventType: "CONVERSATION_CREATED", actions: [] }),
    ).rejects.toThrow(/at least one/i);
  });

  it("rejects a duplicate name", async () => {
    mocks.findUnique.mockResolvedValue(dbRule());
    await expect(
      createRule("t1", {
        name: "Auto-assign",
        eventType: "CONVERSATION_CREATED",
        actions: [{ type: "RESOLVE", value: "" }],
      }),
    ).rejects.toThrow(/already exists/i);
  });

  it("creates with validated event/conditions/actions", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) => dbRule(args.data));
    const r = await createRule("t1", {
      name: "Tag urgent",
      eventType: "message_created",
      conditions: [{ field: "body", operator: "contains", value: "urgent" }],
      actions: [{ type: "add_label", value: "urgent" }],
    });
    expect(r.eventType).toBe("MESSAGE_CREATED");
    expect(r.conditions).toEqual([{ field: "body", operator: "CONTAINS", value: "urgent" }]);
    expect(r.actions).toEqual([{ type: "ADD_LABEL", value: "urgent" }]);
  });
});

describe("updateRule / deleteRule", () => {
  it("toggles active without touching name", async () => {
    mocks.findFirst.mockResolvedValue(dbRule());
    mocks.update.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbRule({ ...args.data }),
    );
    const r = await updateRule("t1", "r1", { active: false });
    expect(r.active).toBe(false);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { active: false } }),
    );
  });

  it("blocks renaming onto an existing rule", async () => {
    mocks.findFirst.mockResolvedValue(dbRule({ id: "r1", name: "Old" }));
    mocks.findUnique.mockResolvedValue(dbRule({ id: "r2", name: "Taken" }));
    await expect(updateRule("t1", "r1", { name: "Taken" })).rejects.toThrow(/already exists/i);
  });

  it("404s on delete when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(deleteRule("t1", "x")).rejects.toThrow("not found");
  });
});
