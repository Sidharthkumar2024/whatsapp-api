import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getBusinessHours, isWithinBusinessHours } from "./businessHours.service";

/**
 * Built-in welcome and away messages (Automation → Built-ins).
 *
 * - Welcome: sent once, to a contact's very first message, when no chatbot
 *   answered it. Optionally continues in a chosen chatbot.
 * - Away: sent outside business hours when nothing else answered, at most once
 *   every `awayEveryHours` per conversation. Business hours switched off means
 *   always open, so it never sends.
 *
 * `{{name}}` in either text is the contact's name.
 */

export const MAX_AUTO_REPLY_LENGTH = 1024;

export interface InboxAutoReplySettings {
  welcomeEnabled: boolean;
  welcomeText: string;
  welcomeFlowId: string | null;
  awayEnabled: boolean;
  awayText: string;
  awayEveryHours: number;
}

const DEFAULTS: InboxAutoReplySettings = {
  welcomeEnabled: false,
  welcomeText: "",
  welcomeFlowId: null,
  awayEnabled: false,
  awayText: "",
  awayEveryHours: 4,
};

export async function getInboxAutoReply(tenantId: string): Promise<InboxAutoReplySettings> {
  const row = await prisma.inboxAutoReply.findUnique({ where: { tenantId } });
  if (!row) return { ...DEFAULTS };
  return {
    welcomeEnabled: row.welcomeEnabled,
    welcomeText: row.welcomeText ?? "",
    welcomeFlowId: row.welcomeFlowId,
    awayEnabled: row.awayEnabled,
    awayText: row.awayText ?? "",
    awayEveryHours: row.awayEveryHours,
  };
}

export async function updateInboxAutoReply(
  tenantId: string,
  input: Partial<InboxAutoReplySettings>,
): Promise<InboxAutoReplySettings> {
  const next = { ...(await getInboxAutoReply(tenantId)), ...input };
  if (next.welcomeEnabled && !next.welcomeText.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Write the welcome message before turning it on.");
  }
  if (next.awayEnabled && !next.awayText.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Write the away message before turning it on.");
  }
  if (next.welcomeFlowId) {
    const flow = await prisma.chatbotFlow.findFirst({ where: { id: next.welcomeFlowId, tenantId }, select: { id: true } });
    if (!flow) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "That chatbot was not found in this workspace.");
  }
  const data = {
    welcomeEnabled: next.welcomeEnabled,
    welcomeText: next.welcomeText.trim().slice(0, MAX_AUTO_REPLY_LENGTH) || null,
    welcomeFlowId: next.welcomeFlowId || null,
    awayEnabled: next.awayEnabled,
    awayText: next.awayText.trim().slice(0, MAX_AUTO_REPLY_LENGTH) || null,
    awayEveryHours: Math.min(168, Math.max(1, Math.round(next.awayEveryHours))),
  };
  await prisma.inboxAutoReply.upsert({ where: { tenantId }, update: data, create: { tenantId, ...data } });
  return getInboxAutoReply(tenantId);
}

export function renderAutoReply(text: string, contactName: string | null | undefined): string {
  return text.replace(/\{\{\s*name\s*\}\}/g, (contactName ?? "").trim() || "there");
}

/** Pure: may an away message go out now? Exported for tests. */
export function awayDue(lastAwayReplyAt: Date | null, everyHours: number, now: Date): boolean {
  if (!lastAwayReplyAt) return true;
  return now.getTime() - lastAwayReplyAt.getTime() >= everyHours * 3_600_000;
}

type Sender = (args: { tenantId: string; conversationId: string; body: string; reason: string }) => Promise<unknown>;
type FlowStarter = (args: { tenantId: string; flowId: string; contactId: string; conversationId: string; triggerText: string }) => Promise<unknown>;

async function defaultSender(args: { tenantId: string; conversationId: string; body: string; reason: string }) {
  const { sendConversationReply } = await import("./conversationSend.service");
  return sendConversationReply({
    tenantId: args.tenantId,
    conversationId: args.conversationId,
    body: args.body,
    reason: args.reason,
  });
}

/**
 * Send the welcome message for a first message nothing else answered.
 * Returns true when it was sent (the caller then stops further automations).
 */
export async function maybeSendWelcome(
  input: { tenantId: string; contactId: string; conversationId: string; text: string },
  deps: { send?: Sender; startFlow?: FlowStarter } = {},
): Promise<boolean> {
  const settings = await getInboxAutoReply(input.tenantId);
  if (!settings.welcomeEnabled || !settings.welcomeText.trim()) return false;
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, tenantId: input.tenantId, optedOut: false },
    select: { name: true },
  });
  if (!contact) return false;
  try {
    await (deps.send ?? defaultSender)({
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      body: renderAutoReply(settings.welcomeText, contact.name),
      reason: "Welcome message",
    });
  } catch (err) {
    console.error("[auto-reply:welcome]", err);
    return false;
  }
  if (settings.welcomeFlowId) {
    const startFlow = deps.startFlow ?? (async (args) => (await import("./flow/engine")).startFlowRun(args));
    await startFlow({
      tenantId: input.tenantId,
      flowId: settings.welcomeFlowId,
      contactId: input.contactId,
      conversationId: input.conversationId,
      triggerText: input.text,
    }).catch((err) => console.error("[auto-reply:welcome-flow]", err));
  }
  return true;
}

/** Send the away message when outside business hours and not sent recently. */
export async function maybeSendAway(
  input: { tenantId: string; contactId: string; conversationId: string; now?: Date },
  deps: { send?: Sender } = {},
): Promise<boolean> {
  const settings = await getInboxAutoReply(input.tenantId);
  if (!settings.awayEnabled || !settings.awayText.trim()) return false;
  const now = input.now ?? new Date();
  const hours = await getBusinessHours(input.tenantId);
  if (!hours.enabled || isWithinBusinessHours(hours, now)) return false;

  const conversation = await prisma.conversation.findFirst({
    where: { id: input.conversationId, tenantId: input.tenantId, contactId: input.contactId },
    select: { lastAwayReplyAt: true, contact: { select: { name: true, optedOut: true } } },
  });
  if (!conversation || conversation.contact.optedOut) return false;
  if (!awayDue(conversation.lastAwayReplyAt, settings.awayEveryHours, now)) return false;

  // Claim the slot first so two quick messages cannot both send it.
  const windowStart = new Date(now.getTime() - settings.awayEveryHours * 3_600_000);
  const claim = await prisma.conversation.updateMany({
    where: {
      id: input.conversationId,
      tenantId: input.tenantId,
      OR: [{ lastAwayReplyAt: null }, { lastAwayReplyAt: { lte: windowStart } }],
    },
    data: { lastAwayReplyAt: now },
  });
  if (!claim.count) return false;
  try {
    await (deps.send ?? defaultSender)({
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      body: renderAutoReply(settings.awayText, conversation.contact.name),
      reason: "Away message",
    });
    return true;
  } catch (err) {
    // Release the slot so the next message can try again.
    await prisma.conversation.updateMany({
      where: { id: input.conversationId, tenantId: input.tenantId, lastAwayReplyAt: now },
      data: { lastAwayReplyAt: conversation.lastAwayReplyAt },
    });
    console.error("[auto-reply:away]", err);
    return false;
  }
}
