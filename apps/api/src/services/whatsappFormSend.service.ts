import crypto from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus } from "@nexaflow/shared";
import { sendWhatsAppFlow } from "./whatsapp.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { resolveSendIdentity } from "./wabaNumber.service";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertWhatsAppReplyWindow } from "../lib/whatsappReplyWindow";
import { readFormScreens } from "./whatsappForm.service";

// Resolve + decrypt a tenant's primary WhatsApp Cloud credentials. Inlined
// (rather than importing conversationSend.service) so this module — reachable
// from the flow engine via the SEND_FORM node — doesn't drag the compliance /
// omnichannel import chain into the engine's graph.
async function getTenantWabaConfig(
  tenantId: string,
): Promise<{ phoneNumberId: string; accessToken: string }> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant?.wabaPhoneNumber || !tenant?.wabaAccessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp Business API is not configured for this tenant.",
    );
  }
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "WhatsApp access token failed to decrypt.");
  }
  return { phoneNumberId: tenant.wabaPhoneNumber, accessToken };
}

// =====================================================================
// Send a published WhatsApp Form to a contact as a Meta interactive "flow"
// message. Mirrors sendConversationReply's pipeline: afford → identity →
// throttle → send → record → debit → persist the OUTBOUND message. A
// WhatsAppFormResponse row (status SENT) is created BEFORE the provider send
// so a fast-returning nfm_reply webhook can always correlate on flowToken.
// =====================================================================

const DEFAULT_CTA = "Fill form";

export interface SendFormMessageInput {
  tenantId: string;
  formId: string;
  /** Existing conversation to send within (inbox path). */
  conversationId?: string;
  /** Target contact by id (flow-node / direct path). */
  contactId?: string;
  /** Target contact by phone (test-send path; upserts the contact). E.164. */
  phoneNumber?: string;
  /** Body text above the CTA; defaults to the form description or name. */
  bodyText?: string;
  /** CTA button label; defaults to "Fill form". */
  ctaLabel?: string;
  /** Set when a SEND_FORM chatbot node wants to resume on submission. */
  flowRunId?: string;
  /** Attributed actor for the wallet-debit audit trail. */
  actorUserId?: string;
  /** An authenticated operator deliberately sent this form from the Inbox. */
  isHumanInboxReply?: boolean;
  /** Debit reason; defaults to `WhatsApp form <id>`. */
  reason?: string;
}

/** Resolve (or create) the contact + conversation this form send targets. */
async function resolveTarget(input: SendFormMessageInput): Promise<{
  contact: { id: string; phoneNumber: string; optedOut: boolean };
  conversationId: string;
  wabaNumberId: string | null;
  lastInboundAt: Date | null;
}> {
  const { tenantId } = input;

  // Inbox path: an existing conversation pins both contact and sending number.
  if (input.conversationId) {
    const conversation = await prisma.conversation.findFirst({
      where: { id: input.conversationId, tenantId, channel: "WHATSAPP" },
      include: {
        contact: { select: { id: true, phoneNumber: true, optedOut: true } },
      },
    });
    if (!conversation) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
    }
    return {
      contact: conversation.contact,
      conversationId: conversation.id,
      wabaNumberId: conversation.wabaNumberId,
      lastInboundAt: conversation.lastInboundAt,
    };
  }

  // Contact-id or phone path: resolve/upsert the contact, then find-or-create
  // its active conversation (same upsert shape the flow MESSAGE node uses).
  let contact: { id: string; phoneNumber: string; optedOut: boolean };
  if (input.contactId) {
    const row = await prisma.contact.findFirst({
      where: { id: input.contactId, tenantId },
      select: { id: true, phoneNumber: true, optedOut: true },
    });
    if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
    contact = row;
  } else if (input.phoneNumber) {
    const phone = input.phoneNumber.startsWith("+")
      ? input.phoneNumber
      : `+${input.phoneNumber.replace(/^\+/, "")}`;
    contact = await prisma.contact.upsert({
      where: { tenantId_phoneNumber: { tenantId, phoneNumber: phone } },
      update: { lastInteractionAt: new Date() },
      create: {
        tenantId,
        phoneNumber: phone,
        name: phone,
        tags: [],
        source: "WHATSAPP",
        lastInteractionAt: new Date(),
      },
      select: { id: true, phoneNumber: true, optedOut: true },
    });
  } else {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "One of conversationId, contactId, or phoneNumber is required.",
    );
  }

  const existing = await prisma.conversation.findFirst({
    where: { tenantId, contactId: contact.id, channel: "WHATSAPP", isActive: true },
    select: { id: true, wabaNumberId: true, lastInboundAt: true },
  });
  if (existing) {
    return { contact, conversationId: existing.id, wabaNumberId: existing.wabaNumberId, lastInboundAt: existing.lastInboundAt };
  }
  const created = await prisma.conversation.create({
    data: { tenantId, contactId: contact.id, isActive: true, lastMessageAt: new Date() },
    select: { id: true, wabaNumberId: true },
  });
  return { contact, conversationId: created.id, wabaNumberId: created.wabaNumberId, lastInboundAt: null };
}

export interface SendFormMessageResult {
  message: { id: string };
  flowToken: string;
  responseId: string;
  conversationId: string;
}

export async function sendFormMessage(
  input: SendFormMessageInput,
): Promise<SendFormMessageResult> {
  const { tenantId, formId } = input;

  const form = await prisma.whatsAppForm.findFirst({ where: { id: formId, tenantId } });
  if (!form) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Form not found.");
  if (form.status !== "PUBLISHED" || !form.metaFlowId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Form is not published to WhatsApp yet (publish it, and connect the WhatsApp Business API).",
    );
  }
  const firstScreen = readFormScreens(form.questions)?.[0];

  const { contact, conversationId, wabaNumberId, lastInboundAt } = await resolveTarget(input);
  if (contact.optedOut) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot send.");
  }
  assertWhatsAppReplyWindow(lastInboundAt);

  // Gate checks before we mutate Meta state.
  const boundIdentity = await resolveSendIdentity(tenantId, wabaNumberId);
  if (wabaNumberId && !boundIdentity) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect the WhatsApp number for this conversation before sending a form.");
  }
  const config = boundIdentity ?? (await getTenantWabaConfig(tenantId));
  const billing = await resolveWhatsAppMessageBilling(tenantId, config);
  await assertCanAffordMessage(tenantId, billing);
  await assertCanSend(tenantId, { phoneNumberId: config.phoneNumberId });

  // Create the correlation row BEFORE sending: a webhook racing the response
  // back must always find a SENT row to flip to SUBMITTED.
  const flowToken = crypto.randomBytes(24).toString("base64url");
  const response = await prisma.whatsAppFormResponse.create({
    data: {
      tenantId,
      formId,
      contactId: contact.id,
      conversationId,
      flowRunId: input.flowRunId ?? null,
      flowToken,
      status: "SENT",
    },
  });

  const to = contact.phoneNumber.replace(/^\+/, "");
  let metaMessageId: string;
  try {
    assertWhatsAppReplyWindow(lastInboundAt);
    metaMessageId = await sendWhatsAppFlow({
      ...billing,
      tenantId,
      phoneNumberId: config.phoneNumberId,
      accessToken: config.accessToken,
      to,
      body: input.bodyText?.trim() || form.description?.trim() || form.name,
      flowId: form.metaFlowId,
      flowToken,
      screenId: firstScreen?.id ?? "FORM",
      ctaLabel: (input.ctaLabel?.trim() || DEFAULT_CTA).slice(0, 20),
    });
  } catch (err) {
    // The send never reached Meta — drop the pending row so it can't linger
    // as a phantom "awaiting submission".
    await prisma.whatsAppFormResponse.delete({ where: { id: response.id } }).catch(() => undefined);
    throw err;
  }

  await recordSend(tenantId, { phoneNumberId: config.phoneNumberId });
  await debitMessage(tenantId, metaMessageId, {
    ...billing,
    actorUserId: input.actorUserId,
    reason: input.reason ?? `WhatsApp form ${formId}`,
  });

  const message = await prisma.message.create({
    data: {
      conversationId,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content: `[form] ${form.name}`,
      metaMessageId,
      inboxHumanReply: input.isHumanInboxReply && input.actorUserId ? true : undefined,
    },
  });

  await prisma.whatsAppFormResponse.update({
    where: { id: response.id },
    data: { metaMessageId },
  });
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: new Date(), lastOutboundAt: new Date() },
  });

  return { message, flowToken, responseId: response.id, conversationId };
}
