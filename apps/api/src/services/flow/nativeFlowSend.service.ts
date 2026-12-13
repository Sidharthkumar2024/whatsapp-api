import { prisma, Prisma } from "@nexaflow/db";
import { z } from "zod";
import { emitToConversation } from "../../lib/realtime";
import { sendInstagramReply, sendInstagramMediaReply, sendInstagramQuickReplies } from "../igSend.service";
import { sendFacebookReply, sendFacebookMediaReply, sendFacebookQuickReplies } from "../facebook.service";
import { publishWebchatMessage } from "../webchatStream.service";
import { ComplianceScope, enforceCompliance } from "../compliance.service";
import { aiRepliesInChat, assertAiSpendAllowed, chatCapReached, handChatToTeam } from "../aiLimits.service";
import { nativeFlowContextAvailable } from "./nativeFlowGuard.service";
import { FlowRuntimeError, type FlowExecutionContext } from "./types";

export type NativeChoices = { type: "quick_replies"; choices: Array<{ id: string; title: string }> };
export async function nativeFlowAiAllowed(ctx: FlowExecutionContext, preparedMessageId?: string): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({ where: { id: ctx.tenantId }, select: { aiChatReplyCap: true } });
  if (chatCapReached(await aiRepliesInChat(ctx.tenantId, ctx.conversationId!, new Date(), preparedMessageId), tenant?.aiChatReplyCap)) {
    await handChatToTeam(ctx.tenantId, ctx.conversationId!, "chat_limit", ctx.native!.channel); return false;
  }
  try { await assertAiSpendAllowed(ctx.tenantId); return true; }
  catch { await handChatToTeam(ctx.tenantId, ctx.conversationId!, "monthly_limit", ctx.native!.channel); return false; }
}

export async function sendNativeFlowMessage(ctx: FlowExecutionContext, input: { text: string; imageUrl?: string; payload?: NativeChoices; aiGenerated?: boolean }) {
  if (!ctx.native || !ctx.conversationId || !ctx.native.receiptId) throw new FlowRuntimeError("Native send requires a claimed run step.");
  if (ctx.native.channel === "TELEGRAM" && (input.imageUrl || input.payload)) throw new FlowRuntimeError("Telegram currently supports plain text steps only; media and quick-reply buttons are unavailable.");
  if (!input.imageUrl) z.string().trim().min(1).max(1000).parse(input.text);
  if (input.imageUrl) z.url().refine(url => url.startsWith("https://")).parse(input.imageUrl);
  if (input.payload) z.object({ type: z.literal("quick_replies"), choices: z.array(z.object({ id: z.string().min(1).max(256), title: z.string().min(1).max(20) })).min(1).max(3) }).parse(input.payload);
  if (!await nativeFlowContextAvailable(ctx)) throw new FlowRuntimeError("Native reply was invalidated before preparation.");
  await enforceCompliance({ tenantId: ctx.tenantId, scope: ComplianceScope.REPLY, refId: ctx.conversationId, content: input.text || "[Image]", heuristicsOnly: true });
  const chat = await prisma.conversation.findFirst({ where: { id: ctx.conversationId, tenantId: ctx.tenantId, channel: ctx.native.channel }, select: { channelUserId: true } });
  if (!chat?.channelUserId) throw new FlowRuntimeError("Native recipient is unavailable.");
  const pending = await prisma.message.create({ data: { conversationId: ctx.conversationId, direction: "OUTBOUND", status: "PENDING", content: input.text,
    mediaUrl: input.imageUrl, mediaType: input.imageUrl ? "image" : null, nativePayload: input.payload ? input.payload as unknown as Prisma.InputJsonValue : undefined,
    aiGenerated: Boolean(input.aiGenerated), inboxHumanReply: false } });
  await prisma.flowNodeExecution.update({ where: { id: ctx.native.receiptId, tenantId: ctx.tenantId }, data: { outboundMessageId: pending.id } });
  let stopped = false;
  const beforeSend = async () => {
    const allowed = await nativeFlowContextAvailable(ctx) && (!input.aiGenerated || await nativeFlowAiAllowed(ctx, pending.id));
    stopped = !allowed; return allowed;
  };
  const { channel, accountId } = ctx.native;
  const result = channel === "WEBCHAT" ? { ok: await beforeSend(), messageId: undefined }
    : channel === "TELEGRAM" ? await (await import("../telegramOutbound.service")).sendTelegramNativeText({ tenantId: ctx.tenantId, connectionId: accountId, conversationId: ctx.conversationId, source: "FLOW", sourceId: ctx.native.receiptId, body: input.text, beforeSend: async () => { if (!await beforeSend()) throw new FlowRuntimeError("Native flow invalidated."); } })
    : input.payload ? await (channel === "INSTAGRAM" ? sendInstagramQuickReplies : sendFacebookQuickReplies)(ctx.tenantId, chat.channelUserId, input.text, input.payload.choices, accountId, beforeSend)
    : input.imageUrl ? await (channel === "INSTAGRAM" ? sendInstagramMediaReply : sendFacebookMediaReply)(ctx.tenantId, chat.channelUserId, input.imageUrl, accountId, beforeSend)
    : await (channel === "INSTAGRAM" ? sendInstagramReply : sendFacebookReply)(ctx.tenantId, chat.channelUserId, input.text, accountId, beforeSend);
  const confirmed = result.ok && (channel === "WEBCHAT" || Boolean(result.messageId));
  const message = await prisma.message.update({ where: { id: pending.id, conversation: { tenantId: ctx.tenantId } }, data: { status: confirmed ? "SENT" : "FAILED", metaMessageId: result.messageId,
    failureReason: confirmed ? null : stopped ? "Automatic flow stopped because the chat or settings changed." : "Delivery could not be confirmed. Check the native conversation before restarting this flow." } });
  emitToConversation(ctx.tenantId, ctx.conversationId, "message:received", { conversationId: ctx.conversationId, messageId: message.id });
  if (!confirmed) throw new FlowRuntimeError(stopped ? "Native reply was invalidated." : "Native delivery is unconfirmed; human review is required.");
  await prisma.conversation.update({ where: { id: ctx.conversationId, tenantId: ctx.tenantId }, data: { lastMessageAt: new Date(), lastOutboundAt: new Date() } });
  if (channel === "WEBCHAT") await publishWebchatMessage(ctx.tenantId, chat.channelUserId, { id: message.id, from: "business", text: input.text, mediaUrl: input.imageUrl ?? null,
    at: message.updatedAt, ...(input.payload ? { payload: input.payload } : {}) }).catch(() => undefined);
  return { messageId: message.id, providerMessageId: result.messageId };
}
