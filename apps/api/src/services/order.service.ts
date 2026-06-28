import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { computeOrderTotals } from "./orderTotalsCore";
import { canTransition } from "./orderStatusCore";

// =====================================================================
// Orders — commerce orders + line items. Relation-free at the tenant level
// (tenantId scalar); OrderItem is a child of Order. Totals are computed with the
// pure orderTotalsCore so the stored subtotal/total always match the lines.
// =====================================================================

const ORDER_STATUSES = ["PLACED", "CONFIRMED", "PAID", "SHIPPED", "CANCELLED"] as const;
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
  status: string;
  currency: string;
  subtotal: number;
  total: number;
  note: string | null;
  paymentRef: string | null;
  itemCount: number;
  createdAt: string;
}

export interface OrderDetail extends OrderView {
  items: OrderItemView[];
}

export async function listOrders(tenantId: string): Promise<OrderView[]> {
  const rows = await prisma.order.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    include: { items: { select: { id: true } } },
  });
  return rows.map((o) => ({
    id: o.id,
    contactId: o.contactId,
    status: o.status,
    currency: o.currency,
    subtotal: o.subtotal,
    total: o.total,
    note: o.note,
    paymentRef: o.paymentRef,
    itemCount: o.items.length,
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

export async function getOrder(tenantId: string, id: string): Promise<OrderDetail> {
  const o = await findScoped(tenantId, id);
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
      status: "PLACED" as never,
      items: {
        create: input.items.map((i) => ({
          productId: i.productId ?? null,
          title: i.title.trim(),
          unitPrice: Math.max(0, Math.round(i.unitPrice)),
          quantity: Math.max(1, Math.floor(i.quantity)),
        })),
      },
    },
  });
  return getOrder(tenantId, order.id);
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
  await prisma.order.update({
    where: { id },
    data: { status: status as never, ...(paymentRef !== undefined ? { paymentRef } : {}) },
  });
  return getOrder(tenantId, id);
}

export async function deleteOrder(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.order.delete({ where: { id } });
}
