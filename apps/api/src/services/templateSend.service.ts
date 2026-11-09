// ============================================================================
// Template send by phone number (Phase 3 — Zapier/Make "send WhatsApp
// template" action + WATI Template-API parity).
//
// One call = the full guarded pipeline the UI routes already enforce:
// contact upsert (opt-out respected), template existence + Compliance
// Firewall, wallet affordability, per-second throttle, provider send,
// send recording, wallet debit, and conversation/message persistence.
// ============================================================================

import { prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  MessageDirection,
  MessageStatus,
} from "@nexaflow/shared";
import { sendWhatsAppTemplate } from "./whatsapp";
import { getTenantWabaConfig } from "./conversationSend.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import {
  ComplianceScope,
  assertComplianceAllowed,
} from "./compliance.service";

export interface SendTemplateToPhoneArgs {
  tenantId: string;
  /** E.164 (+ optional). Normalized to +<digits>. */
  phoneNumber: string;
  templateName: string;
  languageCode?: string;
  bodyParams?: string[];
  /** Contact display name when the phone number is new. */
  contactName?: string;
  actorUserId?: string;
  /** Wallet-debit reason; shows in the ledger. */
  reason?: string;
  /** Contact.source stamped on newly created contacts. */
  contactSource?: string;
}

export interface SendTemplateResult {
  messageId: string;
  metaMessageId: string;
  contactId: string;
  conversationId: string;
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  const noPlus = digits.replace(/^\+/, "");
  if (!/^[1-9]\d{6,14}$/.test(noPlus)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Phone number must be E.164 (e.g. +919876543210).",
    );
  }
  return `+${noPlus}`;
}

export async function sendTemplateToPhone(
  args: SendTemplateToPhoneArgs,
): Promise<SendTemplateResult> {
  const phoneNumber = normalizePhone(args.phoneNumber);
  const languageCode = args.languageCode ?? "en";

  const contact = await prisma.contact.upsert({
    where: {
      tenantId_phoneNumber: { tenantId: args.tenantId, phoneNumber },
    },
    update: {},
    create: {
      tenantId: args.tenantId,
      phoneNumber,
      name: args.contactName?.trim() || phoneNumber,
      tags: [],
      source: args.contactSource ?? "API",
    },
  });
  if (contact.optedOut) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Contact has opted out; cannot send.",
    );
  }

  // Template must exist locally so the Compliance Firewall can review it
  // — same rule as the authed send-template route.
  const languageCandidates = Array.from(
    new Set([languageCode, languageCode.split("_")[0]].filter(Boolean)),
  );
  const template = await prisma.whatsAppTemplate.findFirst({
    where: {
      tenantId: args.tenantId,
      name: args.templateName,
      language: { in: languageCandidates },
    },
    select: { id: true, bodyText: true },
  });
  if (!template) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Template "${args.templateName}" (${languageCode}) not found for this account.`,
    );
  }

  await assertComplianceAllowed({
    tenantId: args.tenantId,
    scope: ComplianceScope.TEMPLATE,
    refId: template.id,
    content: template.bodyText,
    createdByUserId: args.actorUserId,
    useAi: false,
  });
  const config = await getTenantWabaConfig(args.tenantId);
  const billing = await resolveWhatsAppMessageBilling(args.tenantId, config);
  await assertCanAffordMessage(args.tenantId, billing);
  await assertCanSend(args.tenantId, { phoneNumberId: config.phoneNumberId });

  const metaMessageId = await sendWhatsAppTemplate({
    ...billing,
    tenantId: args.tenantId,
    phoneNumberId: config.phoneNumberId,
    accessToken: config.accessToken,
    to: phoneNumber.replace(/^\+/, ""),
    templateName: args.templateName,
    languageCode,
    bodyParams: args.bodyParams,
  });
  await recordSend(args.tenantId, { phoneNumberId: config.phoneNumberId });
  await debitMessage(args.tenantId, metaMessageId, {
    ...billing,
    actorUserId: args.actorUserId,
    reason: args.reason ?? "WhatsApp template send (API)",
  });

  const existingConversation = await prisma.conversation.findFirst({
    where: { tenantId: args.tenantId, contactId: contact.id, isActive: true },
    select: { id: true },
  });
  const conversation = await prisma.conversation.upsert({
    where: { id: existingConversation?.id ?? "____none____" },
    update: { lastMessageAt: new Date(), lastOutboundAt: new Date() },
    create: {
      tenantId: args.tenantId,
      contactId: contact.id,
      isActive: true,
      lastMessageAt: new Date(),
      lastOutboundAt: new Date(),
    },
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content: `[Template: ${args.templateName}]`,
      templateId: template.id,
      metaMessageId,
    },
  });

  return {
    messageId: message.id,
    metaMessageId,
    contactId: contact.id,
    conversationId: conversation.id,
  };
}
