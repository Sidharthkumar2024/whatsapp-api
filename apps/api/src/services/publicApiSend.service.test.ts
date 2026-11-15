import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  numberFindFirst: vi.fn(),
  contactFindUnique: vi.fn(),
  conversationFindFirst: vi.fn(),
  conversationUpdateMany: vi.fn(),
  reply: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  ConversationChannel: { WHATSAPP: "WHATSAPP" },
  prisma: {
    wabaNumber: { findFirst: m.numberFindFirst },
    contact: { findUnique: m.contactFindUnique },
    conversation: { findFirst: m.conversationFindFirst, updateMany: m.conversationUpdateMany },
  },
}));
vi.mock("./conversationSend.service", () => ({ sendConversationReply: m.reply }));
vi.mock("./templateSend.service", () => ({ normalizePhone: (p: string) => `+${p.replace(/\D/g, "")}` }));

import { chooseApiNumber, conversationNumberScope, resolveApiNumber, sendApiText } from "./publicApiSend.service";
import { isReplyWindowOpen } from "../lib/whatsappReplyWindow";

const HOUR = 3_600_000;

beforeEach(() => {
  vi.clearAllMocks();
  m.conversationUpdateMany.mockResolvedValue({ count: 1 });
  m.reply.mockResolvedValue({ message: { id: "msg_1" }, metaMessageId: "wamid.1" });
});

describe("number choice (ADR-088)", () => {
  it("keeps a tied key on its number and lets other keys choose", () => {
    expect(chooseApiNumber("n1", undefined)).toEqual({ ok: true, numberId: "n1" });
    expect(chooseApiNumber("n1", "n1")).toEqual({ ok: true, numberId: "n1" });
    expect(chooseApiNumber("n1", "n2")).toEqual({ ok: false });
    expect(chooseApiNumber(null, "n2")).toEqual({ ok: true, numberId: "n2" });
    expect(chooseApiNumber(null, undefined)).toEqual({ ok: true, numberId: null });
  });

  it("refuses another number, a removed key number and an unknown number", async () => {
    await expect(resolveApiNumber("t1", "n1", "n2")).rejects.toMatchObject({ statusCode: 403, code: "NUMBER_NOT_ALLOWED" });
    m.numberFindFirst.mockResolvedValueOnce(null);
    await expect(resolveApiNumber("t1", "n1", undefined)).rejects.toMatchObject({ statusCode: 403, code: "NUMBER_NOT_ALLOWED" });
    m.numberFindFirst.mockResolvedValueOnce({ id: "n9", status: "DISABLED" });
    await expect(resolveApiNumber("t1", null, "n9")).rejects.toMatchObject({ statusCode: 404, code: "NUMBER_NOT_FOUND" });
    expect(m.numberFindFirst).toHaveBeenLastCalledWith({ where: { id: "n9", tenantId: "t1" }, select: { id: true, status: true } });
    m.numberFindFirst.mockResolvedValueOnce({ id: "n2", status: "ACTIVE" });
    await expect(resolveApiNumber("t1", null, "n2")).resolves.toBe("n2");
    await expect(resolveApiNumber("t1", null, undefined)).resolves.toBeNull();
  });

  it("counts chats without a number as the main number's", async () => {
    m.numberFindFirst.mockResolvedValueOnce({ id: "main", isPrimary: true });
    expect(await conversationNumberScope("t1", null)).toEqual({ OR: [{ wabaNumberId: "main" }, { wabaNumberId: null }] });
    expect(m.numberFindFirst).toHaveBeenLastCalledWith({ where: { tenantId: "t1", isPrimary: true }, select: { id: true, isPrimary: true } });
    m.numberFindFirst.mockResolvedValueOnce({ id: "n2", isPrimary: false });
    expect(await conversationNumberScope("t1", "n2")).toEqual({ wabaNumberId: "n2" });
    m.numberFindFirst.mockResolvedValueOnce(null);
    expect(await conversationNumberScope("t1", "gone")).toEqual({ id: { in: [] } });
    m.numberFindFirst.mockResolvedValueOnce(null);
    expect(await conversationNumberScope("t1", null)).toEqual({ wabaNumberId: null });
  });
});

describe("24-hour window", () => {
  it("is open only within 24 hours of the customer's last message", () => {
    const now = Date.UTC(2026, 10, 13, 12);
    expect(isReplyWindowOpen(new Date(now - 23 * HOUR), now)).toBe(true);
    expect(isReplyWindowOpen(new Date(now - 24 * HOUR), now)).toBe(false);
    expect(isReplyWindowOpen(null, now)).toBe(false);
  });
});

describe("POST /messages/text (ADR-088)", () => {
  const base = { tenantId: "t1", phoneNumber: "+91 98765 43210", text: "Your order shipped", keyNumberId: null, keyName: "Shop" };

  it("answers WINDOW_CLOSED for an unknown number, an old chat or no chat", async () => {
    m.contactFindUnique.mockResolvedValueOnce(null);
    await expect(sendApiText(base)).rejects.toMatchObject({ statusCode: 409, code: "WINDOW_CLOSED" });
    expect(m.contactFindUnique).toHaveBeenCalledWith({ where: { tenantId_phoneNumber: { tenantId: "t1", phoneNumber: "+919876543210" } }, select: { id: true, optedOut: true } });

    m.contactFindUnique.mockResolvedValue({ id: "c1", optedOut: false });
    m.numberFindFirst.mockResolvedValue({ id: "main", isPrimary: true });
    m.conversationFindFirst.mockResolvedValueOnce({ id: "conv1", lastInboundAt: new Date(Date.now() - 25 * HOUR), wabaNumberId: null });
    await expect(sendApiText(base)).rejects.toMatchObject({ statusCode: 409, code: "WINDOW_CLOSED" });
    m.conversationFindFirst.mockResolvedValueOnce(null);
    await expect(sendApiText(base)).rejects.toMatchObject({ statusCode: 409, code: "WINDOW_CLOSED" });
    expect(m.reply).not.toHaveBeenCalled();
  });

  it("answers OPTED_OUT before looking for a chat", async () => {
    m.contactFindUnique.mockResolvedValueOnce({ id: "c1", optedOut: true });
    await expect(sendApiText(base)).rejects.toMatchObject({ statusCode: 403, code: "OPTED_OUT" });
    expect(m.conversationFindFirst).not.toHaveBeenCalled();
  });

  it("replies in the open chat on the chosen number through the normal send path", async () => {
    m.numberFindFirst
      .mockResolvedValueOnce({ id: "n2", status: "ACTIVE" }) // resolve
      .mockResolvedValueOnce({ id: "n2", isPrimary: false }); // scope
    m.contactFindUnique.mockResolvedValueOnce({ id: "c1", optedOut: false });
    m.conversationFindFirst.mockResolvedValueOnce({ id: "conv2", lastInboundAt: new Date(Date.now() - HOUR), wabaNumberId: "n2" });

    const out = await sendApiText({ ...base, requestedNumberId: "n2" });

    expect(m.conversationFindFirst.mock.calls[0][0].where).toEqual({ tenantId: "t1", contactId: "c1", channel: "WHATSAPP", AND: [{ wabaNumberId: "n2" }] });
    expect(m.reply).toHaveBeenCalledWith({ tenantId: "t1", conversationId: "conv2", body: "Your order shipped", reason: "Public API text (key Shop)" });
    expect(m.conversationUpdateMany).toHaveBeenCalledWith({ where: { id: "conv2", tenantId: "t1" }, data: { lastMessageAt: expect.any(Date), lastOutboundAt: expect.any(Date) } });
    expect(out).toEqual({ messageId: "msg_1", metaMessageId: "wamid.1", contactId: "c1", conversationId: "conv2", wabaNumberId: "n2" });
  });

  it("never sends from another number with a tied key", async () => {
    await expect(sendApiText({ ...base, keyNumberId: "n1", requestedNumberId: "n2" })).rejects.toMatchObject({ code: "NUMBER_NOT_ALLOWED" });
    expect(m.contactFindUnique).not.toHaveBeenCalled();
  });
});
