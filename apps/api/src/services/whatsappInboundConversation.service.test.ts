import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@nexaflow/db";
import { findOrCreateInboundWhatsAppConversation } from "./whatsappInboundConversation.service";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  tenant: vi.fn(),
  contact: vi.fn(),
  number: vi.fn(),
  message: vi.fn(),
  find: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  routeAgent: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: { $transaction: mocks.transaction },
}));
vi.mock("./routing.service", () => ({ pickNextAgent: mocks.routeAgent }));

const tx = {
  tenant: { findUnique: mocks.tenant },
  contact: { findFirst: mocks.contact },
  wabaNumber: { findFirst: mocks.number },
  message: { findUnique: mocks.message },
  conversation: { findFirst: mocks.find, create: mocks.create, update: mocks.update },
};

const secondary = {
  tenantId: "tenant-a",
  contactId: "contact-a",
  phoneNumberId: "phone-2",
  wabaNumberId: "waba-number-2",
};
const primary = { ...secondary, phoneNumberId: "phone-1", wabaNumberId: "waba-number-1" };
const scope = { tenantId: "tenant-a", contactId: "contact-a", channel: "WHATSAPP", isActive: true };

function thread(id: string, wabaNumberId: string | null) {
  return { id, wabaNumberId, agentId: "assigned-agent", ctwaClid: null, adSourceId: null };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((callback) => callback(tx));
  mocks.tenant.mockResolvedValue({ wabaPhoneNumber: primary.phoneNumberId });
  mocks.contact.mockResolvedValue({ id: secondary.contactId });
  mocks.number.mockResolvedValue({ id: secondary.wabaNumberId });
  mocks.routeAgent.mockResolvedValue("new-agent");
  mocks.find.mockResolvedValue(null);
  mocks.update.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
  mocks.create.mockImplementation(async ({ data }) => ({ id: "new-thread", ...data }));
});

describe("inbound WhatsApp thread matching", () => {
  it("leaves a new chat unassigned when the workspace turned auto-assign off", async () => {
    mocks.tenant.mockResolvedValue({ wabaPhoneNumber: primary.phoneNumberId, inboxAutoAssign: false });
    const result = await findOrCreateInboundWhatsAppConversation(secondary);
    expect(mocks.routeAgent).not.toHaveBeenCalled();
    expect(result?.conversation.agentId).toBeUndefined();
  });

  it("moves a Pending chat back to Open when the customer replies", async () => {
    mocks.find.mockResolvedValue({ ...thread("t1", secondary.wabaNumberId), lastInboundAt: null });
    await findOrCreateInboundWhatsAppConversation(secondary);
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ pendingSince: null });
  });

  it("starts the window at Meta's message time, even when the delivery is late", async () => {
    const sentAt = new Date("2026-06-25T04:00:00.000Z");
    const result = await findOrCreateInboundWhatsAppConversation({ ...secondary, timestamp: String(sentAt.getTime() / 1000) });
    expect(result?.conversation.lastInboundAt).toEqual(sentAt);
    expect(result?.conversation.lastMessageAt.getTime()).toBeGreaterThan(sentAt.getTime());
  });

  it("keeps the most recent inbound time when an older receipt arrives out of order", async () => {
    const previous = new Date("2026-06-25T04:00:00.000Z");
    const late = new Date("2026-06-24T04:00:00.000Z");
    mocks.find.mockResolvedValueOnce({ ...thread("secondary-thread", secondary.wabaNumberId), lastInboundAt: previous });
    const result = await findOrCreateInboundWhatsAppConversation({ ...secondary, timestamp: String(late.getTime() / 1000) });
    expect(result?.conversation.lastInboundAt).toEqual(previous);
  });

  it("reuses only the exact tenant, WhatsApp channel and secondary number thread", async () => {
    const existing = { ...thread("secondary-thread", secondary.wabaNumberId), adSourceId: "first-ad" };
    mocks.find.mockResolvedValueOnce(existing);

    await expect(findOrCreateInboundWhatsAppConversation({
      ...secondary,
      referral: { adSourceId: "later-ad" },
    })).resolves.toMatchObject({ existingConvo: existing, conversation: { id: existing.id, agentId: existing.agentId } });

    expect(mocks.find).toHaveBeenCalledTimes(1);
    expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({ where: { ...scope, wabaNumberId: secondary.wabaNumberId } }));
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: existing.id, ...scope, wabaNumberId: secondary.wabaNumberId },
      data: expect.objectContaining({ slaBreachedAt: null, wabaNumberId: undefined }),
    });
    expect(mocks.update.mock.calls[0][0].data).not.toHaveProperty("adSourceId");
    expect(mocks.routeAgent).not.toHaveBeenCalled();
  });

  it("creates a secondary thread instead of claiming an unbound primary thread", async () => {
    mocks.find.mockImplementation(({ where }) =>
      where.wabaNumberId === null ? thread("legacy-primary", null) : null,
    );

    const result = await findOrCreateInboundWhatsAppConversation(secondary);

    expect(result).toMatchObject({
      existingConvo: null,
      conversation: { id: "new-thread", wabaNumberId: secondary.wabaNumberId, agentId: "new-agent" },
    });
    expect(mocks.find.mock.calls.every(([query]) => query.where.wabaNumberId === secondary.wabaNumberId)).toBe(true);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.routeAgent).toHaveBeenCalledWith(secondary.tenantId, { inbox: { numberId: secondary.wabaNumberId } });
  });

  it("uses the current primary number when a legacy inbound event has no saved number id", async () => {
    mocks.number.mockResolvedValue({ id: primary.wabaNumberId });
    const result = await findOrCreateInboundWhatsAppConversation({ ...primary, wabaNumberId: null });
    expect(mocks.number).toHaveBeenCalledWith({
      where: { tenantId: primary.tenantId, phoneNumberId: primary.phoneNumberId, isPrimary: true },
      select: { id: true },
    });
    expect(mocks.routeAgent).toHaveBeenCalledWith(primary.tenantId, { inbox: { numberId: primary.wabaNumberId } });
    expect(result?.conversation).toMatchObject({ wabaNumberId: null, agentId: "new-agent" });
  });

  it("keeps an unassigned chat available to supervisors when no agent can read its number", async () => {
    mocks.routeAgent.mockResolvedValue(null);
    const result = await findOrCreateInboundWhatsAppConversation(secondary);
    expect(result?.conversation.agentId).toBeUndefined();
    expect(mocks.routeAgent).toHaveBeenCalledTimes(1);
  });

  it("rechecks opt-off after selecting a candidate outside the transaction", async () => {
    mocks.tenant.mockResolvedValueOnce({ wabaPhoneNumber: primary.phoneNumberId, inboxAutoAssign: true })
      .mockResolvedValueOnce({ wabaPhoneNumber: primary.phoneNumberId, inboxAutoAssign: false });
    const result = await findOrCreateInboundWhatsAppConversation(secondary);
    expect(result?.conversation.agentId).toBeUndefined();
    expect(mocks.routeAgent).toHaveBeenCalledTimes(1);
  });

  it("checks the current primary before backfilling an unbound WhatsApp thread", async () => {
    const legacy = thread("legacy-primary", null);
    mocks.find.mockResolvedValueOnce(null).mockResolvedValueOnce(legacy);

    await expect(findOrCreateInboundWhatsAppConversation({ ...primary, referral: { ctwaClid: "ad-click" } }))
      .resolves.toMatchObject({ existingConvo: legacy, conversation: { id: legacy.id, wabaNumberId: primary.wabaNumberId } });

    expect(mocks.find).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { ...scope, wabaNumberId: primary.wabaNumberId } }));
    expect(mocks.find).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { ...scope, wabaNumberId: null } }));
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ ctwaClid: "ad-click", wabaNumberId: primary.wabaNumberId });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("ignores stale number mappings and contacts outside the tenant", async () => {
    mocks.number.mockResolvedValueOnce(null);
    await expect(findOrCreateInboundWhatsAppConversation(secondary)).resolves.toBeNull();
    expect(mocks.number).toHaveBeenCalledWith({
      where: { id: secondary.wabaNumberId, tenantId: secondary.tenantId, phoneNumberId: secondary.phoneNumberId, status: "ACTIVE" },
      select: { id: true },
    });

    mocks.contact.mockResolvedValueOnce(null);
    await expect(findOrCreateInboundWhatsAppConversation(secondary)).resolves.toBeNull();
    expect(mocks.contact).toHaveBeenCalledWith({ where: { id: secondary.contactId, tenantId: secondary.tenantId }, select: { id: true } });
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it("retries a serialization conflict and reuses the thread created by the competing write", async () => {
    const winner = thread("winning-thread", secondary.wabaNumberId);
    mocks.find.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    mocks.transaction
      .mockImplementationOnce((callback) => callback(tx))
      .mockImplementationOnce(async (callback) => {
        await callback(tx);
        throw new Prisma.PrismaClientKnownRequestError("serialization conflict", { code: "P2034", clientVersion: "test" });
      });

    const result = await findOrCreateInboundWhatsAppConversation(secondary);

    expect(result).toMatchObject({ existingConvo: winner, conversation: { id: winner.id, agentId: winner.agentId } });
    expect(mocks.transaction).toHaveBeenCalledTimes(3);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.routeAgent).toHaveBeenCalledTimes(1);
  });

  it("does not open a thread when the competing transaction accepted the same STOP", async () => {
    const metaMessageId = "wamid.stop";
    mocks.message.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "accepted-stop" });
    mocks.find.mockResolvedValueOnce(thread("closed-by-winner", secondary.wabaNumberId));
    mocks.transaction.mockImplementationOnce(async (callback) => {
      await callback(tx);
      throw new Prisma.PrismaClientKnownRequestError("serialization conflict", { code: "P2034", clientVersion: "test" });
    });

    await expect(findOrCreateInboundWhatsAppConversation({ ...secondary, metaMessageId })).resolves.toBeNull();

    expect(mocks.message).toHaveBeenCalledTimes(2);
    expect(mocks.message).toHaveBeenLastCalledWith({ where: { metaMessageId }, select: { id: true } });
    expect(mocks.find).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
