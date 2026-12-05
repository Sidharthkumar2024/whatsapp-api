import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  detach: vi.fn(),
  sublabels: vi.fn(),
  convoCount: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => {
  const tx = {
    label: {
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      updateMany: mocks.detach,
      delete: mocks.remove,
      count: mocks.sublabels,
    },
    conversation: { count: mocks.convoCount },
  };
  return {
    ...await original<typeof import("@nexaflow/db")>(),
    prisma: { ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx) },
  };
});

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

beforeEach(() => vi.resetAllMocks());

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

  it("stores a top-level parent from the same tenant", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.findFirst.mockResolvedValue({ parentId: null });
    mocks.create.mockImplementation(({ data }) => dbLabel(data));
    await expect(createLabel("t1", { name: "Store returns", parentId: "billing" })).resolves.toMatchObject({ parentId: "billing" });
    expect(mocks.findFirst).toHaveBeenCalledWith({ where: { tenantId: "t1", id: "billing" }, select: { parentId: true } });
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t1", name: "Store returns", parentId: "billing" }) });
  });

  it.each([null, { parentId: "grandparent" }])("refuses unavailable parents and third-level nesting (%s)", async (parent) => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.findFirst.mockResolvedValue(parent);
    await expect(createLabel("t1", { name: "Store returns", parentId: "billing" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled();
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

  it("rejects self-parenting and prevents moving parents that still have children", async () => {
    mocks.findFirst.mockResolvedValue(dbLabel({ parentId: null }));
    await expect(updateLabel("t1", "lbl_1", { parentId: "lbl_1" })).rejects.toThrow("own parent");
    mocks.sublabels.mockResolvedValue(1);
    await expect(updateLabel("t1", "lbl_1", { parentId: "another" })).rejects.toThrow("sublabels");
    expect(mocks.sublabels).toHaveBeenCalledWith({ where: { tenantId: "t1", parentId: "lbl_1" } });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("detaches only the tenant's sublabels when deleting a parent and does not alter chat tags", async () => {
    mocks.findFirst.mockResolvedValue(dbLabel());
    await deleteLabel("t1", "lbl_1");
    expect(mocks.detach).toHaveBeenCalledWith({ where: { tenantId: "t1", parentId: "lbl_1" }, data: { parentId: null } });
    expect(mocks.remove).toHaveBeenCalledWith({ where: { id: "lbl_1", tenantId: "t1" } });
    expect(mocks.detach.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]);
    expect(mocks.convoCount).not.toHaveBeenCalled();
  });
});
