import {
  prisma,
  SupportTicketPriority,
  SupportTicketSenderType,
  SupportTicketStatus,
} from "@nexaflow/db";
import { ApiError, ErrorCodes, TenantType } from "@nexaflow/shared";

// ----------------------------------------------------------------------------
// Tenant scoping helpers
// ----------------------------------------------------------------------------

/**
 * Returns the list of child tenant IDs owned by a partner. We use this to
 * scope partner-facing queries: a partner sees tickets raised by any
 * customer tenant under their reseller umbrella.
 */
async function childTenantIdsForPartner(partnerTenantId: string): Promise<string[]> {
  const rows = await prisma.tenant.findMany({
    where: { parentTenantId: partnerTenantId, type: TenantType.BUSINESS },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Throws 404 if the ticket isn't visible to the partner. */
async function assertPartnerCanSeeTicket(
  partnerTenantId: string,
  ticketId: string,
) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: { id: true, tenantId: true, tenant: { select: { parentTenantId: true } } },
  });
  if (!ticket || ticket.tenant.parentTenantId !== partnerTenantId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Support ticket not found.");
  }
  return ticket;
}

/** Throws 404 if the ticket isn't owned by the given customer tenant. */
async function assertCustomerOwnsTicket(tenantId: string, ticketId: string) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: { id: true, tenantId: true },
  });
  if (!ticket || ticket.tenantId !== tenantId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Support ticket not found.");
  }
  return ticket;
}

// ----------------------------------------------------------------------------
// Partner-side reads (white-label admin viewing all child-tenant tickets)
// ----------------------------------------------------------------------------

export interface PartnerTicketListFilter {
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
}

export async function listPartnerTickets(
  partnerTenantId: string,
  filter: PartnerTicketListFilter = {},
) {
  const childIds = await childTenantIdsForPartner(partnerTenantId);
  if (childIds.length === 0) return [];

  return prisma.supportTicket.findMany({
    where: {
      tenantId: { in: childIds },
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.priority ? { priority: filter.priority } : {}),
    },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    include: {
      tenant: { select: { id: true, name: true } },
      _count: { select: { messages: true } },
    },
  });
}

export async function getPartnerTicket(
  partnerTenantId: string,
  ticketId: string,
) {
  await assertPartnerCanSeeTicket(partnerTenantId, ticketId);
  return prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      tenant: { select: { id: true, name: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        // Internal notes are partner-only — included here, filtered out
        // in the customer-side serializer below.
      },
    },
  });
}

export async function partnerReplyToTicket(args: {
  partnerTenantId: string;
  partnerUserId: string;
  ticketId: string;
  content: string;
  internalNote?: boolean;
}) {
  await assertPartnerCanSeeTicket(args.partnerTenantId, args.ticketId);
  const content = args.content.trim();
  if (!content) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Reply content cannot be empty.",
    );
  }

  return prisma.$transaction(async (tx) => {
    const message = await tx.supportTicketMessage.create({
      data: {
        ticketId: args.ticketId,
        senderType: SupportTicketSenderType.PARTNER,
        senderUserId: args.partnerUserId,
        content,
        internalNote: Boolean(args.internalNote),
      },
    });
    if (!args.internalNote) {
      await tx.supportTicket.update({
        where: { id: args.ticketId },
        data: {
          status: SupportTicketStatus.PENDING_CUSTOMER,
          // Answering a finished ticket opens it again.
          resolvedAt: null,
          closedAt: null,
          lastRepliedByUserId: args.partnerUserId,
          lastRepliedAt: message.createdAt,
        },
      });
    }
    return message;
  });
}

export async function updatePartnerTicket(args: {
  partnerTenantId: string;
  ticketId: string;
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
}) {
  await assertPartnerCanSeeTicket(args.partnerTenantId, args.ticketId);

  const data: {
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    resolvedAt?: Date | null;
    closedAt?: Date | null;
  } = {};
  if (args.status) {
    data.status = args.status;
    if (args.status === SupportTicketStatus.RESOLVED) {
      data.resolvedAt = new Date();
    } else if (args.status === SupportTicketStatus.CLOSED) {
      data.closedAt = new Date();
    } else {
      // Re-opening clears resolution/closure stamps so the timeline
      // reflects the current state.
      data.resolvedAt = null;
      data.closedAt = null;
    }
  }
  if (args.priority) data.priority = args.priority;

  return prisma.supportTicket.update({ where: { id: args.ticketId }, data });
}

// ----------------------------------------------------------------------------
// Customer-side (BUSINESS tenant creating + reading their own tickets)
// ----------------------------------------------------------------------------

export async function listCustomerTickets(tenantId: string) {
  return prisma.supportTicket.findMany({
    where: { tenantId },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    include: { _count: { select: { messages: true } } },
  });
}

export async function getCustomerTicket(tenantId: string, ticketId: string) {
  await assertCustomerOwnsTicket(tenantId, ticketId);
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      messages: {
        // Customers must never see partner-only internal notes.
        where: { internalNote: false },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  return ticket;
}

export async function createCustomerTicket(args: {
  tenantId: string;
  createdByUserId: string;
  subject: string;
  priority?: SupportTicketPriority;
  initialMessage: string;
}) {
  const subject = args.subject.trim();
  const initialMessage = args.initialMessage.trim();
  if (!subject || !initialMessage) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Subject and initial message are required.",
    );
  }

  return prisma.supportTicket.create({
    data: {
      tenantId: args.tenantId,
      subject,
      priority: args.priority ?? SupportTicketPriority.MEDIUM,
      status: SupportTicketStatus.NEW,
      createdByUserId: args.createdByUserId,
      messages: {
        create: {
          senderType: SupportTicketSenderType.CUSTOMER,
          senderUserId: args.createdByUserId,
          content: initialMessage,
        },
      },
    },
    include: { messages: true },
  });
}

export async function customerReplyToTicket(args: {
  tenantId: string;
  userId: string;
  ticketId: string;
  content: string;
}) {
  await assertCustomerOwnsTicket(args.tenantId, args.ticketId);
  const content = args.content.trim();
  if (!content) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Reply content cannot be empty.",
    );
  }

  return prisma.$transaction(async (tx) => {
    // Check the status in the write so a staff close that won the row lock
    // cannot be undone by a customer replying from a stale ticket page.
    const updated = await tx.supportTicket.updateMany({
      where: {
        id: args.ticketId,
        tenantId: args.tenantId,
        status: { not: SupportTicketStatus.CLOSED },
      },
      data: { status: SupportTicketStatus.OPEN, resolvedAt: null, closedAt: null },
    });
    if (updated.count === 0) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This ticket has been closed. Open a new ticket if you still need help.");
    }

    return tx.supportTicketMessage.create({
      data: {
        ticketId: args.ticketId,
        senderType: SupportTicketSenderType.CUSTOMER,
        senderUserId: args.userId,
        content,
        // Customer reply is never an internal note.
        internalNote: false,
      },
    });
  });
}

// ----------------------------------------------------------------------------
// Platform-side (SuperAdmin cross-tenant support + escalation console)
// SuperAdmin sees EVERY tenant's tickets — no partner/customer scoping — and
// can reply (as the support side), add internal notes, and change
// status/priority (escalate/resolve/close/reopen). Platform replies reuse the
// PARTNER sender type (the support end of the thread); there is no separate
// PLATFORM sender type.
// ----------------------------------------------------------------------------

/** Throws 404 if the ticket doesn't exist. Returns id + owning tenant. */
async function assertTicketExists(ticketId: string) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: { id: true, tenantId: true },
  });
  if (!ticket) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Support ticket not found.");
  }
  return ticket;
}

export interface PlatformTicketListFilter {
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  /** Restrict to one customer tenant. */
  tenantId?: string;
  /** Case-insensitive subject search. */
  search?: string;
  page?: number;
  limit?: number;
}

/** Platform support already sees these workspace names through ticket rows. */
export async function listPlatformTicketWorkspaces(search = "") {
  const rows = await prisma.tenant.findMany({
    where: { supportTickets: { some: {} }, ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}) },
    select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 101,
  });
  return { items: rows.slice(0, 100), hasMore: rows.length > 100 };
}

export async function listPlatformTickets(filter: PlatformTicketListFilter = {}) {
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(filter.limit ?? 50)));
  const where = {
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.priority ? { priority: filter.priority } : {}),
    ...(filter.tenantId ? { tenantId: filter.tenantId } : {}),
    ...(filter.search
      ? { subject: { contains: filter.search, mode: "insensitive" as const } }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.supportTicket.findMany({
      where,
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        tenant: { select: { id: true, name: true } },
        _count: { select: { messages: true } },
      },
    }),
    prisma.supportTicket.count({ where }),
  ]);
  return {
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getPlatformTicket(ticketId: string) {
  await assertTicketExists(ticketId);
  // SuperAdmin sees the full thread, including partner-only internal notes.
  return prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      tenant: { select: { id: true, name: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
}

export async function platformReplyToTicket(args: {
  platformUserId: string;
  ticketId: string;
  content: string;
  internalNote?: boolean;
}) {
  await assertTicketExists(args.ticketId);
  const content = args.content.trim();
  if (!content) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reply content cannot be empty.");
  }
  return prisma.$transaction(async (tx) => {
    const message = await tx.supportTicketMessage.create({
      data: {
        ticketId: args.ticketId,
        senderType: SupportTicketSenderType.PARTNER,
        senderUserId: args.platformUserId,
        content,
        internalNote: Boolean(args.internalNote),
      },
    });
    if (!args.internalNote) {
      await tx.supportTicket.update({
        where: { id: args.ticketId },
        data: {
          status: SupportTicketStatus.PENDING_CUSTOMER,
          // Answering a finished ticket opens it again.
          resolvedAt: null,
          closedAt: null,
          lastRepliedByUserId: args.platformUserId,
          lastRepliedAt: message.createdAt,
        },
      });
    }
    return message;
  });
}

export async function updatePlatformTicket(args: {
  ticketId: string;
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
}) {
  await assertTicketExists(args.ticketId);
  const data: {
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    resolvedAt?: Date | null;
    closedAt?: Date | null;
  } = {};
  if (args.status) {
    data.status = args.status;
    if (args.status === SupportTicketStatus.RESOLVED) {
      data.resolvedAt = new Date();
    } else if (args.status === SupportTicketStatus.CLOSED) {
      data.closedAt = new Date();
    } else {
      data.resolvedAt = null;
      data.closedAt = null;
    }
  }
  if (args.priority) data.priority = args.priority;
  return prisma.supportTicket.update({ where: { id: args.ticketId }, data });
}
