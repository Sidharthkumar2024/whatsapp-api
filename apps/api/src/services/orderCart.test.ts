import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  orderFindFirst: vi.fn(), orderCreate: vi.fn(), orderUpdateMany: vi.fn(), productFindMany: vi.fn(), convFindFirst: vi.fn(), send: vi.fn(),
}));
vi.mock("@nexaflow/db", async () => {
  const actual = await vi.importActual<typeof import("@nexaflow/db")>("@nexaflow/db");
  return {
    Prisma: actual.Prisma,
    prisma: {
      order: { findFirst: m.orderFindFirst, create: m.orderCreate, updateMany: m.orderUpdateMany },
      catalogProduct: { findMany: m.productFindMany },
      conversation: { findFirst: m.convFindFirst },
    },
  };
});
vi.mock("./conversationSend.service", () => ({ sendConversationReply: m.send }));
vi.mock("./flow/flowTrigger.service", () => ({ dispatchFlowTriggers: vi.fn(async () => undefined) }));

import { describeInbound, extractInboundCart } from "./whatsappInboundParse.service";
import { createOrderFromCart, notifyOrderStatus, orderRef } from "./order.service";
import { canTransition } from "./orderStatusCore";

const cartMsg = {
  type: "order",
  order: {
    catalog_id: "cat1",
    text: "Please deliver after 6",
    product_items: [
      { product_retailer_id: "SKU-1", quantity: 2, item_price: 199.5, currency: "INR" },
      { product_retailer_id: "SKU-2", quantity: "1", item_price: "50", currency: "INR" },
      { product_retailer_id: "", quantity: 1, item_price: 10 },
      { product_retailer_id: "BAD", quantity: 0, item_price: 10 },
      { product_retailer_id: "NEG", quantity: 1, item_price: -1 },
    ],
  },
};

const orderRow = (over: Record<string, unknown> = {}) => ({
  id: "ord_abc123", tenantId: "t1", contactId: "c1", status: "PLACED", currency: "INR", subtotal: 0, total: 0, note: null, paymentRef: null,
  source: "WHATSAPP_CART", notifiedStatus: null, notifiedAt: null, createdAt: new Date(), updatedAt: new Date(), items: [], ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.orderFindFirst.mockResolvedValue(null);
  m.productFindMany.mockResolvedValue([{ id: "p1", retailerId: "SKU-1", title: "Blue mug" }]);
  m.orderCreate.mockImplementation(async ({ data }) => orderRow({ ...data, items: data.items.create.map((i: object, n: number) => ({ id: `i${n}`, ...i })) }));
});

describe("extractInboundCart", () => {
  it("reads valid lines, skips bad ones and converts prices to paise", () => {
    expect(extractInboundCart(cartMsg)).toEqual({
      catalogId: "cat1", note: "Please deliver after 6", currency: "INR",
      items: [{ retailerId: "SKU-1", quantity: 2, unitPrice: 19950 }, { retailerId: "SKU-2", quantity: 1, unitPrice: 5000 }],
    });
  });
  it("ignores other message types and empty carts", () => {
    expect(extractInboundCart({ type: "text" })).toBeNull();
    expect(extractInboundCart({ type: "order", order: { product_items: [] } })).toBeNull();
  });
  it("describes a cart in the inbox", () => {
    expect(describeInbound(cartMsg)).toBe("🛒 Sent a cart: 3 items, INR 449\nPlease deliver after 6");
  });
});

describe("createOrderFromCart", () => {
  it("creates a PLACED order with matched titles and the SKU for unknown items", async () => {
    const order = await createOrderFromCart({ tenantId: "t1", contactId: "c1", messageId: "wamid.1", cart: extractInboundCart(cartMsg)! });
    const data = m.orderCreate.mock.calls[0][0].data;
    expect(m.productFindMany.mock.calls[0][0].where).toEqual({ tenantId: "t1", retailerId: { in: ["SKU-1", "SKU-2"] } });
    expect(data).toMatchObject({ tenantId: "t1", contactId: "c1", status: "PLACED", source: "WHATSAPP_CART", sourceMessageId: "wamid.1", subtotal: 44900, total: 44900 });
    expect(data.items.create).toEqual([
      { productId: "p1", retailerId: "SKU-1", title: "Blue mug", unitPrice: 19950, quantity: 2 },
      { productId: null, retailerId: "SKU-2", title: "SKU-2", unitPrice: 5000, quantity: 1 },
    ]);
    expect(order.itemCount).toBe(2);
  });
  it("returns the existing order when the same cart message arrives again", async () => {
    m.orderFindFirst.mockResolvedValue(orderRow({ id: "existing" }));
    const order = await createOrderFromCart({ tenantId: "t1", contactId: "c1", messageId: "wamid.1", cart: extractInboundCart(cartMsg)! });
    expect(order.id).toBe("existing");
    expect(m.orderFindFirst.mock.calls[0][0].where).toEqual({ tenantId: "t1", sourceMessageId: "wamid.1" });
    expect(m.orderCreate).not.toHaveBeenCalled();
  });
});

describe("notifyOrderStatus", () => {
  const recent = new Date(Date.now() - 60 * 60 * 1000);
  it("sends the status message through the normal reply path and records it", async () => {
    m.orderFindFirst.mockResolvedValue({ id: "ord_abc123", status: "PACKED", contactId: "c1" });
    m.convFindFirst.mockResolvedValue({ id: "conv1", lastInboundAt: recent, contact: { optedOut: false } });
    expect(await notifyOrderStatus({ tenantId: "t1", orderId: "ord_abc123", actorUserId: "u1" })).toEqual({ sent: true });
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "t1", conversationId: "conv1", actorUserId: "u1", body: "Your order #ABC123 is packed and will be shipped soon.",
    }));
    expect(m.convFindFirst.mock.calls[0][0].where).toEqual({ tenantId: "t1", contactId: "c1", channel: "WHATSAPP" });
    expect(m.orderUpdateMany.mock.calls[0][0]).toMatchObject({ where: { id: "ord_abc123", tenantId: "t1" }, data: { notifiedStatus: "PACKED" } });
  });
  it("does not send outside the 24-hour window, to opted-out customers, or without a chat", async () => {
    m.orderFindFirst.mockResolvedValue({ id: "o1", status: "SHIPPED", contactId: "c1" });
    m.convFindFirst.mockResolvedValueOnce({ id: "conv1", lastInboundAt: new Date(Date.now() - 25 * 3600_000), contact: { optedOut: false } });
    expect(await notifyOrderStatus({ tenantId: "t1", orderId: "o1" })).toEqual({ sent: false, reason: "window_closed" });
    m.convFindFirst.mockResolvedValueOnce({ id: "conv1", lastInboundAt: recent, contact: { optedOut: true } });
    expect(await notifyOrderStatus({ tenantId: "t1", orderId: "o1" })).toEqual({ sent: false, reason: "opted_out" });
    m.convFindFirst.mockResolvedValueOnce(null);
    expect(await notifyOrderStatus({ tenantId: "t1", orderId: "o1" })).toEqual({ sent: false, reason: "no_chat" });
    m.orderFindFirst.mockResolvedValueOnce({ id: "o1", status: "SHIPPED", contactId: null });
    expect(await notifyOrderStatus({ tenantId: "t1", orderId: "o1" })).toEqual({ sent: false, reason: "no_contact" });
    expect(m.send).not.toHaveBeenCalled();
    expect(m.orderUpdateMany).not.toHaveBeenCalled();
  });
  it("reports a failed send and does not mark the order as told", async () => {
    m.orderFindFirst.mockResolvedValue({ id: "o1", status: "DELIVERED", contactId: "c1" });
    m.convFindFirst.mockResolvedValue({ id: "conv1", lastInboundAt: recent, contact: { optedOut: false } });
    m.send.mockRejectedValueOnce(new Error("Insufficient wallet balance"));
    expect(await notifyOrderStatus({ tenantId: "t1", orderId: "o1" })).toEqual({ sent: false, reason: "send_failed", detail: "Insufficient wallet balance" });
    expect(m.orderUpdateMany).not.toHaveBeenCalled();
  });
  it("uses a custom message with the order reference filled in", async () => {
    m.orderFindFirst.mockResolvedValue({ id: "ord_xyz789", status: "SHIPPED", contactId: "c1" });
    m.convFindFirst.mockResolvedValue({ id: "conv1", lastInboundAt: recent, contact: { optedOut: false } });
    await notifyOrderStatus({ tenantId: "t1", orderId: "ord_xyz789", message: "Order {ref} left our store." });
    expect(m.send.mock.calls[0][0].body).toBe("Order #XYZ789 left our store.");
    expect(orderRef("ord_xyz789")).toBe("#XYZ789");
  });
});

describe("order status moves", () => {
  it("allows packing and delivery in order, and never backwards", () => {
    expect(canTransition("CONFIRMED", "PACKED")).toBe(true);
    expect(canTransition("PAID", "PACKED")).toBe(true);
    expect(canTransition("PACKED", "SHIPPED")).toBe(true);
    expect(canTransition("SHIPPED", "DELIVERED")).toBe(true);
    expect(canTransition("SHIPPED", "CANCELLED")).toBe(false);
    expect(canTransition("DELIVERED", "SHIPPED")).toBe(false);
    expect(canTransition("PLACED", "PACKED")).toBe(false);
  });
});
