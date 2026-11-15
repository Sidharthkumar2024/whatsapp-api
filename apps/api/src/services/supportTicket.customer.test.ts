import { beforeEach, describe, expect, it, vi } from "vitest";

// Customer-facing support-ticket flow (the end exposed by
// /api/v1/support-tickets). These pin the SECURITY-critical behaviours the
// route relies on: a tenant can never read/reply to another tenant's ticket
// (IDOR guard), partner-internal notes never leak to the customer, and the
// create/reply paths validate + stamp the right sender/status. Only prisma is
// mocked; ApiError/enums are the real ones.

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  msgCreate: vi.fn(),
  ticketUpdate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    supportTicket: {
      findUnique: mocks.findUnique,
      create: mocks.create,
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
  getCustomerTicket,
  createCustomerTicket,
  customerReplyToTicket,
} from "./supportTicket.service";

beforeEach(() => {
  vi.clearAllMocks();
  // $transaction(cb) runs the callback with a tx that reuses the same mocks.
  mocks.transaction.mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({
      supportTicketMessage: { create: mocks.msgCreate },
      supportTicket: { updateMany: mocks.ticketUpdate },
    }),
  );
});

describe("getCustomerTicket — IDOR guard + note isolation", () => {
  it("throws 404 when the ticket belongs to another tenant", async () => {
    // The ownership guard's findUnique returns a ticket owned by tenantB.
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "tenantB" });
    await expect(getCustomerTicket("tenantA", "t1")).rejects.toMatchObject({ statusCode: 404 });
    // Must bail before the second (body) query that would return messages.
    expect(mocks.findUnique).toHaveBeenCalledTimes(1);
  });

  it("throws 404 when the ticket does not exist", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(getCustomerTicket("tenantA", "missing")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("only returns customer-visible messages (internalNote: false)", async () => {
    mocks.findUnique
      .mockResolvedValueOnce({ id: "t1", tenantId: "tenantA" }) // guard: owned
      .mockResolvedValueOnce({ id: "t1", tenantId: "tenantA", messages: [] }); // body
    await getCustomerTicket("tenantA", "t1");
    // The body query must filter partner-internal notes out.
    const bodyCall = mocks.findUnique.mock.calls[1][0];
    expect(bodyCall.include.messages.where).toEqual({ internalNote: false });
  });
});

describe("createCustomerTicket", () => {
  it("rejects an empty subject or message with 400", async () => {
    await expect(
      createCustomerTicket({ tenantId: "t", createdByUserId: "u", subject: "  ", initialMessage: "hi" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      createCustomerTicket({ tenantId: "t", createdByUserId: "u", subject: "Help", initialMessage: "   " }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("creates a NEW ticket with a CUSTOMER first message and default priority", async () => {
    mocks.create.mockResolvedValue({ id: "t1" });
    await createCustomerTicket({
      tenantId: "tenantA",
      createdByUserId: "user1",
      subject: "Billing question",
      initialMessage: "Why was I charged twice?",
    });
    const data = mocks.create.mock.calls[0][0].data;
    expect(data.tenantId).toBe("tenantA");
    expect(data.status).toBe("NEW");
    expect(data.priority).toBe("MEDIUM"); // default when unspecified
    expect(data.messages.create.senderType).toBe("CUSTOMER");
    expect(data.messages.create.content).toBe("Why was I charged twice?");
  });
});

describe("customerReplyToTicket", () => {
  it("throws 404 when replying to another tenant's ticket (before writing)", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "tenantB" });
    await expect(
      customerReplyToTicket({ tenantId: "tenantA", userId: "u", ticketId: "t1", content: "hello" }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.msgCreate).not.toHaveBeenCalled();
    expect(mocks.ticketUpdate).not.toHaveBeenCalled();
  });

  it("rejects an empty reply with 400", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "tenantA" });
    await expect(
      customerReplyToTicket({ tenantId: "tenantA", userId: "u", ticketId: "t1", content: "   " }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.msgCreate).not.toHaveBeenCalled();
  });

  it("writes a CUSTOMER (non-internal) message and re-opens the ticket", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "tenantA" });
    mocks.msgCreate.mockResolvedValue({ id: "m1" });
    mocks.ticketUpdate.mockResolvedValueOnce({ count: 1 });
    await customerReplyToTicket({ tenantId: "tenantA", userId: "user1", ticketId: "t1", content: "Any update?" });
    const msg = mocks.msgCreate.mock.calls[0][0].data;
    expect(msg.senderType).toBe("CUSTOMER");
    expect(msg.internalNote).toBe(false);
    expect(msg.content).toBe("Any update?");
    const upd = mocks.ticketUpdate.mock.calls[0][0];
    expect(upd.where).toEqual({ id: "t1", tenantId: "tenantA", status: { not: "CLOSED" } });
    expect(upd.data.status).toBe("OPEN");
  });

  it("rejects a reply after staff close the ticket without appending a message", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: "t1", tenantId: "tenantA" });
    mocks.ticketUpdate.mockResolvedValueOnce({ count: 0 });
    await expect(
      customerReplyToTicket({ tenantId: "tenantA", userId: "u", ticketId: "t1", content: "Any update?" }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.msgCreate).not.toHaveBeenCalled();
  });
});
