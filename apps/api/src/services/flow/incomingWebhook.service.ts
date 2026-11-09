import { createHash } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export const incomingTriggerNamePattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;

type IncomingWebhookInput = {
  tenantId: string;
  eventId: string;
  contactId: string;
  vars?: Record<string, unknown>;
} & ({ flowId: string; triggerName?: never } | { flowId?: never; triggerName: string });

export async function acceptIncomingFlowWebhook(input: IncomingWebhookInput) {
  const { tenantId, contactId, eventId, flowId, triggerName } = input;
  const digest = createHash("sha256").update(JSON.stringify([
    tenantId, flowId ? ["flow", flowId] : ["trigger", triggerName], eventId,
  ])).digest("hex");
  const runId = `webhook_${digest}`;
  const where = { id: runId, tenantId };
  const context = JSON.stringify({ ...input.vars, source: "incoming_webhook", eventId, triggerName });
  if (Buffer.byteLength(context) > 16_384) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Webhook variables exceed 16 KiB.");
  }

  function replay(existing: { contactId: string | null }) {
    if (existing.contactId !== contactId) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This event ID was already used with another contact.");
    }
    return { runId, duplicate: true };
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.flowRun.findUnique({ where, select: { contactId: true } });
    if (existing) return replay(existing);

    const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true } });
    if (!contact) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");

    const flows = await tx.chatbotFlow.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(flowId
          ? { id: flowId }
          : { trigger: "incoming_webhook", triggerKeywords: { has: triggerName } }),
      },
      select: { id: true },
      take: 2,
    });
    if (!flows.length) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active flow not found.");
    if (flows.length > 1) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "More than one active flow matches this webhook name.");
    }

    // This due run is also the durable receipt. Concurrent deliveries can
    // insert it only once, and the existing flow worker claims it normally.
    const { count } = await tx.flowRun.createMany({
      data: { ...where, flowId: flows[0].id, contactId, status: "WAITING", resumeAt: new Date(), context },
      skipDuplicates: true,
    });
    if (count === 1) return { runId, duplicate: false };
    const winner = await tx.flowRun.findUniqueOrThrow({ where, select: { contactId: true } });
    return replay(winner);
  });
}
