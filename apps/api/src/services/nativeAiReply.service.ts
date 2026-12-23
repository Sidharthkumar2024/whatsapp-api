import { prisma, type NativeAiReplyJob } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { z } from "zod";
import { channelReceivingAccount } from "../lib/channelMessageIdentity";
import { emitToConversation } from "../lib/realtime";
import { getNativeAccountFingerprint, isNativeAiChannel, nativeAiAccess } from "./aiAgentChannelBinding.service";
import { isConversationChatbotPaused } from "./chatbotPause.service";
import { aiRepliesInChat, assertAiSpendAllowed, chatCapReached, handChatToTeam } from "./aiLimits.service";
import { runAgent } from "./aiAgentRunner.service";
import { sendInstagramReply } from "./igSend.service";
import { sendFacebookReply } from "./facebook.service";
import { publishWebchatMessage } from "./webchatStream.service";
import { enforceCompliance, ComplianceScope } from "./compliance.service";

const DAY_MS = 86_400_000;
const nativeReplySchema = z.string().trim().min(1).max(1000);

/** Called before generation and immediately before a provider POST. */
export async function nativeReplyContext(job: NativeAiReplyJob, agentUpdatedAt?: Date) {
  const agentId = job.agentId;
  if (!agentId) return null;
  if (!await prisma.nativeAiReplyJob.findFirst({ where: { id: job.id, tenantId: job.tenantId, status: { in: ["RUNNING", "SENDING"] } }, select: { id: true } })) return null;
  if (!isNativeAiChannel(job.channel) || !await nativeAiAccess(job.tenantId, job.channel)) return null;
  if (Date.now() - job.inboundAt.getTime() >= DAY_MS || job.inboundAt.getTime() > Date.now() + 60_000) return null;
  const binding = await prisma.aiAgentChannelBinding.findFirst({
    where: { id: job.bindingId ?? "", tenantId: job.tenantId, agentId, channel: job.channel,
      accountId: job.accountId, enabled: true, updatedAt: job.bindingUpdatedAt },
    include: { agent: { select: { status: true, updatedAt: true } } },
  });
  if (!binding || binding.agent.status !== "ACTIVE" || agentUpdatedAt && binding.agent.updatedAt.getTime() !== agentUpdatedAt.getTime()) return null;
  if (await getNativeAccountFingerprint(job.tenantId, job.channel, job.accountId) !== job.accountFingerprint) return null;
  const inbound = await prisma.message.findFirst({
    where: { id: job.inboundMessageId, direction: "INBOUND", conversation: { tenantId: job.tenantId, channel: job.channel, isActive: true, contact: { tenantId: job.tenantId } } },
    include: { conversation: { include: { contact: true } } },
  });
  if (!inbound || inbound.mediaUrl || inbound.mediaType || !inbound.content.trim()) return null;
  const chat = inbound.conversation;
  if (!chat.channelUserId || chat.contact.optedOut) return null;
  if (job.channel !== "WEBCHAT" && channelReceivingAccount(inbound.metaMessageId, job.channel) !== job.accountId) return null;
  const expectedContactKey = job.channel === "WEBCHAT" ? `webchat:${chat.channelUserId}` : `${job.channel.toLowerCase()}:${job.accountId}:${chat.channelUserId}`;
  if (chat.contact.phoneNumber !== expectedContactKey || chat.contact.channel !== job.channel) return null;
  if (await isConversationChatbotPaused({ tenantId: job.tenantId, conversationId: chat.id, channel: job.channel })) return null;
  const [latest, human] = await Promise.all([
    prisma.message.findFirst({ where: { conversationId: chat.id, conversation: { tenantId: job.tenantId }, direction: "INBOUND" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }),
    prisma.message.findFirst({ where: { conversationId: chat.id, conversation: { tenantId: job.tenantId }, direction: "OUTBOUND", aiGenerated: false, createdAt: { gte: inbound.createdAt } }, select: { id: true } }),
  ]);
  if (latest?.id !== inbound.id || human) return null;
  return { inbound, chat, agentUpdatedAt: binding.agent.updatedAt };
}

async function checkLimits(job: NativeAiReplyJob, conversationId: string, preparedMessageId?: string): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({ where: { id: job.tenantId }, select: { aiChatReplyCap: true } });
  if (chatCapReached(await aiRepliesInChat(job.tenantId, conversationId, new Date(), preparedMessageId), tenant?.aiChatReplyCap)) {
    await handChatToTeam(job.tenantId, conversationId, "chat_limit", job.channel);
    return false;
  }
  try { await assertAiSpendAllowed(job.tenantId); return true; }
  catch (error) {
    if (!(error instanceof ApiError) || error.statusCode !== 402) throw error;
    await handChatToTeam(job.tenantId, conversationId, "monthly_limit", job.channel);
    return false;
  }
}

async function finish(job: NativeAiReplyJob, status: string, reason: string) {
  await prisma.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: { in: ["RUNNING", "SENDING"] } }, data: { status, reason } });
}

async function handoff(job: NativeAiReplyJob, conversationId: string, reason: "agent_escalated" | "agent_failed") {
  await handChatToTeam(job.tenantId, conversationId, reason, job.channel);
  await finish(job, "FAILED", reason);
}

async function deliverNativeReply(job: NativeAiReplyJob, context: NonNullable<Awaited<ReturnType<typeof nativeReplyContext>>>, reply: string): Promise<void> {
  const prepared = await prisma.$transaction(async tx => {
    const claimed = await tx.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "RUNNING" }, data: { status: "SENDING" } });
    if (claimed.count !== 1) return null;
    const message = await tx.message.create({ data: { conversationId: context.chat.id, direction: "OUTBOUND", status: "PENDING", aiGenerated: true, content: reply } });
    await tx.nativeAiReplyJob.update({ where: { id: job.id, tenantId: job.tenantId }, data: { outboundMessageId: message.id } });
    return message;
  });
  if (!prepared) return;
  let stopped = false;
  const beforeSend = async () => {
    const current = await nativeReplyContext(job, context.agentUpdatedAt);
    const okay = Boolean(current && await checkLimits(job, context.chat.id, prepared.id));
    stopped = !okay;
    return okay;
  };
  const result = job.channel === "WEBCHAT"
    ? { ok: await beforeSend(), messageId: undefined }
    : job.channel === "TELEGRAM" ? await (await import("./telegramOutbound.service")).sendTelegramNativeText({ tenantId: job.tenantId, connectionId: job.accountId, conversationId: context.chat.id, source: "AI", sourceId: job.id, body: reply, beforeSend: async () => { if (!await beforeSend()) throw new Error("Native reply invalidated."); } })
    : await (job.channel === "INSTAGRAM" ? sendInstagramReply : sendFacebookReply)(job.tenantId, context.chat.channelUserId!, reply, job.accountId, beforeSend);
  const confirmed = result.ok && (job.channel === "WEBCHAT" || Boolean(result.messageId));
  const reason = stopped ? "reply_invalidated" : confirmed ? "sent" : "delivery_unconfirmed";
  const delivered = await prisma.$transaction(async tx => {
    const updated = await tx.message.update({ where: { id: prepared.id, conversation: { tenantId: job.tenantId } }, data: {
      status: confirmed ? "SENT" : "FAILED", metaMessageId: result.messageId ?? null,
      failureReason: confirmed ? null : stopped ? "Automatic reply stopped because the chat or settings changed." : "Delivery could not be confirmed. Check the native conversation before sending again.",
    } });
    await tx.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "SENDING" }, data: { status: confirmed ? "SENT" : stopped ? "SKIPPED" : "UNKNOWN", reason } });
    if (confirmed) await tx.conversation.update({ where: { id: context.chat.id, tenantId: job.tenantId }, data: { lastMessageAt: new Date(), lastOutboundAt: new Date() } });
    return updated;
  });
  if (confirmed && job.channel === "WEBCHAT") await publishWebchatMessage(job.tenantId, context.chat.channelUserId!, { id: prepared.id, from: "business", text: reply, at: delivered.updatedAt }).catch(() => undefined);
  if (!confirmed && !stopped) await handChatToTeam(job.tenantId, context.chat.id, "agent_failed", job.channel);
  emitToConversation(job.tenantId, context.chat.id, "message:received", { conversationId: context.chat.id, messageId: prepared.id });
  emitToConversation(job.tenantId, context.chat.id, "conversation:updated", { conversationId: context.chat.id });
}

/** An atomic durable claim occurs BEFORE AI work; retries never run it twice. */
export async function processNativeAiReply(tenantId: string, id: string): Promise<void> {
  const claimed = await prisma.nativeAiReplyJob.updateMany({ where: { id, tenantId, status: "PENDING" }, data: { status: "RUNNING" } });
  if (claimed.count !== 1) return;
  const job = await prisma.nativeAiReplyJob.findFirst({ where: { id, tenantId } });
  if (!job) return;
  if (job.kind === "ROUTE" && await (await import("./flow/nativeFlowRouter.service")).routeNativeFlowJob(job)) return;
  if (!job.agentId) { await finish(job, "SKIPPED", "no_native_ai_binding_at_arrival"); return; }
  let conversationId: string | undefined;
  try {
    const context = await nativeReplyContext(job);
    if (!context) { await finish(job, "SKIPPED", "binding_session_or_chat_unavailable"); return; }
    conversationId = context.chat.id;
    if (!await checkLimits(job, conversationId)) { await finish(job, "SKIPPED", "ai_limit"); return; }
    const rows = await prisma.message.findMany({ where: { conversationId, conversation: { tenantId }, OR: [{ direction: "INBOUND" }, { direction: "OUTBOUND", status: { in: ["SENT", "DELIVERED", "READ"] } }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 12, select: { direction: true, content: true } });
    const result = await runAgent({ tenantId, agentId: job.agentId, allowedTools: ["TRANSFER_TO_HUMAN"], context: { channel: job.channel },
      conversation: rows.reverse().map(row => ({ role: row.direction === "INBOUND" ? "user" as const : "assistant" as const, content: row.content })) });
    if (!await nativeReplyContext(job, context.agentUpdatedAt)) { await finish(job, "SKIPPED", "reply_invalidated"); return; }
    if (result.escalated || result.toolCalls.length) { await handoff(job, conversationId, "agent_escalated"); return; }
    const reply = nativeReplySchema.safeParse(result.reply);
    if (!reply.success || /^\s*[\[{]/.test(reply.data)) { await handoff(job, conversationId, "agent_failed"); return; }
    await enforceCompliance({ tenantId, scope: ComplianceScope.REPLY, refId: conversationId, content: reply.data, heuristicsOnly: true });
    if (!await nativeReplyContext(job, context.agentUpdatedAt) || !await checkLimits(job, conversationId)) { await finish(job, "SKIPPED", "reply_invalidated"); return; }
    await deliverNativeReply(job, context, reply.data);
    if (job.continuationId) await prisma.commentContinuation.updateMany({ where: { id: job.continuationId, tenantId, status: "CLAIMED" }, data: { status: "STARTED" } });
  } catch {
    // No retry after generation or transport may have happened. A crashed
    // SENDING claim remains unknown; human review is the only resend path.
    const current = await prisma.nativeAiReplyJob.findFirst({ where: { id, tenantId }, select: { status: true, outboundMessageId: true } });
    await finish(job, current?.status === "SENDING" ? "UNKNOWN" : "FAILED", "automatic_reply_failed");
    if (current?.outboundMessageId) await prisma.message.updateMany({ where: { id: current.outboundMessageId, conversation: { tenantId }, status: "PENDING" }, data: { status: "FAILED", failureReason: "Automatic delivery could not be confirmed. Check the native conversation before retrying." } });
    if (conversationId) await handChatToTeam(tenantId, conversationId, "agent_failed", job.channel);
  }
}
