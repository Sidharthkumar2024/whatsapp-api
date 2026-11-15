import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  claimFind: vi.fn(), claimCreate: vi.fn(), claimUpdateMany: vi.fn(), claimFindMany: vi.fn(),
  rules: vi.fn(), ruleFind: vi.fn(), delivery: vi.fn(), transaction: vi.fn(),
  contactUpdateMany: vi.fn(), contactFind: vi.fn(), noteCreate: vi.fn(), sendText: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const tx = {
    reminderPaymentClaim: { findFirst: m.claimFind, createMany: m.claimCreate, updateMany: m.claimUpdateMany, findMany: m.claimFindMany },
    reminderRule: { findMany: m.rules, findFirst: m.ruleFind },
    reminderDelivery: { findFirst: m.delivery },
    contact: { updateMany: m.contactUpdateMany, findFirst: m.contactFind },
    conversationNote: { create: m.noteCreate },
  };
  m.transaction.mockImplementation(async (work) => work(tx));
  return { prisma: { ...tx, $transaction: m.transaction } };
});
vi.mock("./flow/nodes", () => ({ nodeRegistry: { MESSAGE: { run: m.sendText } } }));

import { cleanReference, handlePaymentClaimInbound, resolvePaymentClaim } from "./paymentClaim.service";
import { DEFAULT_ALREADY_PAID, RECIPES } from "./reminderRules";

const paymentRule = { id: "r1", kind: "date_field", config: RECIPES.find((r) => r.id === "payment_due")!.config };
const base = { tenantId: "t1", contactId: "c1", conversationId: "conv1" };
const button = { providerMessageId: "wamid.delivery", senderPhoneNumberId: "n1", labels: ["Already paid"] };
const paymentDueKey = "date:due_date:2026-11-15";
const now = new Date("2026-11-13T10:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  m.claimFind.mockResolvedValue(null);
  m.claimCreate.mockResolvedValue({ count: 1 });
  m.delivery.mockResolvedValue({ id: "d1", ruleId: "r1", rule: paymentRule, paymentDueKey, paymentButtonText: "Already paid" });
  m.contactUpdateMany.mockResolvedValue({ count: 1 });
  m.claimUpdateMany.mockResolvedValue({ count: 1 });
  m.noteCreate.mockResolvedValue({});
  m.sendText.mockResolvedValue({});
});

describe("Already paid tap (ADR-090)", () => {
  it("opens a claim for the signed sender's exact delivery and asks for the reference without applying a contact tag", async () => {
    expect(await handlePaymentClaimInbound({ ...base, button, now })).toBe(true);
    expect(m.delivery.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1", contactId: "c1", senderPhoneNumberId: "n1", providerMessageId: "wamid.delivery",
      testMode: false, status: "SENT", createdAt: { gte: new Date("2026-10-14T10:00:00Z") }, rule: { tenantId: "t1", enabled: true },
    });
    expect(m.contactUpdateMany).not.toHaveBeenCalled();
    expect(m.claimCreate.mock.calls[0][0]).toMatchObject({ skipDuplicates: true, data: {
      tenantId: "t1", contactId: "c1", ruleId: "r1", conversationId: "conv1", reminderDeliveryId: "d1", paymentDueKey,
    } });
    expect(m.sendText.mock.calls[0][0].config.text).toBe(DEFAULT_ALREADY_PAID.askText);
    expect(m.sendText.mock.calls[0][1]).toMatchObject({ tenantId: "t1", contactId: "c1", conversationId: "conv1" });
  });

  it("ignores unknown, legacy, and nonmatching buttons and does not use a typed label to create a claim", async () => {
    m.delivery.mockResolvedValueOnce(null);
    expect(await handlePaymentClaimInbound({ ...base, button, now })).toBe(false);
    m.delivery.mockResolvedValueOnce({ id: "legacy", ruleId: "r1", rule: paymentRule, paymentDueKey: null, paymentButtonText: null });
    expect(await handlePaymentClaimInbound({ ...base, button, now })).toBe(false);
    expect(await handlePaymentClaimInbound({ ...base, button: { ...button, labels: ["Other action"] }, now })).toBe(false);
    expect(await handlePaymentClaimInbound({ ...base, typedText: "Already paid", now })).toBe(false);
    expect(m.claimCreate).not.toHaveBeenCalled();
  });

  it("doesn't ask twice while a reference is awaited", async () => {
    m.claimFind.mockResolvedValueOnce({ id: "cl1" });
    expect(await handlePaymentClaimInbound({ ...base, button, now })).toBe(true);
    expect(m.claimCreate).not.toHaveBeenCalled();
    expect(m.sendText).not.toHaveBeenCalled();
  });

  it("does not open or consume a second claim from the same contact's other conversation", async () => {
    m.claimFind.mockResolvedValueOnce(null).mockResolvedValueOnce({ conversationId: "conv2" });
    expect(await handlePaymentClaimInbound({ ...base, button, now })).toBe(false);
    expect(m.claimCreate).not.toHaveBeenCalled();
    expect(m.sendText).not.toHaveBeenCalled();
  });
});

describe("payment reference (ADR-090)", () => {
  it("saves the next text as the reference, notes it in the chat and thanks the customer", async () => {
    m.claimFind.mockResolvedValue({ id: "cl1", status: "AWAITING_REFERENCE", ruleId: "r1", conversationId: "conv1" });
    m.contactFind.mockResolvedValue({ customFields: JSON.stringify({ due_date: "2026-11-15" }) });
    m.ruleFind.mockResolvedValue(paymentRule);
    const text = "UTR   412345678901\npaid via GPay";
    expect(await handlePaymentClaimInbound({ ...base, typedText: text, now })).toBe(true);
    expect(m.claimUpdateMany).toHaveBeenCalledWith({
      where: { id: "cl1", tenantId: "t1", contactId: "c1", conversationId: "conv1", status: "AWAITING_REFERENCE" },
      data: { status: "CLAIMED", reference: "UTR 412345678901 paid via GPay", referenceAt: now },
    });
    expect(JSON.parse(m.contactUpdateMany.mock.calls[0][0].data.customFields)).toEqual({ due_date: "2026-11-15", payment_reference: "UTR 412345678901 paid via GPay" });
    expect(m.noteCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", conversationId: "conv1", authorId: null });
    expect(m.sendText.mock.calls[0][0].config.text).toBe(DEFAULT_ALREADY_PAID.thanksText);
  });

  it.each(["conv2", null])("leaves a claim for conversation %s unchanged when text arrives in another chat", async (conversationId) => {
    m.claimFind.mockResolvedValue({ id: "cl1", status: "AWAITING_REFERENCE", ruleId: "r1", conversationId });
    expect(await handlePaymentClaimInbound({ ...base, typedText: "UTR 123", now })).toBe(false);
    expect(m.claimUpdateMany).not.toHaveBeenCalled();
    expect(m.contactUpdateMany).not.toHaveBeenCalled();
    expect(m.noteCreate).not.toHaveBeenCalled();
    expect(m.sendText).not.toHaveBeenCalled();
  });

  it("only waits a day, and never for an expired claim", async () => {
    await handlePaymentClaimInbound({ ...base, typedText: "123", now });
    expect(m.claimFind.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", contactId: "c1", conversationId: "conv1", status: "AWAITING_REFERENCE", claimedAt: { gte: new Date("2026-11-12T10:00:00Z"), lte: now } });
  });

  it("cleans and caps references", () => {
    expect(cleanReference("  a\n\tb  ")).toBe("a b");
    expect(cleanReference("x".repeat(500))).toHaveLength(120);
  });

  it("never throws into the inbound path", async () => {
    m.claimFind.mockRejectedValueOnce(new Error("db down"));
    expect(await handlePaymentClaimInbound({ ...base, typedText: "UTR 123", now })).toBe(false);
  });
});

describe("team decision (ADR-090)", () => {
  it("confirms only the linked due without changing any contact tags", async () => {
    m.claimFind.mockResolvedValueOnce({ id: "cl1", tenantId: "t1", contactId: "c1", status: "CLAIMED", paymentDueKey, reminderDeliveryId: "d1", reference: "UTR1" });
    const out = await resolvePaymentClaim("t1", "cl1", "u1", "paid");
    expect(m.claimUpdateMany.mock.calls[0][0]).toMatchObject({ where: { id: "cl1", tenantId: "t1", status: { in: ["AWAITING_REFERENCE", "CLAIMED"] } }, data: { status: "CONFIRMED", resolvedByUserId: "u1" } });
    expect(m.contactUpdateMany).not.toHaveBeenCalled();
    expect(out.after).toMatchObject({ status: "CONFIRMED", reference: "UTR1", paymentDueKey, reminderDeliveryId: "d1" });
  });

  it("records a legacy decision and releases only its pause tag", async () => {
    m.claimFind.mockResolvedValueOnce({ id: "cl1", tenantId: "t1", contactId: "c1", status: "AWAITING_REFERENCE", claimTag: "payment_claimed", paidTag: "paid" });
    m.contactFind.mockResolvedValue({ tags: ["payment_claimed", "vip"] });
    await resolvePaymentClaim("t1", "cl1", "u1", "paid");
    expect(m.contactUpdateMany).toHaveBeenCalledTimes(1);
    expect(m.contactUpdateMany).toHaveBeenCalledWith({ where: { id: "c1", tenantId: "t1" }, data: { tags: ["vip"] } });
  });

  it("keeps a legacy pause tag still in use by another open claim", async () => {
    m.claimFind.mockResolvedValueOnce({ id: "cl1", tenantId: "t1", contactId: "c1", status: "AWAITING_REFERENCE", claimTag: "payment_claimed" });
    m.claimFind.mockResolvedValueOnce({ id: "cl2" });
    await resolvePaymentClaim("t1", "cl1", "u1", "not_received");
    expect(m.contactUpdateMany).not.toHaveBeenCalled();
  });

  it("refuses other tenants' claims and second decisions", async () => {
    m.claimFind.mockResolvedValueOnce(null);
    await expect(resolvePaymentClaim("t2", "cl1", "u1", "paid")).rejects.toMatchObject({ statusCode: 404 });
    m.claimFind.mockResolvedValueOnce({ id: "cl1", status: "CONFIRMED" });
    await expect(resolvePaymentClaim("t1", "cl1", "u1", "paid")).rejects.toMatchObject({ statusCode: 409 });
    m.claimFind.mockResolvedValueOnce({ id: "cl1", status: "CLAIMED", contactId: "c1", claimTag: "x", paidTag: "paid" });
    m.claimUpdateMany.mockResolvedValueOnce({ count: 0 }); // resolved by someone else meanwhile
    await expect(resolvePaymentClaim("t1", "cl1", "u1", "paid")).rejects.toMatchObject({ statusCode: 409 });
  });
});
