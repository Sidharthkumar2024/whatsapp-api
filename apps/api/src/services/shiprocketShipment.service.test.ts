import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  integration: vi.fn(), order: vi.fn(), conversation: vi.fn(), contact: vi.fn(),
  link: vi.fn(), links: vi.fn(), receipt: vi.fn(), upsert: vi.fn(), remove: vi.fn(),
  flows: vi.fn(), runs: vi.fn(), features: vi.fn(), transaction: vi.fn(), conversations: vi.fn(),
}));
vi.mock("@nexaflow/db", () => {
  const tx = {
    integration: { findFirst: m.integration }, order: { findFirst: m.order },
    conversation: { findFirst: m.conversation, findMany: m.conversations }, contact: { findFirst: m.contact },
    integrationObjectLink: { findFirst: m.link, findMany: m.links, createMany: m.receipt, upsert: m.upsert, deleteMany: m.remove },
    chatbotFlow: { findMany: m.flows }, flowRun: { createMany: m.runs },
  };
  return { prisma: { ...tx, $transaction: (...args: unknown[]) => m.transaction(...args) },
    Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" }, PrismaClientKnownRequestError: class extends Error {} },
    __tx: tx,
  };
});
vi.mock("./features.service", () => ({ getTenantFeatures: m.features }));
vi.mock("./flow/flowTrigger.service", () => ({ MAX_RUNS_PER_EVENT: 5 }));

import { prisma } from "@nexaflow/db";
import { bindShiprocketShipment, listShiprocketShipments, queueShiprocketShipmentStatus, removeShiprocketShipment, shipmentStatusKey, shiprocketConversationOptions } from "./shiprocketShipment.service";

const metadata = { version: 1, orderId: "order-1", contactId: "contact-1", conversationId: "chat-1", awb: "AWB123", providerOrderId: "store-order-42" };
const delivery = { tenantId: "t1", integrationId: "sr1", awb: "AWB123", providerOrderId: "store-order-42", status: "OUT FOR DELIVERY", verified: true };

beforeEach(() => {
  vi.resetAllMocks();
  m.integration.mockResolvedValue({ id: "sr1" });
  m.order.mockResolvedValue({ id: "order-1", contactId: "contact-1" });
  m.conversation.mockImplementation(({ where }) => Promise.resolve(where.chatbotPaused ? null : { id: "chat-1" }));
  m.contact.mockResolvedValue({ id: "contact-1" });
  m.link.mockResolvedValue({ id: "binding-1", metadata });
  m.links.mockResolvedValue([]);
  m.receipt.mockResolvedValue({ count: 1 });
  m.flows.mockResolvedValue([{ id: "flow-1" }]);
  m.runs.mockResolvedValue({ count: 1 });
  m.features.mockResolvedValue({ flows: true, integrations: true });
  m.conversations.mockResolvedValue([{ id: "chat-1" }]);
  m.remove.mockResolvedValue({ count: 1 });
  m.upsert.mockImplementation(({ create }) => Promise.resolve({ id: "binding-1", ...create, createdAt: new Date("2026-11-20T00:00:00Z") }));
  m.transaction.mockImplementation(work => work(prisma));
});

describe("verified Shiprocket customer shipment automation", () => {
  it("never uses unverified callbacks to access a customer", async () => {
    expect(await queueShiprocketShipmentStatus({ ...delivery, verified: false })).toEqual({ outcome: "unverified", scheduled: 0 });
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("does not automate a BASIC partner plan or inactive connection", async () => {
    m.features.mockResolvedValueOnce({ flows: false, integrations: false });
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("automation_unavailable");
    m.integration.mockResolvedValueOnce(null);
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("integration_inactive");
    expect(m.runs).not.toHaveBeenCalled();
  });

  it("requires the exact tenant, integration, provider order and AWB binding", async () => {
    m.link.mockResolvedValueOnce(null);
    expect(await queueShiprocketShipmentStatus(delivery)).toEqual({ outcome: "unbound_shipment", scheduled: 0 });
    expect(m.link).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1", integrationId: "sr1", objectType: "shiprocket_shipment" }) }));
    const first = m.link.mock.calls[0][0].where.remoteId;
    await queueShiprocketShipmentStatus({ ...delivery, awb: "AWB999" });
    expect(m.link.mock.calls[1][0].where.remoteId).not.toBe(first);
    await queueShiprocketShipmentStatus({ ...delivery, providerOrderId: "another-order" });
    expect(m.link.mock.calls[2][0].where.remoteId).not.toBe(first);
  });

  it("reaches the customer of the store order with the same number, without a link made by hand", async () => {
    m.link.mockResolvedValue(null);
    m.links.mockResolvedValue([{ metadata: { contactId: "contact-1" } }, { metadata: { contactId: "contact-1" } }]);
    expect(await queueShiprocketShipmentStatus({ ...delivery, providerOrderId: " #1042 " })).toEqual({ outcome: "processed", scheduled: 1 });
    expect(m.links).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      tenantId: "t1", objectType: "store_order_customer", remoteId: "1042",
      integration: { tenantId: "t1", status: "CONNECTED", provider: { in: ["SHOPIFY", "WOOCOMMERCE"] } } }) }));
    expect(m.order).not.toHaveBeenCalled();
    expect(m.runs.mock.calls[0][0].data[0]).toMatchObject({ contactId: "contact-1", conversationId: "chat-1" });
    m.contact.mockResolvedValueOnce(null);
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("no_consent");
  });

  it("messages nobody when two stores share the order number", async () => {
    m.link.mockResolvedValue(null);
    m.links.mockResolvedValue([{ metadata: { contactId: "contact-1" } }, { metadata: { contactId: "contact-2" } }]);
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("unbound_shipment");
    expect(m.runs).not.toHaveBeenCalled();
  });

  it("rechecks the order/contact/conversation relationship before claiming a receipt", async () => {
    m.order.mockResolvedValueOnce(null);
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("binding_unavailable");
    expect(m.order).toHaveBeenCalledWith({ where: { id: "order-1", tenantId: "t1", contactId: "contact-1", status: { not: "CANCELLED" } }, select: { id: true } });
    expect(m.receipt).not.toHaveBeenCalled();
    m.conversation.mockResolvedValueOnce(null);
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("binding_unavailable");
    expect(m.runs).not.toHaveBeenCalled();
  });

  it("records a received status but never bypasses WhatsApp opt-in", async () => {
    m.contact.mockResolvedValueOnce(null);
    expect(await queueShiprocketShipmentStatus(delivery)).toEqual({ outcome: "no_consent", scheduled: 0 });
    expect(m.contact).toHaveBeenCalledWith({ where: { id: "contact-1", tenantId: "t1", channel: "WHATSAPP", optedOut: false, optedInAt: { not: null }, mergedIntoId: null }, select: { id: true } });
    expect(m.receipt).toHaveBeenCalledOnce();
    expect(m.runs).not.toHaveBeenCalled();
  });

  it("does not replay a received status after the chat was paused", async () => {
    m.conversation.mockImplementation(({ where }) => Promise.resolve({ id: where.chatbotPaused ? "paused" : "chat-1" }));
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("chatbot_paused");
    expect(m.runs).not.toHaveBeenCalled();
    m.receipt.mockResolvedValueOnce({ count: 0 });
    expect((await queueShiprocketShipmentStatus(delivery)).outcome).toBe("duplicate_status");
  });

  it("writes one stable status receipt with published flow runs in a serializable transaction", async () => {
    expect(await queueShiprocketShipmentStatus(delivery)).toEqual({ outcome: "processed", scheduled: 1 });
    expect(m.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(m.flows).toHaveBeenCalledWith({ where: { tenantId: "t1", trigger: "shiprocket_shipment_status", isActive: true, isPublished: true,
      OR: [{ triggerKeywords: { isEmpty: true } }, { triggerKeywords: { has: "out_for_delivery" } }] }, orderBy: { id: "asc" }, take: 5, select: { id: true } });
    const row = m.runs.mock.calls[0][0].data[0];
    expect(row).toMatchObject({ tenantId: "t1", flowId: "flow-1", contactId: "contact-1", conversationId: "chat-1", status: "WAITING" });
    expect(JSON.parse(row.context)).toMatchObject({ shipmentAwb: "AWB123", shipmentOrderId: "store-order-42", shipmentStatusKey: "out_for_delivery", orderId: "order-1" });
  });

  it("deduplicates case/spacing changes and allows another distinct status once", async () => {
    const receipts = new Set<string>();
    m.receipt.mockImplementation(({ data }) => {
      const id = data[0].remoteId;
      const count = receipts.has(id) ? 0 : 1;
      receipts.add(id);
      return Promise.resolve({ count });
    });
    expect((await queueShiprocketShipmentStatus(delivery)).scheduled).toBe(1);
    expect((await queueShiprocketShipmentStatus({ ...delivery, status: "  out  for delivery ", awb: "awb123" })).outcome).toBe("duplicate_status");
    expect((await queueShiprocketShipmentStatus({ ...delivery, status: "DELIVERED" })).scheduled).toBe(1);
    expect(m.runs).toHaveBeenCalledTimes(2);
  });

  it("propagates a temporary write failure so the provider can retry", async () => {
    m.runs.mockRejectedValueOnce(new Error("Database temporarily unavailable"));
    await expect(queueShiprocketShipmentStatus(delivery)).rejects.toThrow("Database temporarily unavailable");
  });
});

describe("authenticated shipment binding", () => {
  const actor = { tenantId: "t1", integrationId: "sr1", userId: "agent-1", role: "AGENT" as const,
    shipment: { orderId: "order-1", conversationId: "chat-1", providerOrderId: "store-order-42", awb: "awb123" } };

  it("derives the recipient from the tenant order and enforces assigned-conversation access", async () => {
    m.link.mockResolvedValueOnce(null);
    const result = await bindShiprocketShipment(actor);
    expect(result).toMatchObject({ contactId: "contact-1", conversationId: "chat-1", awb: "AWB123", providerOrderId: "store-order-42" });
    expect(m.conversation).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1", contactId: "contact-1", agentId: "agent-1" }) }));
    expect(m.upsert.mock.calls[0][0].create).toMatchObject({ tenantId: "t1", integrationId: "sr1", objectType: "shiprocket_shipment" });
  });

  it.each(["integration", "order", "conversation"] as const)("refuses an unavailable %s before saving a mapping", async (key) => {
    m[key].mockResolvedValueOnce(null);
    await expect(bindShiprocketShipment(actor)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("refuses mapping an existing provider shipment onto another local order", async () => {
    m.link.mockResolvedValueOnce({ localId: "another-order-binding" });
    await expect(bindShiprocketShipment(actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("deletes only the owned shipment binding, leaving event receipts intact", async () => {
    await removeShiprocketShipment("t1", "sr1", "binding-1", actor);
    expect(m.remove).toHaveBeenCalledWith({ where: expect.objectContaining({ id: "binding-1", tenantId: "t1", integrationId: "sr1", objectType: "shiprocket_shipment" }) });
  });

  it("filters both selectable chats and existing bindings by the member's number/assignment access", async () => {
    const scoped = { ...actor, chatAccess: { chatScope: "assigned", numberIds: ["sales-number"] } };
    await shiprocketConversationOptions({ ...scoped, orderId: "order-1" });
    expect(m.conversations.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", contactId: "contact-1", AND: expect.any(Array) });
    m.links.mockResolvedValueOnce([{ id: "binding-1", metadata, remoteId: "stable-ref", createdAt: new Date() }]);
    m.conversations.mockResolvedValueOnce([]);
    expect(await listShiprocketShipments("t1", "sr1", scoped)).toEqual([]);
    m.conversation.mockResolvedValueOnce(null);
    await expect(removeShiprocketShipment("t1", "sr1", "binding-1", scoped)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("normalizes textual provider status keys without making up delivery states", () => {
    expect(shipmentStatusKey("  OUT FOR DELIVERY ")).toBe("out_for_delivery");
    expect(shipmentStatusKey("RTO - In Transit")).toBe("rto_in_transit");
  });
});
