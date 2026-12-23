import { prisma } from "@nexaflow/db";
import { classifyIntent, hasConfiguredAiClient } from "./ai.service";
import { assertAiSpendAllowed } from "./aiLimits.service";
import { renderAutoReply } from "./inboxAutoReply.service";

/**
 * What a keyword chatbot does with a WhatsApp message its keywords missed
 * (ADR-110): "AI intent" starts the bot whose topic fits, and the fallback
 * message answers when nothing else did.
 */

export const FALLBACK_EVERY_HOURS = 4;
export const MIN_INTENT_CONFIDENCE = 0.6;
const MAX_INTENT_BOTS = 20;

interface InboundChat {
  tenantId: string;
  contactId: string;
  conversationId: string;
}

/** Pure: short, unique labels the classifier can choose from. */
export function intentLabels(bots: Array<{ name: string; triggerKeywords: string[] }>): string[] {
  return bots.map((bot, index) =>
    `${index + 1}. ${bot.name}${bot.triggerKeywords.length ? ` (${bot.triggerKeywords.join(", ")})` : ""}`.slice(0, 60).trim());
}

/** The active bot whose topic fits the message, or null. Never throws: without AI, keywords still work. */
export async function findBotByIntent(
  { tenantId, text }: { tenantId: string; text: string },
  classify: typeof classifyIntent = classifyIntent,
): Promise<string | null> {
  if (!text.trim() || !hasConfiguredAiClient()) return null;
  const bots = await prisma.chatbotFlow.findMany({
    where: { tenantId, isActive: true, whatsappEnabled: true, trigger: "keyword", aiIntentEnabled: true },
    select: { id: true, name: true, triggerKeywords: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MAX_INTENT_BOTS,
  });
  if (!bots.length) return null;
  try {
    await assertAiSpendAllowed(tenantId);
    const labels = intentLabels(bots);
    const result = await classify(tenantId, {
      text,
      intents: labels,
      context: "Each intent is a chatbot topic with its keywords. Choose one only when the customer is clearly asking about it.",
    });
    if (result.confidence < MIN_INTENT_CONFIDENCE) return null;
    return bots[labels.indexOf(result.intent)]?.id ?? null;
  } catch (error) {
    console.warn("[chatbot-intent] skipped:", error instanceof Error ? error.message : "Unknown error");
    return null;
  }
}

type Sender = (args: { tenantId: string; conversationId: string; body: string; reason: string }) => Promise<unknown>;

/** Send the chatbot fallback, unless a teammate is in the chat or it went out recently. */
export async function maybeSendChatbotFallback(
  { tenantId, contactId, conversationId }: InboundChat,
  deps: { send?: Sender; now?: Date } = {},
): Promise<boolean> {
  const bot = await prisma.chatbotFlow.findFirst({
    where: { tenantId, isActive: true, whatsappEnabled: true, fallbackMessage: { not: null } },
    select: { fallbackMessage: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (!bot?.fallbackMessage?.trim()) return false;

  const now = deps.now ?? new Date();
  const chat = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId, contactId, channel: "WHATSAPP" },
    select: { lastFallbackReplyAt: true, contact: { select: { name: true, optedOut: true } } },
  });
  if (!chat || chat.contact.optedOut) return false;
  const teammate = await prisma.message.findFirst({
    where: {
      conversationId, conversation: { tenantId }, direction: "OUTBOUND", inboxHumanReply: true,
      createdAt: { gte: new Date(now.getTime() - 24 * 3_600_000) },
    },
    select: { id: true },
  });
  if (teammate) return false;

  // Claim the slot first so two quick messages cannot both send it.
  const claim = await prisma.conversation.updateMany({
    where: {
      id: conversationId, tenantId,
      OR: [{ lastFallbackReplyAt: null }, { lastFallbackReplyAt: { lte: new Date(now.getTime() - FALLBACK_EVERY_HOURS * 3_600_000) } }],
    },
    data: { lastFallbackReplyAt: now },
  });
  if (!claim.count) return false;
  try {
    const send = deps.send ?? (await import("./conversationSend.service")).sendConversationReply;
    await send({ tenantId, conversationId, body: renderAutoReply(bot.fallbackMessage, chat.contact.name), reason: "Chatbot fallback message" });
    return true;
  } catch (error) {
    await prisma.conversation.updateMany({
      where: { id: conversationId, tenantId, lastFallbackReplyAt: now },
      data: { lastFallbackReplyAt: chat.lastFallbackReplyAt },
    });
    console.error("[chatbot-fallback]", error);
    return false;
  }
}
