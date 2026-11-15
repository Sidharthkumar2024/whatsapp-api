import { beforeEach, describe, expect, it, vi } from "vitest";

// In-app notification service. Pins the SECURITY-critical scoping (a user only
// ever reads/mutates their OWN notifications), the role fan-out, and the
// read/markAll semantics. Only prisma is mocked.

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  createMany: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  updateMany: vi.fn(),
  findFirst: vi.fn(),
  userFindMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    notification: {
      create: mocks.create,
      createMany: mocks.createMany,
      findMany: mocks.findMany,
      count: mocks.count,
      updateMany: mocks.updateMany,
      findFirst: mocks.findFirst,
    },
    user: { findMany: mocks.userFindMany },
    $transaction: mocks.transaction,
  },
}));

import {
  createNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notifyTenantRoles,
  unreadNotificationCount,
} from "./notification.service";
import { UserRole } from "@nexaflow/shared";

beforeEach(() => {
  vi.clearAllMocks();
  // Array-form $transaction (used by listNotifications).
  mocks.transaction.mockImplementation((arg: unknown) =>
    Array.isArray(arg) ? Promise.all(arg as Promise<unknown>[]) : arg,
  );
});

describe("createNotification", () => {
  it("persists a scoped notification", async () => {
    mocks.create.mockResolvedValue({ id: "n1" });
    await createNotification({
      tenantId: "t1",
      userId: "u1",
      type: "SYSTEM",
      title: "Hi",
    });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "t1",
          userId: "u1",
          type: "SYSTEM",
          title: "Hi",
          body: null,
          linkUrl: null,
        }),
      }),
    );
  });
});

describe("notifyTenantRoles", () => {
  it("fans out to every ACTIVE user with a matching role", async () => {
    mocks.userFindMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    mocks.createMany.mockResolvedValue({ count: 2 });
    const n = await notifyTenantRoles({
      tenantId: "t1",
      roles: [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD],
      type: "SUPPORT_REPLY",
      title: "Support replied",
      linkUrl: "/dashboard/support",
    });
    expect(n).toBe(2);
    expect(mocks.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "t1",
          role: { in: [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD] },
          status: "ACTIVE",
        }),
      }),
    );
    expect(mocks.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({ userId: "a", tenantId: "t1", type: "SUPPORT_REPLY" }),
          expect.objectContaining({ userId: "b", tenantId: "t1" }),
        ],
      }),
    );
  });

  it("is a no-op when no recipients match (never calls createMany)", async () => {
    mocks.userFindMany.mockResolvedValue([]);
    const n = await notifyTenantRoles({
      tenantId: "t1",
      roles: [UserRole.BUSINESS_ADMIN],
      type: "SYSTEM",
      title: "x",
    });
    expect(n).toBe(0);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });
});

describe("listNotifications — scoping + pagination", () => {
  it("scopes to the caller and paginates, returning unreadCount", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "n1", type: "SYSTEM", title: "a", body: null, linkUrl: null, readAt: null, createdAt: new Date("2026-08-31T00:00:00Z") },
    ]);
    mocks.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1); // total, unread
    const result = await listNotifications("t1", "u1", { page: 1, limit: 20 });
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "t1", userId: "u1" },
        skip: 0,
        take: 20,
      }),
    );
    expect(result.items[0]).toMatchObject({ id: "n1", read: false });
    expect(result.unreadCount).toBe(1);
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });

  it("adds readAt:null to the filter when unreadOnly is set", async () => {
    mocks.findMany.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
    await listNotifications("t1", "u1", { unreadOnly: true });
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "t1", userId: "u1", readAt: null },
      }),
    );
  });
});

describe("unreadNotificationCount", () => {
  it("counts only the caller's unread rows", async () => {
    mocks.count.mockResolvedValue(4);
    expect(await unreadNotificationCount("t1", "u1")).toBe(4);
    expect(mocks.count).toHaveBeenCalledWith({
      where: { tenantId: "t1", userId: "u1", readAt: null },
    });
  });
});

describe("markNotificationRead — ownership", () => {
  it("marks the caller's own unread notification read", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });
    await markNotificationRead("t1", "u1", "n1");
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "n1", tenantId: "t1", userId: "u1", readAt: null },
      data: { readAt: expect.any(Date) },
    });
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("treats an already-read own notification as success (no throw)", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    mocks.findFirst.mockResolvedValue({ id: "n1" }); // exists for this user
    await expect(markNotificationRead("t1", "u1", "n1")).resolves.toBeUndefined();
  });

  it("404s when the notification is not the caller's", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    mocks.findFirst.mockResolvedValue(null); // not theirs / missing
    await expect(markNotificationRead("t1", "u1", "foreign")).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("markAllNotificationsRead", () => {
  it("marks all the caller's unread rows and returns the count", async () => {
    mocks.updateMany.mockResolvedValue({ count: 5 });
    expect(await markAllNotificationsRead("t1", "u1")).toBe(5);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { tenantId: "t1", userId: "u1", readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });
});
