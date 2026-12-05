import { prisma } from "@nexaflow/db";
import { channelReceivingAccount } from "../../lib/channelMessageIdentity";
import { getNativeAccountFingerprint } from "../aiAgentChannelBinding.service";
import { isConversationChatbotPaused } from "../chatbotPause.service";
import { nativeFlowAccess } from "./nativeFlowBinding.service";
import { handChatToTeam } from "../aiLimits.service";
import type { FlowExecutionContext } from "./types";

/** Every native side effect is anchored to an immutable receiving account and turn. */
export async function nativeFlowContextAvailable(ctx: FlowExecutionContext): Promise<boolean> {
  const native = ctx.native;
  if (!native || !ctx.conversationId || !ctx.contactId) return false;
  if (!await nativeFlowAccess(ctx.tenantId, native.channel)) return false;
  if (native.inboundAt.getTime() > Date.now() + 60_000 || (native.channel === "INSTAGRAM" || native.channel === "FACEBOOK") && Date.now() - native.inboundAt.getTime() >= 86_400_000) return false;
  const run = await prisma.flowRun.findFirst({ where: { id: ctx.runId, tenantId: ctx.tenantId, status: "RUNNING", nativeExecutionToken: native.executionToken,
    channel: native.channel, receivingAccountId: native.accountId, nativeSourceMessageId: native.sourceMessageId }, select: { id: true } });
  if (!run) return false;
  const binding = await prisma.nativeFlowBinding.findFirst({ where: { id: native.bindingId, tenantId: ctx.tenantId, flowId: ctx.flowId, channel: native.channel,
    accountId: native.accountId, enabled: true, updatedAt: native.bindingUpdatedAt, flow: { tenantId: ctx.tenantId, isActive: true, isPublished: true } }, select: { id: true } });
  if (!binding || await getNativeAccountFingerprint(ctx.tenantId, native.channel, native.accountId) !== native.accountFingerprint) return false;
  if (await isConversationChatbotPaused({ tenantId: ctx.tenantId, conversationId: ctx.conversationId, channel: native.channel })) return false;
  const inbound = await prisma.message.findFirst({ where: { id: native.sourceMessageId, conversationId: ctx.conversationId, direction: "INBOUND",
    conversation: { tenantId: ctx.tenantId, contactId: ctx.contactId, channel: native.channel, isActive: true, contact: { tenantId: ctx.tenantId, optedOut: false } } },
    select: { id: true, createdAt: true, metaMessageId: true, conversation: { select: { channelUserId: true, contact: { select: { phoneNumber: true, channel: true } } } } } });
  if (!inbound || native.channel !== "WEBCHAT" && channelReceivingAccount(inbound.metaMessageId, native.channel) !== native.accountId) return false;
  const recipient = inbound.conversation.channelUserId;
  const expected = native.channel === "WEBCHAT" ? `webchat:${recipient}` : `${native.channel.toLowerCase()}:${native.accountId}:${recipient}`;
  if (!recipient || inbound.conversation.contact.channel !== native.channel || inbound.conversation.contact.phoneNumber !== expected) return false;
  const [latest, human] = await Promise.all([
    prisma.message.findFirst({ where: { conversationId: ctx.conversationId, conversation: { tenantId: ctx.tenantId }, direction: "INBOUND" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }),
    prisma.message.findFirst({ where: { conversationId: ctx.conversationId, conversation: { tenantId: ctx.tenantId }, direction: "OUTBOUND", createdAt: { gte: inbound.createdAt },
      OR: [{ inboxHumanReply: true }, { inboxHumanReply: null, aiGenerated: false }] }, select: { id: true } }),
  ]);
  if (human) await handChatToTeam(ctx.tenantId, ctx.conversationId, "agent_escalated", native.channel);
  return latest?.id === inbound.id && !human;
}
