import { Prisma, prisma, type Order } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { computeOrderTotals } from "./orderTotalsCore";
import { canTransition } from "./orderStatusCore";
import type { InboundCart } from "./whatsappInboundParse.service";

// =====================================================================
// Orders — commerce orders + line items. Relation-free at the tenant level
// (tenantId scalar); OrderItem is a child of Order. Totals are computed with the
// pure orderTotalsCore so the stored subtotal/total always match the lines.
// =====================================================================

const ORDER_STATUSES = ["PLACED", "CONFIRMED", "PAID", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED"] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

export interface OrderItemView {
  id: string;
  productId: string | null;
  title: string;
  unitPrice: number;
  quantity: number;
}

export interface OrderView {
  id: string;
  contactId: string | null;
  contactName?: string | null;
  status: string;
  currency: string;
  subtotal: number;
  total: number;
  note: string | null;
  paymentRef: string | null;
  itemCount: number;
  source: string;
  notifiedStatus: string | null;
  notifiedAt: string | null;
  createdAt: string;
}

export interface OrderDetail extends OrderView {
  items: OrderItemView[];
}

function dispatchOrderFlow(
  order: Pick<Order, "id" | "tenantId" | "contactId" | "status" | "total" | "currency">,
  previousStatus?: Order["status"],
): void {
  const contactId = order.contactId;
  if (!contactId || previousStatus === order.status) return;

  // The flow engine's AI tools also read orders. Load dispatch only on a write.
  void import("./flow/flowTrigger.service")
    .then(({ dispatchFlowTriggers }) => dispatchFlowTriggers({
      tenantId: order.tenantId,
      contactId,
      trigger: previousStatus ? "order_status_changed" : "order_created",
      initialVars: {
        order: {
          id: order.id,
          status: order.status,
          previousStatus: previousStatus ?? null,
          totalMinor: order.total,
          currency: order.currency,
        },
      },
    }))
    .catch((error: unknown) => console.error("[order:flow-trigger]", error));
}

export async function listOrders(tenantId: string, withContactNames = false): Promise<OrderView[]> {
  const rows = await prisma.order.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    include: { items: { select: { id: true } } },
  });
  const contactIds = withContactNames ? [...new Set(rows.flatMap((o) => o.contactId ?? []))] : [];
  const names = new Map(contactIds.length
    ? (await prisma.contact.findMany({ where: { tenantId, id: { in: contactIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name])
    : []);
  return rows.map((o) => ({
    id: o.id,
    contactId: o.contactId,
    ...(withContactNames && { contactName: names.get(o.contactId ?? "") ?? null }),
    status: o.status,
    currency: o.currency,
    subtotal: o.subtotal,
    total: o.total,
    note: o.note,
    paymentRef: o.paymentRef,
    itemCount: o.items.length,
    source: o.source,
    notifiedStatus: o.notifiedStatus,
    notifiedAt: o.notifiedAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
  }));
}

async function findScoped(tenantId: string, id: string) {
  const row = await prisma.order.findFirst({
    where: { id, tenantId },
    include: { items: true },
  });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Order not found.");
  return row;
}

function toOrderDetail(o: Prisma.OrderGetPayload<{ include: { items: true } }>): OrderDetail {
  return {
    id: o.id,
    contactId: o.contactId,
    status: o.status,
    currency: o.currency,
    subtotal: o.subtotal,
    total: o.total,
    note: o.note,
    paymentRef: o.paymentRef,
    itemCount: o.items.length,
    source: o.source,
    notifiedStatus: o.notifiedStatus,
    notifiedAt: o.notifiedAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      title: i.title,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
    })),
  };
}

export async function getOrder(tenantId: string, id: string): Promise<OrderDetail> {
  return toOrderDetail(await findScoped(tenantId, id));
}

export interface OrderItemInput {
  productId?: string | null;
  title: string;
  unitPrice: number;
  quantity: number;
}

export interface CreateOrderInput {
  contactId?: string | null;
  currency?: string;
  note?: string | null;
  items: OrderItemInput[];
}

export async function createOrder(tenantId: string, input: CreateOrderInput): Promise<OrderDetail> {
  if (!input.items || input.items.length === 0) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "An order needs at least one item.");
  }
  if (input.contactId != null) {
    const contact = await prisma.contact.findFirst({
      where: { id: input.contactId, tenantId },
      select: { id: true },
    });
    if (!contact) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Order contact was not found in this account.");
    }
  }

  const productIds = new Set(
    input.items.map((item) => item.productId).filter((id): id is string => id != null),
  );
  if (productIds.size > 0) {
    const productCount = await prisma.catalogProduct.count({
      where: { tenantId, id: { in: [...productIds] } },
    });
    if (productCount !== productIds.size) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "An order product was not found in this account.");
    }
  }

  const totals = computeOrderTotals(
    input.items.map((i) => ({ unitPrice: i.unitPrice, quantity: i.quantity })),
  );
  const order = await prisma.order.create({
    data: {
      tenantId,
      contactId: input.contactId ?? null,
      currency: input.currency ?? "INR",
      note: input.note?.trim() || null,
      subtotal: totals.subtotal,
      total: totals.total,
      status: "PLACED",
      items: {
        create: input.items.map((i) => ({
          productId: i.productId ?? null,
          title: i.title.trim(),
          unitPrice: Math.max(0, Math.round(i.unitPrice)),
          quantity: Math.max(1, Math.floor(i.quantity)),
        })),
      },
    },
    include: { items: true },
  });
  dispatchOrderFlow(order);
  return toOrderDetail(order);
}

export async function setOrderStatus(
  tenantId: string,
  id: string,
  status: OrderStatusValue,
  paymentRef?: string | null,
): Promise<OrderDetail> {
  const current = await findScoped(tenantId, id);
  if (!canTransition(current.status, status)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Cannot change order from ${current.status} to ${status}.`,
    );
  }
  try {
    const updated = await prisma.order.update({
      where: {
        id,
        tenantId,
        status: current.status,
        paymentRef: current.paymentRef,
        updatedAt: current.updatedAt,
      },
      data: { status, ...(paymentRef !== undefined ? { paymentRef } : {}) },
      include: { items: true },
    });
    dispatchOrderFlow(updated, current.status);
    return toOrderDetail(updated);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The order changed while saving. Reload it and try again.");
    }
    throw error;
  }
}

export async function deleteOrder(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.order.delete({ where: { id } });
}

// ---------------------------------------------------------------------
// WhatsApp carts and customer updates (ADR-074)
// ---------------------------------------------------------------------

/**
 * Turn a cart the customer sent from the catalog into a PLACED order. Lines
 * are matched to this tenant's catalog products by SKU for the title; the
 * price is what WhatsApp showed the customer. One order per cart message:
 * a replay returns the existing order.
 */
export async function createOrderFromCart(args: {
  tenantId: string;
  contactId: string;
  messageId: string;
  cart: InboundCart;
}): Promise<OrderDetail> {
  const existing = await prisma.order.findFirst({ where: { tenantId: args.tenantId, sourceMessageId: args.messageId }, include: { items: true } });
  if (existing) return toOrderDetail(existing);
  const skus = [...new Set(args.cart.items.map((i) => i.retailerId))];
  const products = await prisma.catalogProduct.findMany({
    where: { tenantId: args.tenantId, retailerId: { in: skus } },
    select: { id: true, retailerId: true, title: true },
  });
  const bySku = new Map(products.map((p) => [p.retailerId, p]));
  const totals = computeOrderTotals(args.cart.items);
  try {
    const order = await prisma.order.create({
      data: {
        tenantId: args.tenantId,
        contactId: args.contactId,
        currency: args.cart.currency,
        note: args.cart.note,
        subtotal: totals.subtotal,
        total: totals.total,
        status: "PLACED",
        source: "WHATSAPP_CART",
        sourceMessageId: args.messageId,
        metaCatalogId: args.cart.catalogId,
        items: {
          create: args.cart.items.map((i) => ({
            productId: bySku.get(i.retailerId)?.id ?? null,
            retailerId: i.retailerId,
            title: (bySku.get(i.retailerId)?.title ?? i.retailerId).slice(0, 200),
            unitPrice: i.unitPrice,
            quantity: i.quantity,
          })),
        },
      },
      include: { items: true },
    });
    dispatchOrderFlow(order);
    return toOrderDetail(order);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.order.findFirst({ where: { tenantId: args.tenantId, sourceMessageId: args.messageId }, include: { items: true } });
      if (again) return toOrderDetail(again);
    }
    throw error;
  }
}

export const ORDER_UPDATE_TEXT: Partial<Record<OrderStatusValue, string>> = {
  CONFIRMED: "Your order {ref} is confirmed. We'll let you know when it's on its way.",
  PAID: "We've received your payment for order {ref}. Thank you!",
  PACKED: "Your order {ref} is packed and will be shipped soon.",
  SHIPPED: "Your order {ref} is on its way.",
  DELIVERED: "Your order {ref} has been delivered. Thank you for shopping with us!",
  CANCELLED: "Your order {ref} has been cancelled. Reply here if you have any questions.",
};

/** Short reference customers see, e.g. #A1B2C3. */
export function orderRef(id: string): string {
  return `#${id.slice(-6).toUpperCase()}`;
}

export type OrderNotifyResult =
  | { sent: true }
  | { sent: false; reason: "no_contact" | "no_chat" | "opted_out" | "window_closed" | "no_message" | "send_failed"; detail?: string };

const WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Tell the customer about a status change on WhatsApp. Uses the normal reply
 * path (opt-out, compliance, wallet, throttle; debit only after the provider
 * accepts). Only inside the 24-hour window; outside it, nothing is sent and
 * the caller is told why. Never throws.
 */
export async function notifyOrderStatus(args: {
  tenantId: string;
  orderId: string;
  actorUserId?: string;
  message?: string;
}): Promise<OrderNotifyResult> {
  const order = await prisma.order.findFirst({ where: { id: args.orderId, tenantId: args.tenantId }, select: { id: true, status: true, contactId: true } });
  if (!order?.contactId) return { sent: false, reason: "no_contact" };
  const text = (args.message ?? ORDER_UPDATE_TEXT[order.status as OrderStatusValue] ?? "").replace(/\{ref\}/g, orderRef(order.id)).trim();
  if (!text) return { sent: false, reason: "no_message" };
  const conversation = await prisma.conversation.findFirst({
    where: { tenantId: args.tenantId, contactId: order.contactId, channel: "WHATSAPP" },
    orderBy: { lastInboundAt: { sort: "desc", nulls: "last" } },
    select: { id: true, lastInboundAt: true, contact: { select: { optedOut: true } } },
  });
  if (!conversation) return { sent: false, reason: "no_chat" };
  if (conversation.contact.optedOut) return { sent: false, reason: "opted_out" };
  if (!conversation.lastInboundAt || Date.now() - conversation.lastInboundAt.getTime() > WINDOW_MS) return { sent: false, reason: "window_closed" };
  try {
    const { sendConversationReply } = await import("./conversationSend.service");
    await sendConversationReply({
      tenantId: args.tenantId,
      conversationId: conversation.id,
      body: text,
      actorUserId: args.actorUserId,
      reason: `Order update ${orderRef(order.id)}`,
    });
  } catch (error) {
    return { sent: false, reason: "send_failed", detail: error instanceof Error ? error.message.slice(0, 200) : undefined };
  }
  await prisma.order.updateMany({ where: { id: order.id, tenantId: args.tenantId }, data: { notifiedStatus: order.status, notifiedAt: new Date() } });
  return { sent: true };
}
