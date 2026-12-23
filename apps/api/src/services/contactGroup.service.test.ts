import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  gFindUnique: vi.fn(),
  gFindFirst: vi.fn(),
  gFindMany: vi.fn(),
  gCreate: vi.fn(),
  gUpdate: vi.fn(),
  gDelete: vi.fn(),
  mCount: vi.fn(),
  mFindMany: vi.fn(),
  mCreateMany: vi.fn(),
  mDeleteMany: vi.fn(),
  cFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    contactGroup: {
      findUnique: mocks.gFindUnique,
      findFirst: mocks.gFindFirst,
      findMany: mocks.gFindMany,
      create: mocks.gCreate,
      update: mocks.gUpdate,
      delete: mocks.gDelete,
    },
    contactGroupMember: {
      count: mocks.mCount,
      findMany: mocks.mFindMany,
      createMany: mocks.mCreateMany,
      deleteMany: mocks.mDeleteMany,
    },
    contact: { findMany: mocks.cFindMany },
  },
}));

import {
  addMembers,
  createGroup,
  deleteGroup,
  listGroups,
  listMembers,
} from "./contactGroup.service";

function dbGroup(overrides: Record<string, unknown> = {}) {
  return {
    id: "g1",
    tenantId: "t1",
    name: "VIPs",
    description: null,
    color: "#64748b",
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
    updatedAt: new Date("2026-06-25T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createGroup", () => {
  it("rejects a duplicate name", async () => {
    mocks.gFindUnique.mockResolvedValue(dbGroup());
    await expect(createGroup("t1", { name: "VIPs" })).rejects.toThrow(/already exists/i);
  });
  it("creates with memberCount 0", async () => {
    mocks.gFindUnique.mockResolvedValue(null);
    mocks.gCreate.mockImplementation((a: { data: Record<string, unknown> }) => dbGroup(a.data));
    const g = await createGroup("t1", { name: "VIPs", color: "#ef4444" });
    expect(g.memberCount).toBe(0);
    expect(g.color).toBe("#ef4444");
  });
});

describe("listGroups", () => {
  it("includes a member count per group", async () => {
    mocks.gFindMany.mockResolvedValue([dbGroup()]);
    mocks.mCount.mockResolvedValue(5);
    const list = await listGroups("t1");
    expect(list[0].memberCount).toBe(5);
  });
});

describe("addMembers", () => {
  it("only adds contacts that belong to the tenant and dedupes", async () => {
    mocks.gFindFirst.mockResolvedValue(dbGroup());
    mocks.cFindMany.mockResolvedValue([{ id: "c1" }, { id: "c2" }]); // c3 not in tenant
    mocks.mCreateMany.mockResolvedValue({ count: 2 });
    const res = await addMembers("t1", "g1", ["c1", "c2", "c3"]);
    expect(res.added).toBe(2);
    expect(mocks.mCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
  });
  it("returns 0 when no contacts are valid", async () => {
    mocks.gFindFirst.mockResolvedValue(dbGroup());
    mocks.cFindMany.mockResolvedValue([]);
    const res = await addMembers("t1", "g1", ["x"]);
    expect(res.added).toBe(0);
    expect(mocks.mCreateMany).not.toHaveBeenCalled();
  });
});

describe("deleteGroup / listMembers", () => {
  it("404s when the group is missing", async () => {
    mocks.gFindFirst.mockResolvedValue(null);
    await expect(deleteGroup("t1", "x")).rejects.toThrow(/not found/i);
  });
  it("removes members then the group", async () => {
    mocks.gFindFirst.mockResolvedValue(dbGroup());
    await deleteGroup("t1", "g1");
    expect(mocks.mDeleteMany).toHaveBeenCalledWith({ where: { groupId: "g1" } });
    expect(mocks.gDelete).toHaveBeenCalledWith({ where: { id: "g1" } });
  });
  it("returns channel identity for members within the same tenant", async () => {
    mocks.gFindFirst.mockResolvedValue(dbGroup());
    mocks.mFindMany.mockResolvedValue([{ contactId: "c1" }, { contactId: "c2" }]);
    mocks.cFindMany.mockResolvedValue([
      { id: "c1", name: "Asha", phoneNumber: "+15551234567", channel: "WHATSAPP" },
      { id: "c2", name: "Mira", phoneNumber: "instagram:account:sender", channel: "INSTAGRAM" },
    ]);
    const members = await listMembers("t1", "g1");
    expect(members).toEqual([
      { contactId: "c1", name: "Asha", phoneNumber: "+15551234567", channel: "WHATSAPP" },
      { contactId: "c2", name: "Mira", phoneNumber: "instagram:account:sender", channel: "INSTAGRAM" },
    ]);
    expect(mocks.cFindMany).toHaveBeenCalledWith({
      where: { tenantId: "t1", id: { in: ["c1", "c2"] } },
      select: { id: true, name: true, phoneNumber: true, channel: true },
    });
  });
});
