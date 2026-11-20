import { randomUUID } from "node:crypto";
import { prisma, Prisma, type PaymentGateway } from "@nexaflow/db";

const processing = "Processing payment webhook.";
const retryPending = "Processing failed; awaiting provider retry.";
const claimLeaseMs = 2 * 60_000;

type VerifiedDelivery = {
  gateway: PaymentGateway;
  eventId: string;
  eventType: string;
  rawPayload: string;
};

export async function processVerifiedPaymentWebhook<Result>(
  delivery: VerifiedDelivery,
  process: (webhookLogId: string) => Promise<Result>,
): Promise<Result | { outcome: "duplicate_ignored"; webhookLogId: string }> {
  const startedAt = new Date();
  const data = { ...delivery, signatureStatus: "VALID" as const };
  let webhookLogId: string;
  try {
    const created = await prisma.paymentWebhookLog.create({
      data: { ...data, processingError: processing, processedAt: startedAt },
      select: { id: true },
    });
    webhookLogId = created.id;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    const prior = await prisma.paymentWebhookLog.findUniqueOrThrow({
      where: { gateway_eventId: { gateway: delivery.gateway, eventId: delivery.eventId } },
      select: { id: true, processingError: true },
    });
    if (prior.processingError === null) {
      const duplicate = await prisma.paymentWebhookLog.create({
        data: { ...data, eventId: `${delivery.eventId}_dup_${randomUUID()}`, duplicate: true },
        select: { id: true },
      });
      return { outcome: "duplicate_ignored", webhookLogId: duplicate.id };
    }

    const claim = await prisma.paymentWebhookLog.updateMany({
      where: {
        id: prior.id,
        OR: [
          { processingError: retryPending },
          { processingError: processing, processedAt: { lte: new Date(startedAt.getTime() - claimLeaseMs) } },
        ],
      },
      data: { processingError: processing, processedAt: startedAt },
    });
    if (claim.count !== 1) throw new Error("Payment webhook could not be claimed for processing.");
    webhookLogId = prior.id;
  }

  const claim = { id: webhookLogId, processingError: processing, processedAt: startedAt };
  try {
    const result = await process(webhookLogId);
    const completed = await prisma.paymentWebhookLog.updateMany({
      where: claim,
      data: { processingError: null, processedAt: new Date() },
    });
    if (completed.count !== 1) throw new Error("Payment webhook processing claim expired.");
    return result;
  } catch (error) {
    await prisma.paymentWebhookLog.updateMany({
      where: claim,
      data: { processingError: retryPending, processedAt: new Date() },
    }).catch(() => undefined); // An interrupted claim is recoverable after the lease.
    throw error;
  }
}
