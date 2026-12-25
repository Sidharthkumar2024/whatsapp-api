import { hasOpenReplyWindow } from "./replyWindow.service";
import { prisma, CallDirection, CallStatus } from "@nexaflow/db";
import { MessageDirection, MessageStatus } from "@nexaflow/shared";
import { sendWhatsAppText } from "./whatsapp.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { getTenantWabaConfig } from "./conversationSend.service";

// =====================================================================
// Missed-call → WhatsApp text-back (T-036, Podium signature). When an
// inbound call is logged as a "we didn't pick up" outcome, auto-reply to
// the caller on WhatsApp with the tenant's configured message. Composed
// from the existing send guardrails (opt-out → affordability → throttle →
// send → record → debit → persist), so it inherits wallet + compliance
// safety. Fired fire-and-forget from the call-log ingest; never throws
// back into the caller's request.
// =====================================================================

const DEFAULT_MESSAGE =
  "Sorry we missed your call! 📞 How can we help? Reply here and our team will get right back to you.";
const DEFAULT_COOLDOWN_MINUTES = 60;

// The inbound-call outcomes that count as "missed" for text-back.
const MISSED_STATUSES: CallStatus[] = [
  CallStatus.MISSED,
  CallStatus.NO_ANSWER,
  CallStatus.BUSY,
];

export interface MissedCallConfig {
  enabled: boolean;
  message: string;
  cooldownMinutes: number;
}

/** Parse the tenant's `missedCallConfig` JSON into a normalized shape. */
export function normalizeMissedCallConfig(raw: unknown): MissedCallConfig {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const message =
    typeof obj.message === "string" && obj.message.trim()
      ? obj.message.trim().slice(0, 1000)
      : DEFAULT_MESSAGE;
  const cooldownRaw =
    typeof obj.cooldownMinutes === "number" ? obj.cooldownMinutes : DEFAULT_COOLDOWN_MINUTES;
  const cooldownMinutes = Math.min(Math.max(Math.trunc(cooldownRaw), 0), 1440);
  return {
    enabled: obj.enabled === true,
    message,
    cooldownMinutes,
  };
}

export async function getMissedCallConfig(tenantId: string): Promise<MissedCallConfig> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { missedCallConfig: true },
  });
  return normalizeMissedCallConfig(tenant?.missedCallConfig);
}

export async function setMissedCallConfig(
  tenantId: string,
  input: Partial<MissedCallConfig>,
): Promise<MissedCallConfig> {
  const current = await getMissedCallConfig(tenantId);
  const next = normalizeMissedCallConfig({ ...current, ...input });
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { missedCallConfig: next as unknown as object },
  });
  return next;
}

/** True when this call log is an inbound "missed" outcome worth texting back. */
export function isMissedInboundCall(
  direction: CallDirection,
  status: CallStatus,
): boolean {
  return direction === CallDirection.INBOUND && MISSED_STATUSES.includes(status);
}

function normalizePhone(raw: string): { withPlus: string; noPlus: string } {
  const trimmed = raw.trim();
  const noPlus = trimmed.replace(/^\+/, "");
  return { withPlus: `+${noPlus}`, noPlus };
}

export interface MaybeTextBackInput {
  tenantId: string;
  callLogId: string;
  direction: CallDirection;
  status: CallStatus;
  /** The caller's number (inbound "from"). */
  fromNumber: string;
}

export interface TextBackResult {
  sent: boolean;
  reason?: string;
  messageId?: string;
}

/**
 * Send a missed-call text-back when eligible. Returns a structured result
 * instead of throwing so the call-log path is never blocked by a send
 * failure. Order of guards mirrors the other outbound pipelines.
 */
export async function maybeSendMissedCallTextBack(
  input: MaybeTextBackInput,
): Promise<TextBackResult> {
  if (!isMissedInboundCall(input.direction, input.status)) {
    return { sent: false, reason: "not a missed inbound call" };
  }

  const config = await getMissedCallConfig(input.tenantId);
  if (!config.enabled) return { sent: false, reason: "feature disabled" };

  // WABA must be configured; getTenantWabaConfig throws when it isn't.
  let waba: { phoneNumberId: string; accessToken: string };
  try {
    waba = await getTenantWabaConfig(input.tenantId);
  } catch {
    return { sent: false, reason: "WABA not configured" };
  }

  const { withPlus, noPlus } = normalizePhone(input.fromNumber);
  if (!noPlus) return { sent: false, reason: "no caller number" };

  // Anti-spam cooldown: if another missed inbound call from the same caller
  // was already logged within the window (other than this one), assume it
  // already triggered a text-back and skip.
  if (config.cooldownMinutes > 0) {
    const since = new Date(Date.now() - config.cooldownMinutes * 60_000);
    const priorMissed = await prisma.callLog.count({
      where: {
        tenantId: input.tenantId,
        direction: CallDirection.INBOUND,
        status: { in: MISSED_STATUSES },
        fromNumber: { in: [withPlus, noPlus, input.fromNumber.trim()] },
        createdAt: { gte: since },
        id: { not: input.callLogId },
      },
    });
    if (priorMissed > 0) {
      return { sent: false, reason: "within cooldown of a prior missed call" };
    }
  }

  // Resolve / create the caller as a contact so the message threads.
  const contact = await prisma.contact.upsert({
    where: {
      tenantId_phoneNumber: { tenantId: input.tenantId, phoneNumber: withPlus },
    },
    update: { lastInteractionAt: new Date() },
    create: {
      tenantId: input.tenantId,
      phoneNumber: withPlus,
      name: withPlus,
      tags: [],
      source: "CALL",
      lastInteractionAt: new Date(),
    },
  });
  if (contact.optedOut) return { sent: false, reason: "contact opted out" };
  // A missed phone call is not a WhatsApp message, so it opens no reply window.
  if (!(await hasOpenReplyWindow(input.tenantId, contact.id))) {
    return { sent: false, reason: "no WhatsApp message from the caller in the last 24 hours" };
  }

  // Affordability + throttle before we touch Meta.
  const billing = await resolveWhatsAppMessageBilling(input.tenantId, waba);
  try {
    await assertCanAffordMessage(input.tenantId, billing);
  } catch {
    return { sent: false, reason: "insufficient balance" };
  }
  try {
    await assertCanSend(input.tenantId, { phoneNumberId: waba.phoneNumberId });
  } catch {
    return { sent: false, reason: "send throttled" };
  }

  const metaMessageId = await sendWhatsAppText({
    ...billing,
    tenantId: input.tenantId,
    phoneNumberId: waba.phoneNumberId,
    accessToken: waba.accessToken,
    to: noPlus,
    body: config.message,
  });
  await recordSend(input.tenantId, { phoneNumberId: waba.phoneNumberId });
  await debitMessage(input.tenantId, metaMessageId, {
    ...billing,
    reason: `Missed-call text-back to ${withPlus}`,
  });

  // Persist the outbound message on the caller's active conversation
  // (create one if none), so it appears in the inbox thread.
  const existing = await prisma.conversation.findFirst({
    where: { tenantId: input.tenantId, contactId: contact.id, isActive: true },
    select: { id: true },
  });
  const now = new Date();
  const conversationId =
    existing?.id ??
    (
      await prisma.conversation.create({
        data: {
          tenantId: input.tenantId,
          contactId: contact.id,
          isActive: true,
          lastMessageAt: now,
          lastOutboundAt: now,
        },
        select: { id: true },
      })
    ).id;
  if (existing) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: now, lastOutboundAt: now },
    });
  }
  await prisma.message.create({
    data: {
      conversationId,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content: config.message,
      metaMessageId,
    },
  });

  return { sent: true, messageId: metaMessageId };
}
