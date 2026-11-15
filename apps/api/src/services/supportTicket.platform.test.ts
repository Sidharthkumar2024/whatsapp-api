import { beforeEach, describe, expect, it, vi } from "vitest";

// SuperAdmin cross-tenant support console (the end exposed by
// /api/v1/admin/support-tickets). Pins: cross-tenant list filters/pagination,
// 404 on a missing ticket, platform replies use the PARTNER sender type and
// bump status (unless an internal note), and status transitions stamp
// resolved/closed correctly. Only prisma is mocked.

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  ticketUpdate: vi.fn(),
  msgCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    supportTicket: {
      findUnique: mocks.findUnique,
      findMany: mocks.findMany,
      count: mocks.count,
      update: mocks.ticketUpdate,
    },
    supportTicketMessage: { create: mocks.msgCreate },
    $transaction: mocks.transaction,
  },
  SupportTicketPriority: { LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH", URGENT: "URGENT" },
  SupportTicketStatus: {
    NEW: "NEW",
    OPEN: "OPEN",
    PENDING_CUSTOMER: "PENDING_CUSTOMER",
    RESOLVED: "RESOLVED",
    CLOSED: "CLOSED",
  },
  SupportTicketSenderType: { CUSTOMER: "CUSTOMER", PARTNER: "PARTNER", SYSTEM: "SYSTEM" },
}));

import {
  getPlatformTicket,
  listPlatformTickets,
  platformReplyToTicket,
  updatePlatformTicket,
} from "./supportTicket.service";

beforeEach(() => {
  vi.clearAllMocks();
  // $transaction supports BOTH forms: an array of promises (list) and an
  // interactive callback (reply).
  mocks.transaction.mockImplementation((arg: unknown) =>
    Array.isArray(arg)
      ? Promise.all(arg as Promise<unknown>[])
      : (arg as (tx: unknown) => unknown)({
          supportTicketMessage: { create: mocks.msgCreate },
          supportTicket: { update: mocks.ticketUpdate },
        }),
  );
});

describe("listPlatformTickets — cross-tenant filters + pagination", () => {
  it("applies status/priority/tenant/search filters and paginates", async () => {
    mocks.findMany.mockResolvedValue([{ id: "t1" }]);
    mocks.count.mockResolvedValue(75);
    const result = await listPlatformTickets({
      status: "OPEN" as never,
      priority: "URGENT" as never,
      tenantId: "cust_1",
      search: "billing",
      page: 2,
      limit: 25,
    });
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "OPEN",
          priority: "URGENT",
          tenantId: "cust_1",
          subject: { contains: "billing", mode: "insensitive" },
        },
        skip: 25, // (page 2 - 1) * limit 25
        take: 25,
      }),
    );
    expect(result.pagination).toEqual({ page: 2, limit: 25, total: 75, totalPages: 3 });
  });

  it("defaults to page 1 / limit 50 and an empty where when unfiltered", async () => {
    mocks.findMany.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
    const result = await listPlatformTickets();
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {}, skip: 0, take: 50 }),
    );
    expect(result.pagination).toEqual({ page: 1, limit: 50, total: 0, totalPages: 0 });
  });

  it("clamps limit to 100", async () => {
    mocks.findMany.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
    await listPlatformTickets({ limit: 9999 });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });
});

describe("getPlatformTicket", () => {
  it("throws 404 when the ticket does not exist", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(getPlatformTicket("missing")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("returns the ticket with its full thread (internal notes included)", async () => {
    mocks.findUnique
      .mockResolvedValueOnce({ id: "t1", tenantId: "cust_1" }) // existence check
      .mockResolvedValueOnce({ id: "t1", messages: [{ id: "m1", internalNote: true }] });
    const ticket = await getPlatformTicket("t1");
    expect(ticket?.messages).toHaveLength(1);
    // The thread query must NOT filter out internal notes for SuperAdmin.
    const threadCall = mocks.findUnique.mock.calls[1][0];
    expect(threadCall.include.messages.where).toBeUndefined();
  });
});

describe("platformReplyToTicket", () => {
  it("throws 404 when the ticket is missing", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(
      platformReplyToTicket({ platformUserId: "u1", ticketId: "x", content: "hi" }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("rejects empty content", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "cust_1" });
    await expect(
      platformReplyToTicket({ platformUserId: "u1", ticketId: "t1", content: "   " }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("posts a PARTNER reply and moves the ticket to PENDING_CUSTOMER", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "cust_1" });
    mocks.msgCreate.mockResolvedValue({ id: "m1", createdAt: new Date("2026-08-23T00:00:00Z") });
    await platformReplyToTicket({ platformUserId: "u1", ticketId: "t1", content: "on it" });
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ senderType: "PARTNER", internalNote: false }),
      }),
    );
    expect(mocks.ticketUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PENDING_CUSTOMER", lastRepliedByUserId: "u1" }),
      }),
    );
  });

  it("an internal note does NOT change ticket status", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "cust_1" });
    mocks.msgCreate.mockResolvedValue({ id: "m1", createdAt: new Date() });
    await platformReplyToTicket({
      platformUserId: "u1",
      ticketId: "t1",
      content: "note to self",
      internalNote: true,
    });
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ internalNote: true }) }),
    );
    expect(mocks.ticketUpdate).not.toHaveBeenCalled();
  });
});

describe("updatePlatformTicket — status transitions", () => {
  beforeEach(() => {
    mocks.findUnique.mockResolvedValue({ id: "t1", tenantId: "cust_1" });
    mocks.ticketUpdate.mockResolvedValue({ id: "t1", tenantId: "cust_1" });
  });

  it("throws 404 when the ticket is missing", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(
      updatePlatformTicket({ ticketId: "x", status: "RESOLVED" as never }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("stamps resolvedAt on RESOLVED", async () => {
    await updatePlatformTicket({ ticketId: "t1", status: "RESOLVED" as never });
    const data = mocks.ticketUpdate.mock.calls[0][0].data;
    expect(data.status).toBe("RESOLVED");
    expect(data.resolvedAt).toBeInstanceOf(Date);
  });

  it("clears resolved/closed stamps on reopen (OPEN)", async () => {
    await updatePlatformTicket({ ticketId: "t1", status: "OPEN" as never });
    const data = mocks.ticketUpdate.mock.calls[0][0].data;
    expect(data.resolvedAt).toBeNull();
    expect(data.closedAt).toBeNull();
  });

  it("escalates priority without touching status", async () => {
    await updatePlatformTicket({ ticketId: "t1", priority: "URGENT" as never });
    const data = mocks.ticketUpdate.mock.calls[0][0].data;
    expect(data.priority).toBe("URGENT");
    expect(data.status).toBeUndefined();
  });
});
