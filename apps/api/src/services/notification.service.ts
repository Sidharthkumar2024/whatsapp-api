import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole, UserStatus } from "@nexaflow/shared";

// In-app notifications. Every read/write is scoped to (tenantId, userId) so a
// user can only ever see or mutate their OWN notifications. Rows use loose
// userId/tenantId (no FK), matching the schema.

export interface NotificationPublic {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  read: boolean;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  readAt: Date | null;
  createdAt: Date;
}

function toPublic(row: NotificationRow): NotificationPublic {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    linkUrl: row.linkUrl,
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface CreateNotificationInput {
  tenantId: string;
  userId: string;
  type: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
}

export async function createNotification(input: CreateNotificationInput) {
  return prisma.notification.create({
    data: {
      tenantId: input.tenantId,
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      linkUrl: input.linkUrl ?? null,
    },
  });
}

/**
 * Fan a notification out to every ACTIVE user in a tenant holding one of the
 * given roles. Best-effort — callers use it fire-and-forget so a notification
 * failure never breaks the triggering action. Returns the number created.
 */
export async function notifyTenantRoles(args: {
  tenantId: string;
  roles: UserRole[];
  type: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
}): Promise<number> {
  const recipients = await prisma.user.findMany({
    where: {
      tenantId: args.tenantId,
      role: { in: args.roles },
      status: UserStatus.ACTIVE,
    },
    select: { id: true },
  });
  if (recipients.length === 0) return 0;
  const result = await prisma.notification.createMany({
    data: recipients.map((r) => ({
      tenantId: args.tenantId,
      userId: r.id,
      type: args.type,
      title: args.title,
      body: args.body ?? null,
      linkUrl: args.linkUrl ?? null,
    })),
  });
  return result.count;
}

export interface ListNotificationsFilter {
  unreadOnly?: boolean;
  page?: number;
  limit?: number;
}

export async function listNotifications(
  tenantId: string,
  userId: string,
  filter: ListNotificationsFilter = {},
) {
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(filter.limit ?? 30)));
  const where = {
    tenantId,
    userId,
    ...(filter.unreadOnly ? { readAt: null } : {}),
  };
  const [items, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { tenantId, userId, readAt: null } }),
  ]);
  return {
    items: items.map(toPublic),
    unreadCount: unread,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function unreadNotificationCount(
  tenantId: string,
  userId: string,
): Promise<number> {
  return prisma.notification.count({
    where: { tenantId, userId, readAt: null },
  });
}

export async function markNotificationRead(
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  // Scoped update: a user can only mark their OWN notification read. 0 rows
  // affected means it isn't theirs (or doesn't exist) → 404.
  const result = await prisma.notification.updateMany({
    where: { id, tenantId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  if (result.count === 0) {
    // Distinguish "already read / exists" from "not yours". If it exists for
    // this user we treat a repeat as success; otherwise 404.
    const own = await prisma.notification.findFirst({
      where: { id, tenantId, userId },
      select: { id: true },
    });
    if (!own) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Notification not found.");
    }
  }
}

export async function markAllNotificationsRead(
  tenantId: string,
  userId: string,
): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { tenantId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}
