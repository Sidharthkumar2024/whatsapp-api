import { type Prisma } from "@nexaflow/db";
import { isNativeAiChannel, getNativeAccountFingerprint } from "./aiAgentChannelBinding.service";

const DAY_MS = 86_400_000;

/** Missing/untrusted timestamps must not open a social messaging session. */
export function signedSocialInboundAt(value: unknown, now = new Date()): Date | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > now.getTime() + 60_000) return undefined;
  return new Date(value);
}

export async function createNativeAiReplyOutbox(db: Prisma.TransactionClient, input: {
  tenantId: string; channel: string; accountId: string; messageId: string; inboundAt?: Date; eligible: boolean;
  conversationId?: string; contactId?: string; recipientId?: string; inboundReplyId?: string; replyToProviderMessageId?: string;
  providerMessageId?: string;
}, now = new Date()): Promise<void> {
  if (!input.eligible || !isNativeAiChannel(input.channel as Parameters<typeof isNativeAiChannel>[0]) || !input.inboundAt ||
      input.inboundAt.getTime() > now.getTime() + 60_000 || now.getTime() - input.inboundAt.getTime() >= DAY_MS) return;
  const channel = input.channel as "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
  const binding = await db.aiAgentChannelBinding.findUnique({
    where: { tenantId_channel_accountId: { tenantId: input.tenantId, channel, accountId: input.accountId } },
    include: { agent: { select: { status: true } } },
  });
  const agentBinding = binding?.enabled && binding.agent.status === "ACTIVE" ? binding : null;
  const flowBindings = input.conversationId ? await db.nativeFlowBinding.findMany({ where: { tenantId: input.tenantId, channel, accountId: input.accountId, enabled: true,
    flow: { tenantId: input.tenantId, isActive: true, isPublished: true } }, select: { id: true, flowId: true, updatedAt: true, priority: true }, orderBy: [{ priority: "asc" }, { flowId: "asc" }] }) : [];
  const waiting = input.conversationId ? await db.flowRun.findFirst({ where: { tenantId: input.tenantId, conversationId: input.conversationId, channel, status: { in: ["RUNNING", "WAITING"] } }, select: { id: true } }) : null;
  const comment = input.recipientId && (channel === "INSTAGRAM" || channel === "FACEBOOK") ? await (await import("./commentContinuation.service")).nativeCommentContinuationCandidates(db, {
    tenantId: input.tenantId, channel, accountId: input.accountId, providerRecipientId: input.recipientId,
  }) : false;
  if (!agentBinding && !flowBindings.length && !waiting && !comment) return;
  const fingerprint = await getNativeAccountFingerprint(input.tenantId, channel, input.accountId, db);
  if (!fingerprint) return;
  await db.nativeAiReplyJob.create({ data: {
    tenantId: input.tenantId, bindingId: agentBinding?.id, bindingUpdatedAt: agentBinding?.updatedAt ?? new Date(0), agentId: agentBinding?.agentId,
    kind: flowBindings.length || waiting || comment ? "ROUTE" : "AI", flowBindingSnapshot: flowBindings.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
    inboundReplyId: input.inboundReplyId, replyToProviderMessageId: input.replyToProviderMessageId,
    providerMessageId: input.providerMessageId,
    inboundMessageId: input.messageId, channel, accountId: input.accountId, accountFingerprint: fingerprint, inboundAt: input.inboundAt,
  } });
}
