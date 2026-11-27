import { prisma, type CustomerBlueTickOrder, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { checkMerchantIntent, createMerchantIntent, findSwiftUpiIntent, type MerchantResult } from "./partnerMerchantClient";
import { loadPlatformSwiftUpiCredentials } from "./platformSwiftUpiSettings.service";
import { createInvoiceForBlueTickOrder } from "./invoice.service";
import { getWebUrl } from "./platformSettings.service";
import { logAudit } from "./audit.service";
import { blueTickName, blueTickOffer } from "./customerBlueTickPricing";

const openStatuses = ["CREATED", "PENDING"] as const;
const linkLifetimeMs = 60 * 60_000;
const minimumSwiftLinkLifetimeMs = 3 * 60_000;
const unavailable = () => new ApiError(ErrorCodes.BAD_REQUEST, 502, "SwiftUPI could not confirm this order. Check its status before trying again.");

async function requireDirectCustomer(db: Pick<Prisma.TransactionClient, "tenant">, tenantId: string) {
  const tenant = await db.tenant.findFirst({
    where: { id: tenantId, type: "DIRECT", status: "ACTIVE", parentTenantId: null }, select: { id: true },
  });
  if (!tenant) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This add-on is available to direct Nexa Flow customers.");
}

async function lockBlueTickOrders(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`blue-tick-order:${tenantId}`}, 0))`;
}

function publicOrder(order: CustomerBlueTickOrder) {
  const { id, status, amountInPaisa, subtotalInPaisa, taxInPaisa, supportTicketId, createdAt } = order;
  return { id, status, amountInPaisa, subtotalInPaisa, taxInPaisa, currency: "INR" as const,
    paymentUrl: status === "PENDING" && order.expiresAt > new Date() ? order.paymentUrl : null,
    supportTicketId, createdAt };
}

export async function getBlueTickOrders(tenantId: string) {
  await requireDirectCustomer(prisma, tenantId);
  const [credential, orders] = await Promise.all([
    loadPlatformSwiftUpiCredentials(),
    prisma.customerBlueTickOrder.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  return { quote: credential ? blueTickOffer : null, orders: orders.map(publicOrder) };
}

function assertMatchingOrder(order: CustomerBlueTickOrder, result: MerchantResult, expectedLive: boolean) {
  if (result.reference !== order.id || (order.gatewayOrderId && order.gatewayOrderId !== result.id) ||
    result.amountInPaisa !== order.amountInPaisa || result.currency !== "INR" || result.live !== expectedLive) {
    throw unavailable();
  }
}

async function recordProviderResult(order: CustomerBlueTickOrder, result: MerchantResult, live: boolean) {
  assertMatchingOrder(order, result, live);
  return prisma.$transaction(async tx => {
    await lockBlueTickOrders(tx, order.tenantId);
    const stored = await tx.customerBlueTickOrder.findUniqueOrThrow({ where: { id: order.id } });
    assertMatchingOrder(stored, result, live);
    if (stored.status === "PAID") return stored;
    if (result.paid) {
      const paidAt = new Date();
      await createInvoiceForBlueTickOrder(tx, { ...stored, paidAt });
      return tx.customerBlueTickOrder.update({
        where: { id: stored.id },
        data: { status: "PAID", paidAt, gatewayOrderId: result.id, paymentUrl: null },
      });
    }
    if (stored.status === "EXPIRED") return stored;
    return tx.customerBlueTickOrder.update({
      where: { id: stored.id },
      data: { status: result.failed ? "EXPIRED" : "PENDING", gatewayOrderId: result.id,
        paymentUrl: result.failed ? null : result.paymentUrl ?? stored.paymentUrl },
    });
  });
}

async function lookupOrOpen(order: CustomerBlueTickOrder, open: boolean, notifiedOrderId?: string) {
  if (order.status === "PAID") return order;
  const credential = await loadPlatformSwiftUpiCredentials({ credentialId: order.gatewayCredentialId });
  if (!credential) throw unavailable();
  const gatewayOrderId = notifiedOrderId ?? order.gatewayOrderId;
  if (gatewayOrderId) {
    const result = await checkMerchantIntent(credential.value, gatewayOrderId);
    if (result.id !== gatewayOrderId || (notifiedOrderId && !result.paid)) throw unavailable();
    return recordProviderResult(order, result, credential.value.mode === "live");
  }
  const recovered = await findSwiftUpiIntent(credential.value, order.id);
  if (recovered) return recordProviderResult(order, recovered, credential.value.mode === "live");
  if (order.expiresAt <= new Date()) {
    await prisma.customerBlueTickOrder.updateMany({
      where: { id: order.id, status: "CREATED", gatewayOrderId: null }, data: { status: "EXPIRED" },
    });
    return prisma.customerBlueTickOrder.findUniqueOrThrow({ where: { id: order.id } });
  }
  if (!open || order.expiresAt.getTime() - Date.now() < minimumSwiftLinkLifetimeMs) return order;
  const active = await loadPlatformSwiftUpiCredentials();
  if (active?.credentialId !== order.gatewayCredentialId) throw unavailable();

  // SwiftUPI enforces this immutable client order reference. The lookup above
  // recovers an existing provider order if a prior response was interrupted.
  const returnUrl = new URL("/dashboard/billing/blue-tick", await getWebUrl());
  if (process.env.NODE_ENV === "production" && returnUrl.protocol !== "https:") throw unavailable();
  returnUrl.searchParams.set("order", order.id);
  const result = await createMerchantIntent(credential.value, {
    id: order.id, amountInPaisa: order.amountInPaisa, currency: "INR", expiresAt: order.expiresAt,
    returnUrl: returnUrl.toString(), description: blueTickName,
  });
  return recordProviderResult(order, result, credential.value.mode === "live");
}

export async function beginBlueTickOrder(input: {
  tenantId: string; userId: string; expectedAmountInPaisa: number; idempotencyKey: string;
}) {
  const credential = await loadPlatformSwiftUpiCredentials();
  const order = await prisma.$transaction(async tx => {
    await lockBlueTickOrders(tx, input.tenantId);
    await requireDirectCustomer(tx, input.tenantId);
    const existing = await tx.customerBlueTickOrder.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey } },
    });
    if (existing) {
      if (existing.amountInPaisa !== input.expectedAmountInPaisa) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Check the original order before starting a new purchase.");
      }
      return existing;
    }
    if (!credential) throw unavailable();
    if (input.expectedAmountInPaisa !== blueTickOffer.amountInPaisa) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Reload Billing and review the current Blue Tick total.");
    }
    const unfinished = await tx.customerBlueTickOrder.findFirst({
      where: { tenantId: input.tenantId, OR: [{ status: { in: [...openStatuses] } }, { status: "PAID", supportTicketId: null }] },
      select: { id: true },
    });
    if (unfinished) throw new ApiError(ErrorCodes.CONFLICT, 409, "Complete the existing order before starting another purchase.");
    const created = await tx.customerBlueTickOrder.create({ data: {
      amountInPaisa: blueTickOffer.amountInPaisa, subtotalInPaisa: blueTickOffer.subtotalInPaisa, taxInPaisa: blueTickOffer.taxInPaisa,
      tenantId: input.tenantId, createdByUserId: input.userId, idempotencyKey: input.idempotencyKey,
      gatewayCredentialId: credential.credentialId, expiresAt: new Date(Date.now() + linkLifetimeMs),
    } });
    await logAudit({
      tenantId: input.tenantId, userId: input.userId, action: "CREATE",
      resource: "CustomerBlueTickOrder", resourceId: created.id,
      newValues: { amountInPaisa: created.amountInPaisa },
    }, tx);
    return created;
  });
  return publicOrder(await lookupOrOpen(order, true));
}

export async function checkBlueTickOrder(tenantId: string, id: string) {
  await requireDirectCustomer(prisma, tenantId);
  const order = await prisma.customerBlueTickOrder.findFirst({ where: { tenantId, id } });
  if (!order) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Blue Tick order not found.");
  return publicOrder(await lookupOrOpen(order, order.status === "CREATED"));
}

export async function handlePaidBlueTickSwiftUpiOrder(id: string, orderId: string, credentialId: string) {
  const order = await prisma.customerBlueTickOrder.findFirst({ where: { id, gatewayCredentialId: credentialId } });
  if (order) await lookupOrOpen(order, false, orderId);
}

export async function submitBlueTickDetails(input: {
  tenantId: string; userId: string; id: string; name: string; whatsappNumber: string; email: string;
}) {
  const saved = await prisma.$transaction(async tx => {
    await lockBlueTickOrders(tx, input.tenantId);
    await requireDirectCustomer(tx, input.tenantId);
    const order = await tx.customerBlueTickOrder.findFirst({ where: { id: input.id, tenantId: input.tenantId } });
    if (!order) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Blue Tick order not found.");
    if (order.status !== "PAID" || !order.paidAt) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Complete payment before submitting contact details.");
    }
    if (order.supportTicketId) return order;
    const ticket = await tx.supportTicket.create({ data: {
      tenantId: input.tenantId, subject: blueTickName, createdByUserId: input.userId,
      messages: { create: { senderType: "CUSTOMER", senderUserId: input.userId,
        content: [`Paid add-on order: ${order.id}`, `Name: ${input.name}`,
          `WhatsApp number: ${input.whatsappNumber}`, `Email: ${input.email}`].join("\n") } },
    } });
    await logAudit({
      tenantId: input.tenantId, userId: input.userId, action: "UPDATE",
      resource: "CustomerBlueTickOrder", resourceId: order.id, newValues: { supportTicketId: ticket.id },
    }, tx);
    return tx.customerBlueTickOrder.update({ where: { id: order.id }, data: { supportTicketId: ticket.id } });
  });
  return publicOrder(saved);
}
