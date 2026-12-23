import { createHash } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, type UserRole } from "@nexaflow/shared";
import { z } from "zod";
import { conversationAssignmentScope, type ChatAccess } from "./conversationAccess";
import { isConversationChatbotPaused } from "./chatbotPause.service";
import { getTenantFeatures } from "./features.service";
import { MAX_RUNS_PER_EVENT } from "./flow/flowTrigger.service";

export const SHIPROCKET_SHIPMENT_LINK = "shiprocket_shipment";
export const SHIPROCKET_STATUS_RECEIPT = "shiprocket_status_receipt";
export const SHIPROCKET_STATUS_TRIGGER = "shiprocket_shipment_status";

const reference = z.string().trim().min(1).max(180).refine(value => !/[\u0000-\u001f\u007f]/.test(value)); // eslint-disable-line no-control-regex -- control characters are matched on purpose
export const shipmentBindingSchema = z.object({
  orderId: z.string().trim().min(1).max(80),
  conversationId: z.string().trim().min(1).max(80),
  providerOrderId: reference,
  awb: reference,
}).strict();
const bindingMetadata = z.object({
  version: z.literal(1), orderId: z.string(), contactId: z.string(), conversationId: z.string(), awb: z.string(), providerOrderId: z.string(),
});

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalizeAwb = (awb: string) => awb.trim().toUpperCase();
export const shipmentStatusKey = (status: string) => status.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 100);
const remoteIdentity = (providerOrderId: string, awb: string) => hash([providerOrderId.trim(), normalizeAwb(awb)]);
const activeIntegration = (tenantId: string, integrationId: string) => ({
  id: integrationId, tenantId, provider: "SHIPROCKET" as const, status: "CONNECTED" as const, tenant: { status: "ACTIVE" as const },
});
const activeNumber = (tenantId: string) => ({ OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId, status: "ACTIVE" } }] });

export async function shiprocketConversationOptions(args: {
  tenantId: string; integrationId: string; orderId: string; userId: string; role: UserRole; chatAccess?: ChatAccess | null;
}) {
  const integration = await prisma.integration.findFirst({ where: activeIntegration(args.tenantId, args.integrationId), select: { id: true } });
  const order = integration && await prisma.order.findFirst({
    where: { id: args.orderId, tenantId: args.tenantId, status: { not: "CANCELLED" }, contactId: { not: null } }, select: { contactId: true },
  });
  if (!order?.contactId) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Order with a customer not found in this workspace.");
  return prisma.conversation.findMany({
    where: { tenantId: args.tenantId, contactId: order.contactId, channel: "WHATSAPP", contact: { tenantId: args.tenantId },
      ...activeNumber(args.tenantId), ...conversationAssignmentScope(args.role, args.userId, args.chatAccess) },
    orderBy: { updatedAt: "desc" }, take: 50,
    select: { id: true, contact: { select: { name: true } }, wabaNumber: { select: { label: true, displayPhoneNumber: true } } },
  });
}

function viewBinding(row: { id: string; metadata: Prisma.JsonValue; remoteId: string; createdAt: Date }) {
  const metadata = bindingMetadata.parse(row.metadata);
  return { id: row.id, ...metadata, createdAt: row.createdAt };
}

type ShipmentActor = { userId: string; role: UserRole; chatAccess?: ChatAccess | null };

export async function listShiprocketShipments(tenantId: string, integrationId: string, actor: ShipmentActor) {
  if (!await prisma.integration.findFirst({ where: activeIntegration(tenantId, integrationId), select: { id: true } })) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Connected Shiprocket integration not found.");
  }
  const rows = await prisma.integrationObjectLink.findMany({
    where: { tenantId, integrationId, objectType: SHIPROCKET_SHIPMENT_LINK }, orderBy: { createdAt: "desc" }, take: 100,
    select: { id: true, metadata: true, remoteId: true, createdAt: true },
  });
  const parsed = rows.map(viewBinding);
  const allowed = await prisma.conversation.findMany({
    where: { id: { in: parsed.map(row => row.conversationId) }, tenantId, channel: "WHATSAPP", contact: { tenantId },
      ...conversationAssignmentScope(actor.role, actor.userId, actor.chatAccess) }, select: { id: true },
  });
  const ids = new Set(allowed.map(row => row.id));
  return parsed.filter(row => ids.has(row.conversationId));
}

export async function bindShiprocketShipment(args: {
  tenantId: string; integrationId: string; userId: string; role: UserRole; chatAccess?: ChatAccess | null;
  shipment: z.infer<typeof shipmentBindingSchema>;
}) {
  const shipment = shipmentBindingSchema.parse(args.shipment);
  const awb = normalizeAwb(shipment.awb);
  const identity = remoteIdentity(shipment.providerOrderId, awb);
  try {
    return await prisma.$transaction(async tx => {
      const integration = await tx.integration.findFirst({ where: activeIntegration(args.tenantId, args.integrationId), select: { id: true } });
      const order = integration && await tx.order.findFirst({
        where: { id: shipment.orderId, tenantId: args.tenantId, status: { not: "CANCELLED" }, contactId: { not: null } },
        select: { id: true, contactId: true },
      });
      const conversation = order?.contactId && await tx.conversation.findFirst({
        where: {
          id: shipment.conversationId, tenantId: args.tenantId, contactId: order.contactId,
          channel: "WHATSAPP", contact: { tenantId: args.tenantId },
          ...activeNumber(args.tenantId),
          ...conversationAssignmentScope(args.role, args.userId, args.chatAccess),
        }, select: { id: true },
      });
      if (!order?.contactId || !conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Select this workspace's order and its accessible WhatsApp conversation.");
      const localId = hash([order.id, awb]);
      const existing = await tx.integrationObjectLink.findFirst({
        where: { tenantId: args.tenantId, integrationId: args.integrationId, objectType: SHIPROCKET_SHIPMENT_LINK, remoteId: identity },
        select: { localId: true },
      });
      if (existing && existing.localId !== localId) throw new ApiError(ErrorCodes.CONFLICT, 409, "That shipment already belongs to another order.");
      const metadata = { version: 1, orderId: order.id, contactId: order.contactId, conversationId: conversation.id, awb, providerOrderId: shipment.providerOrderId };
      const row = await tx.integrationObjectLink.upsert({
        where: { integrationId_objectType_localId: { integrationId: args.integrationId, objectType: SHIPROCKET_SHIPMENT_LINK, localId } },
        create: { tenantId: args.tenantId, integrationId: args.integrationId, objectType: SHIPROCKET_SHIPMENT_LINK, localId, remoteId: identity, metadata },
        update: { remoteId: identity, metadata }, select: { id: true, metadata: true, remoteId: true, createdAt: true },
      });
      return { ...viewBinding(row), providerOrderId: shipment.providerOrderId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Shipment binding changed concurrently. Reload and try again.");
    }
    throw error;
  }
}

export async function removeShiprocketShipment(tenantId: string, integrationId: string, bindingId: string, actor: ShipmentActor) {
  const binding = await prisma.integrationObjectLink.findFirst({
    where: { id: bindingId, tenantId, integrationId, objectType: SHIPROCKET_SHIPMENT_LINK }, select: { metadata: true },
  });
  const metadata = bindingMetadata.safeParse(binding?.metadata);
  const conversation = metadata.success && await prisma.conversation.findFirst({
    where: { id: metadata.data.conversationId, tenantId, contactId: metadata.data.contactId, channel: "WHATSAPP", contact: { tenantId },
      ...conversationAssignmentScope(actor.role, actor.userId, actor.chatAccess) }, select: { id: true },
  });
  if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shipment binding not found.");
  const result = await prisma.integrationObjectLink.deleteMany({
    where: { id: bindingId, tenantId, integrationId, objectType: SHIPROCKET_SHIPMENT_LINK, integration: activeIntegration(tenantId, integrationId) },
  });
  if (!result.count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shipment binding not found.");
}

/** Only a token-verified callback may call this path. Customer identity comes
 * from an authenticated shipment binding, never a phone in the callback. */
export async function queueShiprocketShipmentStatus(args: {
  tenantId: string; integrationId: string; awb: string; providerOrderId: string; status: string; verified: boolean;
  secretId?: string | null;
}): Promise<{ outcome: string; scheduled: number }> {
  if (!args.verified) return { outcome: "unverified", scheduled: 0 };
  const statusKey = shipmentStatusKey(args.status);
  if (!statusKey) return { outcome: "invalid_status", scheduled: 0 };
  const features = await getTenantFeatures(args.tenantId);
  if (!features.flows || !features.integrations) return { outcome: "automation_unavailable", scheduled: 0 };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        const integration = await tx.integration.findFirst({
          where: { ...activeIntegration(args.tenantId, args.integrationId), ...(args.secretId !== undefined ? { secretId: args.secretId } : {}) },
          select: { id: true },
        });
        if (!integration) return { outcome: "integration_inactive", scheduled: 0 };
        const binding = await tx.integrationObjectLink.findFirst({
          where: { tenantId: args.tenantId, integrationId: args.integrationId, objectType: SHIPROCKET_SHIPMENT_LINK, remoteId: remoteIdentity(args.providerOrderId, args.awb) },
          select: { id: true, metadata: true },
        });
        const parsed = bindingMetadata.safeParse(binding?.metadata);
        if (!binding || !parsed.success) return { outcome: "unbound_shipment", scheduled: 0 };
        const recipient = parsed.data;
        const order = await tx.order.findFirst({
          where: { id: recipient.orderId, tenantId: args.tenantId, contactId: recipient.contactId, status: { not: "CANCELLED" } }, select: { id: true },
        });
        const conversation = order && await tx.conversation.findFirst({
          where: { id: recipient.conversationId, tenantId: args.tenantId, contactId: recipient.contactId, channel: "WHATSAPP", contact: { tenantId: args.tenantId }, ...activeNumber(args.tenantId) }, select: { id: true },
        });
        if (!order || !conversation) return { outcome: "binding_unavailable", scheduled: 0 };
        const receiptId = hash([remoteIdentity(args.providerOrderId, args.awb), statusKey]);
        const receipt = await tx.integrationObjectLink.createMany({
          data: [{ tenantId: args.tenantId, integrationId: args.integrationId, objectType: SHIPROCKET_STATUS_RECEIPT,
            localId: receiptId, remoteId: receiptId, metadata: { bindingId: binding.id, orderId: order.id, status: args.status, statusKey } }], skipDuplicates: true,
        });
        if (!receipt.count) return { outcome: "duplicate_status", scheduled: 0 };
        const consent = await tx.contact.findFirst({
          where: { id: recipient.contactId, tenantId: args.tenantId, channel: "WHATSAPP", optedOut: false, optedInAt: { not: null }, mergedIntoId: null }, select: { id: true },
        });
        if (!consent) return { outcome: "no_consent", scheduled: 0 };
        if (await isConversationChatbotPaused({ tenantId: args.tenantId, conversationId: conversation.id }, tx)) return { outcome: "chatbot_paused", scheduled: 0 };
        const flows = await tx.chatbotFlow.findMany({
          where: { tenantId: args.tenantId, trigger: SHIPROCKET_STATUS_TRIGGER, isActive: true, isPublished: true,
            OR: [{ triggerKeywords: { isEmpty: true } }, { triggerKeywords: { has: statusKey } }] },
          orderBy: { id: "asc" }, take: MAX_RUNS_PER_EVENT, select: { id: true },
        });
        if (flows.length) await tx.flowRun.createMany({ data: flows.map(flow => ({
          tenantId: args.tenantId, flowId: flow.id, contactId: recipient.contactId, conversationId: conversation.id,
          status: "WAITING" as const, resumeAt: new Date(), context: JSON.stringify({
            shipmentAwb: normalizeAwb(args.awb), shipmentOrderId: args.providerOrderId, shipmentStatus: args.status,
            shipmentStatusKey: statusKey, orderId: order.id, integrationId: args.integrationId,
          }),
        })) });
        return { outcome: "processed", scheduled: flows.length };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2002", "P2034"].includes(error.code)) throw error;
    }
  }
  throw new ApiError(ErrorCodes.CONFLICT, 503, "Shipment delivery changed concurrently. Retry this event.");
}
