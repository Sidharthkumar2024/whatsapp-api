import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  count: vi.fn(), create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(),
  usersFindMany: vi.fn(), invalidate: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  prisma: {
    customRole: { count: m.count, create: m.create, findFirst: m.findFirst, updateMany: m.updateMany, deleteMany: m.deleteMany, findMany: m.findMany },
    user: { findMany: m.usersFindMany },
  },
}));
vi.mock("../lib/redis", () => ({ invalidateAuthContext: m.invalidate }));

import { Permissions, UserRole } from "@nexaflow/shared";
import { cleanPermissions, createCustomRole, deleteCustomRole, updateCustomRole } from "./customRole.service";

const row = (over: Record<string, unknown> = {}) => ({
  id: "r1", name: "Lead", baseRole: "TEAM_LEAD", permissions: [], chatScope: "all", maskPhone: false, allowExport: true,
  createdAt: new Date(), updatedAt: new Date(), _count: { users: 0 }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.count.mockResolvedValue(0);
  m.create.mockImplementation(async ({ data }) => row(data));
});

describe("cleanPermissions", () => {
  it("refuses anything the base role doesn't have", () => {
    expect(() => cleanPermissions(UserRole.AGENT, [Permissions.CAMPAIGN_SEND])).toThrow(/can't have/);
    expect(() => cleanPermissions(UserRole.TEAM_LEAD, [Permissions.TEAM_MANAGE])).toThrow(/can't have/);
    expect(cleanPermissions(UserRole.AGENT, [Permissions.CONVERSATION_READ, Permissions.CONVERSATION_READ])).toEqual([Permissions.CONVERSATION_READ]);
  });
});

describe("createCustomRole", () => {
  it("forces agent roles to assigned chats and turns exports off when numbers are hidden", async () => {
    m.findFirst.mockResolvedValue(null);
    await createCustomRole("t1", { name: " Agent X ", baseRole: UserRole.AGENT, permissions: [Permissions.CONVERSATION_READ], chatScope: "all", maskPhone: true, allowExport: true });
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { tenantId: "t1", baseRole: "AGENT", name: "Agent X", permissions: [Permissions.CONVERSATION_READ], chatScope: "assigned", maskPhone: true, allowExport: false },
    }));
  });
  it("refuses a duplicate name in the same tenant", async () => {
    m.findFirst.mockResolvedValue({ id: "other" });
    await expect(createCustomRole("t1", { name: "Lead", baseRole: UserRole.TEAM_LEAD, permissions: [], chatScope: "all", maskPhone: false, allowExport: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.findFirst.mock.calls[0][0].where.tenantId).toBe("t1");
  });
});

describe("updateCustomRole", () => {
  it("only finds roles in the caller's tenant", async () => {
    m.findFirst.mockResolvedValue(null);
    await expect(updateCustomRole("t2", "r1", { name: "x", permissions: [], chatScope: "all", maskPhone: false, allowExport: true })).rejects.toMatchObject({ statusCode: 404 });
    expect(m.findFirst.mock.calls[0][0].where).toEqual({ id: "r1", tenantId: "t2" });
    expect(m.updateMany).not.toHaveBeenCalled();
  });
  it("checks permissions against the stored base role and refreshes members' access", async () => {
    m.findFirst.mockResolvedValueOnce({ id: "r1", name: "Lead", baseRole: "AGENT" });
    await expect(updateCustomRole("t1", "r1", { name: "Lead", permissions: [Permissions.CAMPAIGN_SEND], chatScope: "all", maskPhone: false, allowExport: true })).rejects.toThrow(/can't have/);
    m.findFirst.mockResolvedValueOnce({ id: "r1", name: "Lead", baseRole: "TEAM_LEAD" }).mockResolvedValueOnce(row());
    m.usersFindMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
    await updateCustomRole("t1", "r1", { name: "Lead", permissions: [Permissions.CONVERSATION_READ], chatScope: "assigned", maskPhone: false, allowExport: true });
    expect(m.updateMany.mock.calls[0][0].where).toEqual({ id: "r1", tenantId: "t1" });
    expect(m.usersFindMany.mock.calls[0][0].where).toEqual({ tenantId: "t1", customRoleId: "r1" });
    expect(m.invalidate).toHaveBeenCalledTimes(2);
  });
});

describe("deleteCustomRole", () => {
  it("refuses while members still have the role", async () => {
    m.findFirst.mockResolvedValue({ id: "r1", name: "Lead", _count: { users: 2 } });
    await expect(deleteCustomRole("t1", "r1")).rejects.toMatchObject({ statusCode: 409 });
    expect(m.deleteMany).not.toHaveBeenCalled();
  });
  it("deletes inside the tenant when unused", async () => {
    m.findFirst.mockResolvedValue({ id: "r1", name: "Lead", _count: { users: 0 } });
    await deleteCustomRole("t1", "r1");
    expect(m.deleteMany).toHaveBeenCalledWith({ where: { id: "r1", tenantId: "t1" } });
  });
});
