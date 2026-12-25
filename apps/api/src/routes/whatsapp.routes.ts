import { assertNotOnBusinessApp, BUSINESS_APP_FIELDS, ingestBusinessAppChange, requestBusinessAppSync, runBusinessAppFollowUps } from "../services/businessAppNumber.service";
import { assertManualConnectAllowed } from "../lib/manualConnect";
import { enqueueBusinessWhatsAppAlert } from "../services/businessWhatsAppAlerts.service";
import { raw, Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { Prisma, prisma } from "@nexaflow/db";
import { scheduleLimitRetry } from "../services/campaign.service";
import {
  ApiError,
  ErrorCodes,
  MessageDirection,
  MessageStatus,
  MetaWebhookBody,
  Permissions,
  TemplateStatus,
} from "@nexaflow/shared";
import { assertOpenReplyWindow } from "../services/replyWindow.service";
import { bodyOnlyTemplateHeaderError, mapMetaTemplateStatus } from "../services/whatsappTemplate.service";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  sendWhatsAppText,
  sendWhatsAppTemplate,
} from "../services/whatsapp.service";
import { findOrCreateInboundWhatsAppConversation } from "../services/whatsappInboundConversation.service";
import { recordOutboundWhatsAppMessage } from "../services/whatsappConversation.service";
import { exactEventCorrelation, exactUnrecordedStatusCorrelation } from "../services/exactTemplateApi.service";
import { scoreLead } from "../services/ai.service";
import { assertCanSend, recordSend } from "../services/sendThrottle.service";
import {
  assertCanAffordMessage,
  debitMessage,
  compensateFailedMessage,
  releasePaidNotification,
} from "../services/billing.service";
import { resolveWhatsAppMessageBilling } from "../services/whatsapp/metaBilling";
import { dispatchInboundMessageFlows } from "../services/flow/flowTrigger.service";
import { captureNpsReply } from "../services/nps.service";
import { resumeWaitingFlowRuns } from "../services/flow/flowWait.service";
import { handlePaymentClaimInbound } from "../services/paymentClaim.service";
import { isPromptButtonId, type ButtonReply } from "../services/flow/buttonReply";
import { extractInboundReply } from "../services/flow/inboundReply";
import { describeInbound, extractInboundCart, extractInboundLocation } from "../services/whatsappInboundParse.service";
import {
  extractInboundMedia,
  downloadWhatsAppMedia,
} from "../services/whatsappMediaDownload.service";
import { applyUserIdChange, readWhatsAppSender, resolveWhatsAppContact } from "../services/whatsappIdentity.service";
import { persistFormSubmission } from "../services/whatsappFormResponse.service";
import { emitWebhookEvent, enqueueExactWebhookEvidence } from "../services/webhook.service";
import { exactTemplateWebhookCorrelation, exactTemplateReplyCorrelation } from "../services/publicTemplateExactWebhook.service";
import { createExactDeliveryEvidenceService, metaExactEventTime } from "../services/publicTemplateExactDelivery.service";
import { createExactInboundEvidenceService } from "../services/publicTemplateExactInbound.service";
import { fireAutomation } from "../services/automationRunner.service";
import { sendToConversationViewers } from "../services/pushNotification.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getWhatsAppConfig,
  syncWhatsAppBusinessStatus,
  updateWhatsAppConfig,
} from "../services/whatsappConfig.service";
import {
  createInboundMessageOnce,
  hasProcessedMetaMessage,
  verifyMetaSignature,
} from "../services/whatsappWebhook.service";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import {
  isConfirmedUnreachableRecipient,
  metaFailureReason,
  isMarketingLimitFailure,
  resolveDeliveryStatus,
} from "../services/whatsappDeliveryStatus.service";
import {
  listNumbers,
  checkNumberHealth,
  addNumber,
  updateNumber,
  removeNumber,
  resolveInboundNumber,
  resolveSendIdentity,
} from "../services/wabaNumber.service";
import { getWhatsAppNumberEntitlement } from "../services/whatsappNumberEntitlement.service";
import { sendReadReceiptOnArrival } from "../services/whatsappReadReceipt.service";
import { emitToConversation } from "../lib/realtime";
import {
  ComplianceScope,
  assertComplianceAllowed,
} from "../services/compliance.service";
import {
  getMetaAppCredentials,
  getMetaWebhookVerifyToken,
  getPlatformReviewRequestConfig,
} from "../services/platformSettings.service";
import { readReviewSenderBinding } from "../services/reviewRequest.service";
import { notifyTenantInboundReply } from "../services/whatsappNotification.service";
import { requireAvailableChannel } from "../middleware/channelAvailability";
import { confirmTemplateDeliveryFee } from "../services/templateDeliveryFee.service";
import { detectInboundOptIn, notifyInboundOptIn, isOptOutKeyword } from "../services/optIn.service";
import { checkNumberConversionsDataset, createNumberConversionsDataset, deregisterNumberAtMeta, getNumberLink, getNumberOverview, getNumberProfile, numberCallingSettings, PROFILE_VERTICALS, requestNumberDisplayName, updateNumberPin, updateNumberPhoto, updateNumberProfile, uploadNumberFlowsPublicKey } from "../services/numberManagement.service";

import { assertFreshCallingNumberScope } from "../services/whatsappCallingPolicy.service";
import { ingestWhatsAppCalls, refreshCallViewers, validCallingSignature, whatsAppCallingEnabled } from "../services/whatsappCalling.service";
import { ingestWhatsAppAccountUpdate } from "../services/whatsappAccountUpdate.service";

const router = Router();

interface MetaDeliveryStatusEvent {
  id: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string;
  recipient_id: string;
  errors?: Array<{
    code?: number;
    title?: string;
    message?: string;
    error_data?: { details?: string };
  }>;
}

function matchesDeliverySender(
  sender: { wabaId: string | null; phoneNumberId: string | null },
  wabaId: string,
  phoneNumberId: string,
): boolean {
  return sender.phoneNumberId === phoneNumberId && (!sender.wabaId || sender.wabaId === wabaId);
}

async function processDeliveryStatus(
  status: MetaDeliveryStatusEvent,
  wabaId: string,
  phoneNumberId: string,
  attempt = 0,
  exactMetaVerified = false,
): Promise<void> {
  const mapped: Record<string, MessageStatus | undefined> = {
    sent: MessageStatus.SENT,
    delivered: MessageStatus.DELIVERED,
    read: MessageStatus.READ,
    failed: MessageStatus.FAILED,
  };
  const incoming = mapped[status.status];
  if (!incoming) return;
  // The verified sender's receipt can beat creation of the local Message or
  // even the send HTTP response. Preserve it independently of that lookup.
  if (exactMetaVerified) await createExactDeliveryEvidenceService(prisma, enqueueExactWebhookEvidence).record({ wabaId, phoneNumberId, providerMessageId: status.id, status: status.status, timestamp: status.timestamp });
  const existing = await prisma.message.findUnique({
    where: { metaMessageId: status.id, direction: MessageDirection.OUTBOUND },
    select: {
      id: true,
      status: true,
      campaignId: true,
      deliveredAt: true,
      readAt: true,
      campaign: { select: { tenantId: true, type: true, description: true } },
      conversation: {
        select: {
          id: true,
          tenantId: true,
          contactId: true,
          tenant: { select: { wabaId: true, wabaPhoneNumber: true } },
          wabaNumber: { select: { id: true, wabaId: true, phoneNumberId: true } },
        },
      },
    },
  });
  if (!existing) {
    // Exact sends persist acceptance before their Inbox follow-up. Preserve
    // signed status correlation even if that optional local recording failed.
    const correlation = wabaId && phoneNumberId ? await exactUnrecordedStatusCorrelation(wabaId, phoneNumberId, status.id).catch(() => null) : null;
    if (correlation) {
      void emitWebhookEvent(correlation.tenantId, "MESSAGE_STATUS", { providerMessageId: status.id, status: incoming,
        at: new Date(Number(status.timestamp) * 1000 || Date.now()).toISOString(), exactCorrelation: correlation.exactCorrelation });
      return;
    }
    if (incoming !== MessageStatus.FAILED) return;
    const notification = await prisma.whatsAppNotificationDelivery.findUnique({
      where: { metaMessageId: status.id },
      select: { id: true, tenantId: true },
    });
    if (!notification) return;
    const platformSender = await getPlatformReviewRequestConfig();
    if (!matchesDeliverySender(platformSender, wabaId, phoneNumberId)) return;
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: notification.id },
      data: {
        status: "FAILED",
        failureReason: metaFailureReason(status.errors),
      },
    });
    await releasePaidNotification(
      notification.tenantId,
      notification.id,
      "Paid WhatsApp notification credit returned: Meta delivery failed",
    );
    return;
  }

  const { tenant, wabaNumber } = existing.conversation;
  const primary = { wabaId: tenant.wabaId, phoneNumberId: tenant.wabaPhoneNumber };
  const isReview = existing.campaign?.type === "REVIEW_REQUEST";
  const boundReviewSender = isReview && existing.campaign
    ? readReviewSenderBinding(existing.campaign.description) : null;
  const sender = boundReviewSender ?? (existing.campaign ? primary : wabaNumber ?? primary);
  if (!matchesDeliverySender(sender, wabaId, phoneNumberId)) {
    if (!isReview || boundReviewSender) return;
    const platformSender = await getPlatformReviewRequestConfig();
    if (!matchesDeliverySender(platformSender, wabaId, phoneNumberId)) return;
  }

  const next = resolveDeliveryStatus(existing.status as MessageStatus, incoming);
  if (next === existing.status) {
    // Refund is ledger-idempotent. Re-run it on a repeated FAILED callback
    // so a process crash after persisting FAILED but before compensating can
    // self-heal when Meta retries the webhook.
    if (next === MessageStatus.FAILED) {
      if (isConfirmedUnreachableRecipient(status.errors)) {
        await prisma.contact.updateMany({
          where: { id: existing.conversation.contactId, whatsappReachable: true },
          data: {
            whatsappReachable: false,
            whatsappUnreachableAt: new Date(),
            whatsappUnreachableReason: metaFailureReason(status.errors),
          },
        });
      }
      if (!boundReviewSender) await compensateFailedMessage(existing.campaign?.tenantId ?? existing.conversation.tenantId, status.id, {
        reason: existing.campaign?.type === "REVIEW_REQUEST"
          ? "Ask for Reviews credit return: Meta delivery failed"
          : undefined,
        referenceType: existing.campaign?.type === "REVIEW_REQUEST"
          ? "ReviewMessageCompensation"
          : undefined,
      });
    }
    return;
  }
  const timestamp = new Date(Number(status.timestamp) * 1000);
  const eventAt = Number.isFinite(timestamp.getTime()) ? timestamp : new Date();
  const wasDelivered = existing.status === MessageStatus.DELIVERED || existing.status === MessageStatus.READ;
  const wasRead = existing.status === MessageStatus.READ;

  // Compare-and-swap on the status observed above. Meta may deliver SENT,
  // DELIVERED and READ concurrently or out of order; without this guard a
  // slower DELIVERED write could overwrite a newer READ state and double
  // increment campaign counters/refunds.
  const transitioned = await prisma.$transaction(async (tx) => {
    const updated = await tx.message.updateMany({
      where: { id: existing.id, status: existing.status },
      data: {
        status: next,
        deliveredAt: (next === MessageStatus.DELIVERED || next === MessageStatus.READ) && !existing.deliveredAt ? eventAt : undefined,
        readAt: next === MessageStatus.READ && !existing.readAt ? eventAt : undefined,
        failureReason: next === MessageStatus.FAILED ? metaFailureReason(status.errors) : undefined,
      },
    });
    if (updated.count === 0) return false;
    if (existing.campaignId) {
      const campaignData: {
        deliveredCount?: { increment: number };
        readCount?: { increment: number };
        failedCount?: { increment: number };
      } = {};
      if ((next === MessageStatus.DELIVERED || next === MessageStatus.READ) && !wasDelivered) campaignData.deliveredCount = { increment: 1 };
      if (next === MessageStatus.READ && !wasRead) campaignData.readCount = { increment: 1 };
      if (next === MessageStatus.FAILED) campaignData.failedCount = { increment: 1 };
      if (Object.keys(campaignData).length > 0) {
        await tx.campaign.update({ where: { id: existing.campaignId }, data: campaignData });
      }
    }
    if (next === MessageStatus.FAILED && isConfirmedUnreachableRecipient(status.errors)) {
      await tx.contact.updateMany({
        where: { id: existing.conversation.contactId, whatsappReachable: true },
        data: {
          whatsappReachable: false,
          whatsappUnreachableAt: eventAt,
          whatsappUnreachableReason: metaFailureReason(status.errors),
        },
      });
    }
    return true;
  });
  // Re-evaluate a lost compare-and-swap. A concurrent lower receipt may have
  // won first, in which case this higher receipt still needs to be applied.
  if (!transitioned) {
    if (attempt >= 3) throw new Error("Concurrent WhatsApp delivery status could not be saved.");
    return processDeliveryStatus(status, wabaId, phoneNumberId, attempt + 1, exactMetaVerified);
  }

  if (existing.campaignId && next === MessageStatus.FAILED && isMarketingLimitFailure(status.errors)) {
    await scheduleLimitRetry(existing.campaignId).catch((error) => console.warn("[campaign] retry could not be planned", error));
  }

  emitToConversation(existing.conversation.tenantId, existing.conversation.id, "message:status", {
    conversationId: existing.conversation.id,
    messageId: existing.id,
    status: next,
  });
  const exactCorrelation = (exactMetaVerified ? await exactTemplateWebhookCorrelation(prisma, { tenantId: existing.conversation.tenantId, numberId: existing.conversation.wabaNumber?.id ?? null, providerMessageId: status.id, messageId: existing.id }) : null)
    ?? (wabaId && phoneNumberId ? await exactEventCorrelation({ tenantId: existing.conversation.tenantId,
      wabaId, phoneNumberId, relatedProviderMessageId: status.id }).catch(() => null) : null);
  void emitWebhookEvent(existing.conversation.tenantId, "MESSAGE_STATUS", {
    messageId: existing.id,
    conversationId: existing.conversation.id,
    providerMessageId: status.id,
    status: next,
    at: new Date(Number(status.timestamp) * 1000 || Date.now()).toISOString(),
    ...(exactCorrelation ? { exactCorrelation } : {}),
    ...(status.errors?.[0] ? { error: { code: status.errors[0].code ?? null, title: status.errors[0].title ?? null } } : {}),
  });

  if (next === MessageStatus.FAILED && !boundReviewSender) {
    await compensateFailedMessage(existing.campaign?.tenantId ?? existing.conversation.tenantId, status.id, {
      reason: existing.campaign?.type === "REVIEW_REQUEST"
        ? "Ask for Reviews credit return: Meta delivery failed"
        : undefined,
      referenceType: existing.campaign?.type === "REVIEW_REQUEST"
        ? "ReviewMessageCompensation"
        : undefined,
    });
  }
}

// ----------------------------------------------------------------------------
// PUBLIC: Meta webhook verification (GET) + delivery (POST)
// Mounted before auth middleware in index.ts via a separate path.
// ----------------------------------------------------------------------------

export const webhookRouter = Router();

webhookRouter.get("/", async (req: Request, res: Response) => {
  const expected = await getMetaWebhookVerifyToken();
  const mode = req.query["hub.mode"] as string | undefined;
  const token = req.query["hub.verify_token"] as string | undefined;
  const challenge = req.query["hub.challenge"] as string | undefined;
  if (expected && mode === "subscribe" && token === expected && challenge) {
    res.status(200).send(challenge);
  } else {
    res.status(403).send("Forbidden");
  }
});

webhookRouter.post("/", async (req: Request, res: Response) => {
  // Meta signs the raw JSON body with our app secret. Reject any payload that
  // doesn't match — Meta retries on 4xx, so legitimate retries with a stale
  // secret will recover after rotation. Spoofed payloads die here.
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const sig = req.headers["x-hub-signature-256"] as string | undefined;
  const credentials = await getMetaAppCredentials();
  const configuredSecret = credentials.appSecret ?? undefined;
  // Exact correlation never inherits the legacy development signature bypass.
  const exactMetaVerified = verifyMetaSignature(rawBody, sig, { secret: configuredSecret, nodeEnv: "production" });
  if (!verifyMetaSignature(rawBody, sig, { secret: configuredSecret })) {
    console.warn("[whatsapp:webhook] signature mismatch — rejecting");
    res.status(403).send("Forbidden");
    return;
  }

  const body = req.body as MetaWebhookBody;
  const accountUpdates = (body?.entry ?? []).flatMap(entry => (entry.changes ?? [])
    .filter(change => change.field === "account_update")
    .map(change => ({ entryId: entry.id, timestamp: entry.time, value: change.value, appId: credentials.appId })));
  const appChanges = body?.object === "whatsapp_business_account"
    ? (body.entry ?? []).flatMap(entry => (entry.changes ?? []).filter(change => BUSINESS_APP_FIELDS.has(change.field)))
    : [];
  // Lifecycle facts and imported chats never inherit the unsigned development-message bypass.
  if ((accountUpdates.length || appChanges.length) && !verifyMetaSignature(rawBody, sig, { secret: configuredSecret, nodeEnv: "production" })) {
    res.status(403).send("Forbidden"); return;
  }
  try {
    if (body?.object === "whatsapp_business_account") {
      for (const update of accountUpdates) await ingestWhatsAppAccountUpdate(update);
    }
  } catch {
    // Meta retries a failed durable write; never log account payloads or secrets.
    res.status(503).send("Temporarily unavailable"); return;
  }
  // Calls never inherit the development bypass used by legacy message fixtures.
  const callChanges = (body?.entry ?? []).flatMap(entry => (entry.changes ?? []).filter(change => change.field === "calls").map(change => ({ wabaId: entry.id, value: change.value })));
  if (whatsAppCallingEnabled() && callChanges.length && !validCallingSignature(rawBody, sig, configuredSecret ?? process.env.META_APP_SECRET)) {
    res.status(403).send("Forbidden"); return;
  }
  const persistedCalls = [];
  try {
    // Persist the complete batch before ACK. A failed write causes Meta to retry.
    for (const change of callChanges) persistedCalls.push(...await ingestWhatsAppCalls(change.wabaId, change.value));
  } catch {
    // Deliberately avoid logging provider payloads/SDP or database error details.
    res.status(503).send("Temporarily unavailable"); return;
  }
  try {
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== "messages") continue;
        const phoneNumberId = change.value?.metadata?.phone_number_id;
        if (!phoneNumberId) continue;
        for (const status of change.value.statuses ?? []) {
          if (typeof status.biz_opaque_callback_data !== "string" ||
              (status.status !== "delivered" && status.status !== "read")) continue;
          const eventAt = new Date(Number(status.timestamp) * 1000);
          await confirmTemplateDeliveryFee({
            wabaId: entry.id,
            phoneNumberId,
            metaMessageId: status.id,
            callbackData: status.biz_opaque_callback_data,
            status: status.status,
            eventAt: Number.isFinite(eventAt.getTime()) ? eventAt : new Date(),
          });
        }
        for (const status of change.value.statuses ?? []) {
          await processDeliveryStatus(status, entry.id, phoneNumberId, 0, exactMetaVerified);
        }
      }
    }
  } catch (error) {
    console.error("[whatsapp:webhook] delivery status processing failed", error);
    res.status(503).send("Temporarily unavailable");
    return;
  }

  // Numbers that stay in the WhatsApp Business app: phone contacts, past chats
  // and messages typed on the phone. Saved before the reply, like messages.
  try {
    const appFollowUps: Array<() => Promise<void>> = [];
    for (const change of appChanges) appFollowUps.push(...await ingestBusinessAppChange(change.field, change.value));
    if (appFollowUps.length) res.once("finish", () => { void runBusinessAppFollowUps(appFollowUps); });
  } catch {
    // Never log chats or phone numbers.
    console.error("[whatsapp:webhook] business app sync failed");
    res.status(503).send("Temporarily unavailable");
    return;
  }

  const formNotifications: Array<() => Promise<void>> = [];
  const inboundFollowUps: Array<() => Promise<void>> = [];
  try {
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== "messages") continue;
        const phoneNumberId = change.value?.metadata?.phone_number_id;
        if (!phoneNumberId) continue;
        const formReplies = change.value.messages?.flatMap((message) => {
          const responseJson = message.interactive?.type === "nfm_reply" && message.interactive.nfm_reply?.response_json;
          return typeof responseJson === "string" && responseJson ? [{ sender: message.from, senderUserId: message.from_user_id, responseJson }] : [];
        });
        if (!formReplies?.length) continue;
        const inbound = await resolveInboundNumber(phoneNumberId);
        if (!inbound) continue;
        for (const reply of formReplies) {
          // A persisted Inbox message does not prove that its form answers
          // were committed. Check every signed form callback, even on replay.
          const notify = await persistFormSubmission({
            ...reply, tenantId: inbound.tenantId, receivingPhoneNumberId: phoneNumberId,
          });
          if (notify) formNotifications.push(notify);
        }
      }
    }
  } catch (error) {
    console.error("[whatsapp:webhook] form persistence failed");
    // Ordinary Inbox persistence remains independent of a retryable form write.
    res.status(503).send("Temporarily unavailable");
  }

  try {
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        // Template approval/rejection updates are WABA-level (no phone number).
        // Resolve the tenant by the WABA id (entry.id) and sync the local row.
        if (change.field === "message_template_status_update") {
          const v = change.value;
          const metaId = v.message_template_id != null ? String(v.message_template_id) : null;
          const tmplTenant = await prisma.tenant.findFirst({ where: { wabaId: entry.id } });
          const platformReview = await getPlatformReviewRequestConfig();
          const platformWabaEvent = platformReview.wabaId === entry.id;
          if (tmplTenant || (platformWabaEvent && platformReview.templateIds.length > 0)) {
            const tmpl = await prisma.whatsAppTemplate.findFirst({
              where: {
                ...(tmplTenant ? { tenantId: tmplTenant.id } : {}),
                ...(platformWabaEvent && platformReview.templateIds.length
                  ? { id: { in: platformReview.templateIds } }
                  : {}),
                ...(metaId
                  ? { metaTemplateId: metaId }
                  : { name: v.message_template_name ?? "__none__" }),
              },
            });
            if (tmpl) {
              await prisma.whatsAppTemplate.update({
                where: { id: tmpl.id },
                data: {
                  status: mapMetaTemplateStatus(v.event) as TemplateStatus,
                  approvalReason: v.reason ?? null,
                },
              });
            }
          }
          continue;
        }

        if (change.field !== "messages") continue;
        const messages = change.value.messages;
        if (!messages?.length) continue;
        const phoneNumberId = change.value?.metadata?.phone_number_id;
        if (!phoneNumberId) {
          console.warn("[whatsapp:webhook] signed inbound skipped", { reason: "missing_receiving_number", count: messages.length });
          continue;
        }

        // Resolve the owning tenant and primary or additional number for inbound messages.
        const inbound = await resolveInboundNumber(phoneNumberId);
        if (!inbound) {
          console.warn("[whatsapp:webhook] signed inbound skipped", { reason: "unknown_receiving_number", count: messages.length });
          continue;
        }
        const tenant = await prisma.tenant.findUnique({
          where: { id: inbound.tenantId },
        });
        if (!tenant) {
          console.warn("[whatsapp:webhook] signed inbound skipped", { reason: "workspace_unavailable", count: messages.length });
          continue;
        }
        const inboundWabaNumberId = inbound.wabaNumberId || null;

        // Inbound messages
        for (const msg of messages) {
          // Phone number, business-scoped user ID, or both (ADR-129).
          const sender = readWhatsAppSender(msg, change.value.contacts);
          if (!sender) {
            console.warn("[whatsapp:webhook] signed inbound unsupported sender", { reason: "missing_or_invalid_sender_phone", count: 1 });
            throw new Error("Unsupported inbound sender identity");
          }
          // Idempotency: Meta retries any 5xx for up to 7 days. If we've
          // already persisted this provider message id, skip every downstream
          // side-effect (contact upsert is OK to repeat, but outbound webhook
          // emit, flow trigger, opt-out handling, and auto-score must not
          // double-fire).
          if (await hasProcessedMetaMessage(msg.id)) {
            continue;
          }

          await applyUserIdChange(tenant.id, msg);
          // CTWA attribution (Phase 2b): a `referral` object means this
          // message arrived via a Click-to-WhatsApp ad / FB post. New
          // contacts get source=CTWA so Segments can target ad-sourced
          // leads; the referral details land on the conversation below.
          const referral = msg.referral;
          const { contact, existed: contactExisted } = await resolveWhatsAppContact(tenant.id, sender, referral ? "CTWA" : "WHATSAPP");

          // Referral details are stamped once — the first CTWA touch wins
          // (standard first-touch attribution), so an ongoing conversation
          // isn't re-attributed when the user clicks a second ad.
          const referralCreate = referral
            ? {
                ctwaClid: referral.ctwa_clid ?? null,
                adSourceId: referral.source_id ?? null,
                adSourceType: referral.source_type ?? null,
                adSourceUrl: referral.source_url ?? null,
                adHeadline: referral.headline ?? null,
              }
            : {};

          const inboundThread = await findOrCreateInboundWhatsAppConversation({
            tenantId: tenant.id,
            contactId: contact.id,
            phoneNumberId,
            wabaNumberId: inboundWabaNumberId,
            metaMessageId: msg.id,
            timestamp: msg.timestamp,
            referral: referralCreate,
          });
          if (!inboundThread) {
            console.warn("[whatsapp:webhook] signed inbound skipped", { reason: "thread_unavailable_or_duplicate", count: 1 });
            continue;
          }
          const { conversation, existingConvo, now } = inboundThread;
          const assignedAgentId = conversation.agentId;

          // Interactive replies (tapped reply-buttons / list rows) and legacy
          // template buttons are surfaced to the flow engine as their payload
          // id so SWITCH/CONDITION can branch on the user's selection.
          const { flowReplyText, inboundBody } = extractInboundReply(msg);
          // Location / contacts / reaction carry their payload inline: turn them
          // into meaningful content (📍 maps link, 👤 contact, reaction) instead
          // of the bare "[location]" placeholder. Falls back to inboundBody.
          const inboundContent = describeInbound(msg) ?? inboundBody;
          // If this inbound quotes one of our messages, resolve the quoted
          // provider id back to our local Message so the thread can render the
          // reply relationship. Scope the lookup to THIS conversation:
          // metaMessageId is globally unique, so an unscoped lookup could link
          // replyTo to another conversation's / tenant's message (which the
          // thread include would then dereference). An unknown/foreign id — or
          // one from an earlier, now-closed conversation with this contact —
          // simply leaves replyTo null (best-effort quote).
          let replyToId: string | null = null;
          const quotedProviderId = msg.context?.id;
          if (quotedProviderId) {
            const quoted = await prisma.message.findFirst({
              where: { metaMessageId: quotedProviderId, conversationId: conversation.id },
              select: { id: true },
            });
            replyToId = quoted?.id ?? null;
          }
          const exactInboundAt = exactMetaVerified ? metaExactEventTime(msg.timestamp) : null;
          const exactCorrelation = exactInboundAt ? await exactTemplateReplyCorrelation(prisma, { tenantId: tenant.id, numberId: inboundWabaNumberId, conversationId: conversation.id, inboundAt: exactInboundAt, quotedProviderMessageId: quotedProviderId }) : null;
          const isOptOut = isOptOutKeyword(msg.text?.body);
          const inboundMessage = await createInboundMessageOnce({
            conversationId: conversation.id,
            content: inboundContent,
            // Persist Meta's provider id so the @unique index dedupes
            // any future replay of this exact message.
            metaMessageId: msg.id ?? null,
            replyToId,
            whatsappScope: { tenantId: tenant.id, contactId: contact.id, phoneNumberId },
            // Persist an unsubscribe before starting customer-facing automation.
            optOut: isOptOut ? { tenantId: tenant.id, contactId: contact.id } : undefined,
            optInSource: isOptOut ? undefined : detectInboundOptIn(msg.text?.body)?.source ?? "inbound_message",
            exactBridge: exactCorrelation && exactInboundAt ? { ...exactCorrelation, occurredAt: exactInboundAt, recipientE164: `+${msg.from}` } : undefined,
          });
          if (!inboundMessage) {
            console.warn("[whatsapp:webhook] signed inbound skipped", { reason: "message_unavailable_or_duplicate", count: 1 });
            continue;
          }
          // Commit the complete inbound batch before acknowledging it. Provider
          // calls and customer automation must never delay this durable boundary.
          inboundFollowUps.push(async () => {
            if (inboundWabaNumberId && msg.id) {
              void sendReadReceiptOnArrival({
                tenantId: tenant.id, numberId: inboundWabaNumberId, phoneNumberId, providerMessageId: msg.id,
              }).catch(() => { /* Receiving messages remains available during Meta outages. */ });
            }
            // A cart sent from the catalog becomes an order (once per message, ADR-074).
            const cart = extractInboundCart(msg);
            if (cart && msg.id) {
              void import("../services/order.service")
                .then(({ createOrderFromCart }) => createOrderFromCart({ tenantId: tenant.id, contactId: contact.id, messageId: msg.id!, cart }))
                .catch((error) => console.warn("[whatsapp-cart] order not created", error instanceof Error ? error.message : error));
            }
            // Consent changes commit above in message order. Only notification
            // and automation are deferred, so START cannot overwrite a later STOP.
            if (isOptOut) {
              void emitWebhookEvent(tenant.id, "CONTACT_OPTED_OUT", { contactId: contact.id, source: "keyword" });
            } else if (inboundMessage.inboundOptIn) {
              await notifyInboundOptIn({ tenantId: tenant.id, contactId: contact.id, consent: inboundMessage.inboundOptIn })
                .catch(() => console.warn("[whatsapp:webhook] consent follow-up failed"));
            }

            // Inbound media (image/video/audio/document/sticker): the message
            // carries only a Meta media id. Fetch the bytes + store them, then
            // patch mediaUrl/mediaType onto the row — fire-and-forget so the 200
            // (already sent) and the thread aren't held on Meta's media API.
            const inboundMedia = extractInboundMedia(msg);
            if (inboundMedia) {
              void (async () => {
                let accessToken: string | null = null;
                if (inboundWabaNumberId) {
                  const identity = await resolveSendIdentity(tenant.id, inboundWabaNumberId);
                  if (identity?.phoneNumberId === phoneNumberId) accessToken = identity.accessToken;
                } else if (tenant.wabaPhoneNumber === phoneNumberId) {
                  accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
                }
                if (!accessToken) return;

                const stored = await downloadWhatsAppMedia({
                  mediaId: inboundMedia.mediaId,
                  phoneNumberId,
                  tenantId: tenant.id,
                  accessToken,
                });
                await prisma.message.update({
                  where: { id: inboundMessage.id, conversationId: conversation.id },
                  data: {
                    mediaUrl: stored.mediaUrl,
                    mediaType: inboundMedia.kind === "sticker" ? "image" : inboundMedia.kind,
                  },
                });
                emitToConversation(tenant.id, conversation.id, "conversation:updated", {
                  conversationId: conversation.id,
                });
              })().catch((error) =>
                console.warn("[whatsapp:inbound-media]", (error as Error).message),
              );
            }

            const realtimePayload = {
              conversationId: conversation.id,
              contactId: contact.id,
              messageId: inboundMessage.id,
              phoneNumber: contact.phoneNumber,
              ...(contact.whatsappUserId ? { whatsappUserId: contact.whatsappUserId, whatsappUsername: contact.whatsappUsername } : {}),
              content: inboundBody,
              createdAt: inboundMessage.createdAt.toISOString(),
            };
            // Inbox updates go to the same audience as direct conversation reads.
            emitToConversation(
              tenant.id,
              conversation.id,
              "message:received",
              realtimePayload,
            );
            emitToConversation(tenant.id, conversation.id, "conversation:updated", {
              conversationId: conversation.id,
              lastMessageAt: now.toISOString(),
              lastInboundAt: conversation.lastInboundAt?.toISOString() ?? null,
              agentId: assignedAgentId,
            });

            if (!contactExisted) {
              void enqueueBusinessWhatsAppAlert({
                tenantId: tenant.id,
                eventType: "NEW_CUSTOMER",
                referenceId: contact.id,
                details: "A new customer messaged your WhatsApp inbox.",
              });
            }
            void notifyTenantInboundReply({
              tenantId: tenant.id,
              conversationId: conversation.id,
              messageId: inboundMessage.id,
              contactName: contact.name || contact.phoneNumber,
              content: inboundBody,
            }).catch((error) =>
              console.warn("[whatsapp-notification] inbound alert failed", error),
            );

            // Emit MESSAGE_RECEIVED to subscribed webhooks (fire-and-forget).
            // Only an explicit signed Meta reply context can bind an inbound
            // reply to a business intent. Never guess the latest by phone.
            if (exactCorrelation && msg.id) {
              void createExactInboundEvidenceService(prisma, enqueueExactWebhookEvidence).replayBatch(1, { tenantId: tenant.id, numberId: exactCorrelation.numberId, providerMessageId: msg.id }).catch(() => undefined);
            } else {
              const replyCorrelation = quotedProviderId ? await exactEventCorrelation({ tenantId: tenant.id, wabaId: entry.id,
                phoneNumberId, relatedProviderMessageId: quotedProviderId, conversationId: conversation.id, phoneNumber: contact.phoneNumber }).catch(() => null) : null;
              void emitWebhookEvent(tenant.id, "MESSAGE_RECEIVED", { ...realtimePayload, providerMessageId: msg.id,
                ...(replyCorrelation ? { exactCorrelation: replyCorrelation } : {}) });
            }

            // Run tenant automation rules (Settings → Automation). Fire-and-forget
            // and fully error-swallowed so a misconfigured rule can never break
            // the inbound path. A brand-new conversation also fires
            // CONVERSATION_CREATED before MESSAGE_CREATED.
            if (!isOptOut && !contact.optedOut) {
              void fireAutomation({
                tenantId: tenant.id,
                conversationId: conversation.id,
                events: existingConvo
                  ? ["MESSAGE_CREATED"]
                  : ["CONVERSATION_CREATED", "MESSAGE_CREATED"],
                context: {
                  body: inboundBody,
                  channel: "whatsapp",
                  contactName: contact.name ?? "",
                  contactPhone: contact.phoneNumber,
                },
              });
            }

            // A notification preview follows the same assignment boundary as the inbox.
            void sendToConversationViewers(tenant.id, conversation.id, {
              title: contact.name || contact.phoneNumber,
              body: inboundBody.length > 140
                ? `${inboundBody.slice(0, 140)}…`
                : inboundBody,
              data: {
                type: "message",
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: inboundMessage.id,
              },
            }).catch((error) => console.warn("[push] inbound notification failed", error));

            // NPS capture (Phase C): if this contact was asked an NPS score
            // and this message is a 0–10, record it. Best-effort and
            // fire-and-forget — a survey hiccup never blocks the webhook.
            void captureNpsReply({
              tenantId: tenant.id,
              contactId: contact.id,
              text: inboundBody,
            }).catch(() => undefined);

            // Form submissions have their own event. A first media message can
            // trigger a flow without resuming one that is waiting for text.
            const listId = msg.type === "interactive" ? msg.interactive?.list_reply?.id : undefined;
            // A list row answers a waiting menu the same way a reply button does.
            const buttonId = msg.type === "interactive" && (msg.interactive?.button_reply?.id ??
              (typeof listId === "string" && isPromptButtonId(listId) ? listId : undefined));
            const reply: ButtonReply | undefined = typeof buttonId === "string" && buttonId
              ? { kind: "button", buttonId }
              : msg.type === "text" && typeof msg.text?.body === "string"
                ? { kind: "text", text: msg.text.body }
                : undefined;
            const replyText = reply?.kind === "button" ? reply.buttonId : flowReplyText;
            // A shared pin can answer a waiting "Ask for location" step. It never starts other bots.
            const sharedLocation = msg.type === "location" ? extractInboundLocation(msg) ?? undefined : undefined;
            if ((replyText || inboundMessage.isFirstMessage || sharedLocation) && !msg.interactive?.nfm_reply && !msg.interactive?.call_permission_reply && !isOptOut && !contact.optedOut) {
              const freshContact = await prisma.contact.findFirst({
                where: { id: contact.id, tenantId: tenant.id },
                select: { optedOut: true },
              });
              if (freshContact && !freshContact.optedOut) {
                const timestamp = Number(msg.timestamp);
                const providerInboundAt = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp * 1000) : null;
                const inboundAt = providerInboundAt && Number.isFinite(providerInboundAt.getTime()) ? providerInboundAt : inboundMessage.createdAt;
                void (async () => {
                  // "Already paid" on payment reminders (ADR-090) comes before chatbots.
                  if (replyText) {
                    const isButton = msg.type === "button" || (msg.type === "interactive" && Boolean(msg.interactive?.button_reply));
                    const button = isButton && typeof quotedProviderId === "string" && quotedProviderId
                      ? { senderPhoneNumberId: phoneNumberId, providerMessageId: quotedProviderId, labels: [replyText, inboundBody] }
                      : undefined;
                    if (await handlePaymentClaimInbound({
                      tenantId: tenant.id,
                      contactId: contact.id,
                      conversationId: conversation.id,
                      button,
                      typedText: msg.type === "text" ? msg.text?.body : null,
                      // Meta sends whole seconds. A prompt opened in the same
                      // second is eligible for the customer's reply.
                      inboundAt: providerInboundAt && Number.isFinite(providerInboundAt.getTime())
                        ? new Date(inboundAt.getTime() + 999) : inboundAt,
                    })) return;
                  }
                  if ((replyText || sharedLocation) && await resumeWaitingFlowRuns({
                    tenantId: tenant.id,
                    contactId: contact.id,
                    conversationId: conversation.id,
                    inboundText: replyText ?? "",
                    reply,
                    location: sharedLocation,
                    inboundAt,
                  })) return;
                  if (!replyText && !inboundMessage.isFirstMessage) return;
                  await dispatchInboundMessageFlows({
                    tenantId: tenant.id,
                    contactId: contact.id,
                    conversationId: conversation.id,
                    text: replyText ?? "",
                    label: replyText ? inboundBody : undefined,
                    firstMessage: inboundMessage.isFirstMessage,
                    inboundAt: inboundMessage.createdAt,
                    adReferral: referral && (referral.source_type === "ad" || referral.ctwa_clid)
                      ? { adId: referral.source_id ?? null, headline: referral.headline ?? null }
                      : undefined,
                  });
                })();
              }
            }

            // Auto-score on first-ever inbound from a brand-new contact.
            // Skips silently if Anthropic key isn't set — never blocks webhook.
            const isFirstInbound = !contactExisted;
            if (isFirstInbound) {
              void (async () => {
                try {
                  const ageDays = Math.floor(
                    (Date.now() - contact.createdAt.getTime()) / 86_400_000,
                  );
                  const result = await scoreLead(tenant.id, {
                    contactName: contact.name,
                    tags: contact.tags,
                    customFields: {},
                    daysSinceCreated: ageDays,
                    daysSinceLastInteraction: 0,
                    inboundMessages: 1,
                    outboundMessages: 0,
                    openLeadsCount: 0,
                    leadTitles: [],
                  });
                  await prisma.contact.update({
                    where: { id: contact.id },
                    data: {
                      aiScore: Math.max(0, Math.min(1, result.probability)),
                    },
                  });
                } catch (err) {
                  // Don't surface — the AI key may not be configured.
                  console.warn(
                    "[whatsapp:auto-score] skipped:",
                    (err as Error).message,
                  );
                }
              })();
            }
          });
        }

      }
    }
    if (!res.headersSent) res.status(200).send("EVENT_RECEIVED");
  } catch {
    // Do not expose provider payloads, contact data or database diagnostics.
    // A transient persistence failure must be retried by Meta, never ACKed.
    console.error("[whatsapp:webhook] inbound persistence failed");
    if (!res.headersSent) res.status(503).send("Temporarily unavailable");
  } finally {
    // Also run follow-ups for messages committed before a later batch item
    // failed. Provider-id dedupe prevents another invocation on Meta's retry.
    void (async () => {
      for (const followUp of inboundFollowUps) {
        try { await followUp(); }
        catch { console.warn("[whatsapp:webhook] inbound follow-up failed"); }
      }
    })();
    for (const call of persistedCalls) {
      void refreshCallViewers(call).catch(() => console.warn("[whatsapp:webhook] call view refresh failed"));
    }
    // Let the Inbox record the inbound timestamp before a chatbot replies.
    // A later form failure does not suppress follow-up for a committed form.
    for (const notify of formNotifications) {
      void notify().catch((error) => console.warn("[whatsapp:form-reply] follow-up failed", error));
    }
  }
});

// ----------------------------------------------------------------------------
// AUTHENTICATED: send text / template message
// ----------------------------------------------------------------------------

router.use(requireAuth, requireTenantScope);
router.use(requireAvailableChannel("WHATSAPP", true));

const sendTextSchema = z.object({
  contactId: z.string().cuid(),
  body: z.string().min(1).max(4096),
});

const sendTemplateSchema = z.object({
  contactId: z.string().cuid(),
  templateName: z.string().min(1).max(100),
  languageCode: z.string().min(2).max(10).default("en_US"),
  bodyParams: z.array(z.string()).max(20).optional(),
});

const configSchema = z.object({
  wabaId: z.string().trim().max(120).nullable().optional(),
  phoneNumberId: z.string().trim().max(120).nullable().optional(),
  accessToken: z.string().trim().min(10).max(5000).nullable().optional(),
  clearAccessToken: z.boolean().optional(),
});

const embeddedSignupSchema = z.object({
  code: z.string().min(8).max(2000),
  businessId: z.string().trim().max(120).regex(/^\d+$/).optional(),
  wabaId: z.string().trim().max(120).regex(/^\d+$/),
  // Meta leaves the phone out for a number that stays in the WhatsApp Business app.
  phoneNumberId: z.string().trim().max(120).regex(/^\d+$/).optional(),
  businessApp: z.boolean().optional(),
  redirectUri: z.string().url().optional(),
}).refine(input => input.businessApp || input.phoneNumberId, { path: ["phoneNumberId"], message: "Phone number ID is required." });

async function getTenantWabaConfig(tenantId: string) {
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
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp access token failed to decrypt.",
    );
  }
  return {
    phoneNumberId: tenant.wabaPhoneNumber,
    accessToken,
  };
}

router.get(
  "/config",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const config = await getWhatsAppConfig(req.tenantId!);
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/config",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = configSchema.parse(req.body);
      if (body.wabaId || body.phoneNumberId || body.accessToken) assertManualConnectAllowed();
      const config = await updateWhatsAppConfig(req.tenantId!, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppConfig",
        resourceId: req.tenantId!,
        newValues: {
          wabaId: body.wabaId,
          phoneNumberId: body.phoneNumberId,
          accessTokenChanged: body.accessToken !== undefined || body.clearAccessToken === true,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/config/sync",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const config = await syncWhatsAppBusinessStatus(req.tenantId!);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppQuality",
        resourceId: req.tenantId!,
        newValues: {
          qualityRating: config.qualityRating,
          messagingLimitTier: config.messagingLimitTier,
          accountStatus: config.accountStatus,
          lastSyncError: config.lastSyncError,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);

// Pull the WhatsApp Business Profile from Meta (display name, vertical,
// about) and persist on the tenant. Auto-runs at the tail of Embedded
// Signup; this route is the manual refresh path for operators.
const profileUpdateSchema = z.object({
  about: z.string().max(512).optional(),
  vertical: z.string().max(80).optional(),
});

router.patch(
  "/config/profile",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = profileUpdateSchema.parse(req.body);
      if (body.about === undefined && body.vertical === undefined) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Provide about and/or vertical to update.",
        );
      }
      const { updateWhatsAppBusinessProfile } = await import(
        "../services/metaSignup.service"
      );
      const profile = await updateWhatsAppBusinessProfile({
        tenantId: req.tenantId!,
        about: body.about,
        vertical: body.vertical,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppBusinessProfile",
        resourceId: req.tenantId!,
        newValues: { about: body.about, vertical: body.vertical },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: profile });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/config/sync-profile",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { syncWhatsAppBusinessProfile } = await import(
        "../services/metaSignup.service"
      );
      const profile = await syncWhatsAppBusinessProfile({
        tenantId: req.tenantId!,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppBusinessProfile",
        resourceId: req.tenantId!,
        newValues: {
          source: "sync-profile",
          name: profile.name,
          vertical: profile.vertical,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: profile });
    } catch (err) {
      next(err);
    }
  },
);

// Re-subscribe the WABA to our app. Recovery path for the subscribe-fail
// branch of Embedded Signup (T-004 follow-up).
router.post(
  "/config/resubscribe",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { resubscribeTenantWebhook } = await import(
        "../services/metaSignup.service"
      );
      const result = await resubscribeTenantWebhook({ tenantId: req.tenantId! });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppConfig",
        resourceId: req.tenantId!,
        newValues: { source: "resubscribe", subscribed: result.subscribed },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/embedded-signup/config",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (_req, res, next) => {
    try {
      const { getEmbeddedSignupConfig } = await import("../services/metaSignup.service");
      res.json({ success: true, data: await getEmbeddedSignupConfig() });
    } catch (error) {
      next(error);
    }
  },
);

function embeddedSignupHandler(mode: "connect" | "reconnect") {
  return async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = embeddedSignupSchema.parse(req.body);
      const { completeEmbeddedSignup } = await import(
        "../services/metaSignup.service"
      );
      const result = await completeEmbeddedSignup({
        tenantId: req.tenantId!,
        input: body,
        mode,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppConfig",
        resourceId: req.tenantId!,
        // Never log the raw token — only the masked preview.
        newValues: {
          source: mode === "reconnect" ? "embedded-signup-reconnect" : "embedded-signup",
          metaBusinessId: result.metaBusinessId,
          wabaId: result.wabaId,
          phoneNumberId: result.phoneNumberId,
          accessTokenPreview: result.accessTokenPreview,
          webhookSubscribed: result.webhookSubscribed,
          onBusinessApp: result.onBusinessApp,
          registration: result.registration,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}

router.post(
  "/embedded-signup",
  requirePermission(Permissions.WABA_CONFIGURE),
  embeddedSignupHandler("connect"),
);

router.post(
  "/embedded-signup/reconnect",
  requirePermission(Permissions.WABA_CONFIGURE),
  embeddedSignupHandler("reconnect"),
);

router.post(["/numbers/embedded-signup", "/numbers/:id/embedded-signup"], requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const input = embeddedSignupSchema.parse(req.body);
    const { completeSecondaryEmbeddedSignup } = await import("../services/metaSignup.service");
    const result = await completeSecondaryEmbeddedSignup({ tenantId: req.tenantId!, input, numberId: req.params.id });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: req.params.id ? "UPDATE" : "CREATE", resource: "WabaNumber", resourceId: result.id,
      newValues: { source: "embedded-signup", phoneNumberId: result.phoneNumberId, wabaId: result.wabaId, webhookSubscribed: result.webhookSubscribed, onBusinessApp: result.onBusinessApp, registration: result.registration },
      ...extractRequestMeta(req),
    });
    res.set("Cache-Control", "no-store").status(req.params.id ? 200 : 201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.post("/numbers/:id/resubscribe", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { resubscribeNumberWebhook } = await import("../services/metaSignup.service");
    const result = await resubscribeNumberWebhook(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WabaNumber", resourceId: req.params.id,
      newValues: { source: "resubscribe", subscribed: result.subscribed }, ...extractRequestMeta(req) });
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.post("/numbers/:id/business-app/import", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { type } = z.object({ type: z.enum(["contacts", "history"]) }).strict().parse(req.body);
    const data = await requestBusinessAppSync(req.tenantId!, req.params.id, type);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WabaNumber", resourceId: req.params.id,
      newValues: { source: "business-app-import", type }, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.post("/numbers/:id/register", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { pin } = z.object({ pin: z.string().regex(/^\d{6}$/).optional() }).strict().parse(req.body ?? {});
    await assertNotOnBusinessApp(req.tenantId!, { id: req.params.id });
    const { registerSecondaryWhatsAppPhone } = await import("../services/metaSignup.service");
    const data = await registerSecondaryWhatsAppPhone(req.tenantId!, req.params.id, pin);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WabaNumber", resourceId: req.params.id,
      newValues: { source: "meta-phone-registration", registered: true }, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/config/register",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const { phoneNumberId, pin } = z.object({
        phoneNumberId: z.string().max(120).regex(/^\d+$/),
        pin: z.string().length(6).regex(/^\d{6}$/).optional(),
      }).parse(req.body);
      await assertNotOnBusinessApp(req.tenantId!, { phoneNumberId });
      const { registerTenantWhatsAppPhone } = await import("../services/metaSignup.service");
      const data = await registerTenantWhatsAppPhone(req.tenantId!, phoneNumberId, pin);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppConfig",
        resourceId: req.tenantId!,
        newValues: { source: "meta-phone-registration", registered: true },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/config/meta-billing/recheck",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const { recheckTenantMetaBilling } = await import("../services/metaSignup.service");
      res.json({ success: true, data: await recheckTenantMetaBilling(req.tenantId!) });
    } catch (error) {
      next(error);
    }
  },
);

// ----------------------------------------------------------------------------
// Multi-number inbox (T-035): manage the extra WABA numbers behind the inbox.
// The tenant's primary number is mirrored here (isPrimary) and cannot be
// removed/disabled through these routes — it's owned by /config.
// ----------------------------------------------------------------------------

const addNumberSchema = z.object({
  phoneNumberId: z.string().trim().min(1).max(120),
  displayPhoneNumber: z.string().trim().max(40).nullable().optional(),
  label: z.string().trim().max(60).nullable().optional(),
  wabaId: z.string().trim().max(120).nullable().optional(),
  accessToken: z.string().trim().min(10).max(5000).nullable().optional(),
});

const updateNumberSchema = z.object({
  label: z.string().trim().max(60).nullable().optional(),
  displayPhoneNumber: z.string().trim().max(40).nullable().optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
  accessToken: z.string().trim().min(10).max(5000).nullable().optional(),
  clearAccessToken: z.boolean().optional(),
});

// ---- Per-number management: overview, business profile, chat link ----
router.get("/numbers/:id/overview", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await getNumberOverview(req.tenantId!, req.params.id) });
  } catch (error) {
    next(error);
  }
});

router.get("/numbers/:id/profile", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await getNumberProfile(req.tenantId!, req.params.id) });
  } catch (error) {
    next(error);
  }
});

const numberProfileSchema = z.object({
  about: z.string().trim().min(1).max(139).optional(),
  description: z.string().trim().max(512).optional(),
  address: z.string().trim().max(256).optional(),
  email: z.union([z.literal(""), z.string().trim().email().max(128)]).optional(),
  websites: z.array(z.string().trim().url().max(256).refine((u) => /^https?:\/\//i.test(u), "Use an http(s) link.")).max(2).optional(),
  vertical: z.enum(PROFILE_VERTICALS).optional(),
}).strict();

router.put("/numbers/:id/profile", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const body = numberProfileSchema.parse(req.body);
    const profile = await updateNumberProfile(req.tenantId!, req.params.id, body);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WabaNumberProfile", resourceId: req.params.id,
      newValues: { fields: Object.keys(body) }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: profile });
  } catch (error) {
    next(error);
  }
});

router.put("/numbers/:id/profile/photo", requirePermission(Permissions.WABA_CONFIGURE), raw({ type: ["image/jpeg", "image/png"], limit: "5mb" }), async (req: RequestWithAuth, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a JPEG or PNG image.");
    const mimeType = (req.headers["content-type"] ?? "").split(";")[0].trim();
    const data = await updateNumberPhoto(req.tenantId!, req.params.id, req.body, mimeType);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WabaNumberProfile", resourceId: req.params.id,
      newValues: { fields: ["profile_picture_handle"] }, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get("/numbers/:id/conversions-dataset", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const data = await checkNumberConversionsDataset(req.tenantId!, req.params.id);
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) { next(error); }
});

router.post("/numbers/:id/conversions-dataset", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { name } = z.object({ name: z.string().trim().min(1).max(100).refine((value) => !/[\x00-\x1f\x7f]/.test(value), "Enter a single-line dataset name.") }).strict().parse(req.body); // eslint-disable-line no-control-regex -- control characters are matched on purpose
    const { wabaId, ...data } = await createNumberConversionsDataset(req.tenantId!, req.params.id, name);
    if (data.created) {
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "WhatsAppConversionsDataset", resourceId: data.datasetIds[0],
        newValues: { wabaId, wabaNumberId: req.params.id }, ...extractRequestMeta(req),
      });
    }
    res.status(data.created ? 201 : 200).set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) { next(error); }
});

router.get("/numbers/:id/read-receipts", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const settings = await prisma.wabaNumber.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId! },
      select: { readReceiptsOnOpen: true, readReceiptsOnArrival: true, typingIndicatorEnabled: true },
    });
    if (!settings) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found.");
    res.json({ success: true, data: settings });
  } catch (error) { next(error); }
});

router.put("/numbers/:id/read-receipts", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const input = z.object({
      readReceiptsOnOpen: z.boolean(),
      readReceiptsOnArrival: z.boolean().default(false),
      typingIndicatorEnabled: z.boolean().optional(),
    }).strict().parse(req.body);
    const readReceiptsOnOpen = input.readReceiptsOnOpen && !input.readReceiptsOnArrival;
    const settings = await prisma.wabaNumber.update({
      where: { id: req.params.id, tenantId: req.tenantId! },
      data: {
        readReceiptsOnOpen,
        readReceiptsOnArrival: input.readReceiptsOnArrival,
        typingIndicatorEnabled: readReceiptsOnOpen || input.readReceiptsOnArrival ? input.typingIndicatorEnabled : false,
      },
      select: { readReceiptsOnOpen: true, readReceiptsOnArrival: true, typingIndicatorEnabled: true },
    });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE",
      resource: "WabaNumberReadReceipts", resourceId: req.params.id, newValues: settings, ...extractRequestMeta(req) });
    res.json({ success: true, data: settings });
  } catch (error) {
    next(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025"
      ? new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found.")
      : error);
  }
});

router.post("/numbers/:id/deregister", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating) {
      throw new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "WhatsApp numbers cannot be deregistered during impersonation.");
    }
    const { phoneNumberId } = z.object({ phoneNumberId: z.string().max(120).regex(/^\d+$/) }).strict().parse(req.body);
    await assertNotOnBusinessApp(req.tenantId!, { id: req.params.id });
    await deregisterNumberAtMeta(req.tenantId!, req.params.id, phoneNumberId);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE",
      resource: "WabaNumberDeregistration", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data: null });
  } catch (error) { next(error); }
});

router.put("/numbers/:id/display-name", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { name } = z.object({ name: z.string().trim().min(2).max(75) }).strict().parse(req.body);
    await requestNumberDisplayName(req.tenantId!, req.params.id, name);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE",
      resource: "WabaNumberDisplayName", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data: null });
  } catch (error) { next(error); }
});

router.put("/numbers/:id/two-step-pin", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { pin } = z.object({ pin: z.string().regex(/^\d{6}$/) }).strict().parse(req.body);
    await updateNumberPin(req.tenantId!, req.params.id, pin);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE",
      resource: "WabaNumberTwoStepVerification", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (error) { next(error); }
});

router.get("/numbers/:id/calling", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    await assertFreshCallingNumberScope(req,req.params.id);
    res.set("Cache-Control", "no-store").json({ success: true, data: await numberCallingSettings(req.tenantId!, req.params.id) });
  } catch (error) { next(error); }
});

router.put("/numbers/:id/calling", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    await assertFreshCallingNumberScope(req,req.params.id);
    const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
    const data = await numberCallingSettings(req.tenantId!, req.params.id, enabled);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WabaNumberCalling",
      resourceId: req.params.id, newValues: data, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.put("/numbers/:id/flows-public-key", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const { publicKey } = z.object({ publicKey: z.string().trim().min(1).max(4096) }).strict().parse(req.body);
    await uploadNumberFlowsPublicKey(req.tenantId!, req.params.id, publicKey);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE",
      resource: "WabaNumberFlowsPublicKey", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (error) { next(error); }
});

router.get("/numbers/:id/link", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    const message = typeof req.query.message === "string" ? req.query.message.slice(0, 1000) : undefined;
    res.json({ success: true, data: await getNumberLink(req.tenantId!, req.params.id, message) });
  } catch (error) {
    next(error);
  }
});

router.get("/numbers/capacity", requirePermission(Permissions.WABA_CONFIGURE), async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await getWhatsAppNumberEntitlement(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/numbers/:id/health",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const data = await checkNumberHealth(req.tenantId!, req.params.id);
      res.set("Cache-Control", "no-store").json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/numbers",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const data = await listNumbers(req.tenantId!);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/numbers",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = addNumberSchema.parse(req.body);
      assertManualConnectAllowed();
      const data = await addNumber(req.tenantId!, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "WabaNumber",
        resourceId: data.id,
        newValues: { phoneNumberId: data.phoneNumberId, label: data.label },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/numbers/:id",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateNumberSchema.parse(req.body);
      if (body.accessToken) assertManualConnectAllowed();
      const data = await updateNumber(req.tenantId!, req.params.id, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WabaNumber",
        resourceId: data.id,
        newValues: { label: data.label, status: data.status },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/numbers/:id",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await removeNumber(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "WabaNumber",
        resourceId: req.params.id,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/send-text",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = sendTextSchema.parse(req.body);
      const contact = await prisma.contact.findFirst({
        where: { id: body.contactId, tenantId: req.tenantId, optedOut: false },
      });
      if (!contact) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "Contact not found or has opted out.",
        );
      }

      await assertOpenReplyWindow(req.tenantId!, contact.id);
      await assertComplianceAllowed({
        tenantId: req.tenantId!,
        scope: ComplianceScope.REPLY,
        refId: contact.id,
        content: body.body,
        createdByUserId: req.userId,
        useAi: false,
      });
      const config = await getTenantWabaConfig(req.tenantId!);
      const billing = await resolveWhatsAppMessageBilling(req.tenantId!, config);
      await assertCanAffordMessage(req.tenantId!, billing);
      await assertCanSend(req.tenantId!, { phoneNumberId: config.phoneNumberId });
      const metaMessageId = await sendWhatsAppText({
        ...billing,
        tenantId: req.tenantId!,
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to: contact.phoneNumber.replace(/^\+/, ""),
        body: body.body,
      });
      await recordSend(req.tenantId!, { phoneNumberId: config.phoneNumberId });
      await debitMessage(req.tenantId!, metaMessageId, {
        ...billing,
        actorUserId: req.userId,
        reason: "WhatsApp send-text",
      });

      const message = await recordOutboundWhatsAppMessage({
        tenantId: req.tenantId!,
        contactId: contact.id,
        phoneNumberId: config.phoneNumberId,
        content: body.body,
        metaMessageId,
      });

      res.json({ success: true, data: { messageId: message.id, metaMessageId } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/send-template",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = sendTemplateSchema.parse(req.body);
      const contact = await prisma.contact.findFirst({
        where: { id: body.contactId, tenantId: req.tenantId, optedOut: false },
      });
      if (!contact) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "Contact not found or has opted out.",
        );
      }
      const languageCandidates = Array.from(
        new Set(
          [body.languageCode, body.languageCode.split("_")[0]].filter(Boolean),
        ),
      );
      const templates = await prisma.whatsAppTemplate.findMany({
        where: {
          tenantId: req.tenantId!,
          name: body.templateName,
          language: { in: languageCandidates },
        },
        select: { id: true, bodyText: true, language: true, headerType: true, status: true },
      });
      const exactTemplate = templates.find((template) => template.language === body.languageCode);
      const template = exactTemplate ?? templates[0];
      if (!template) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Template must exist in Nexadly before sending so Compliance Firewall can review it.",
        );
      }
      if (template.status !== TemplateStatus.APPROVED) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a template approved by Meta before sending.");
      }
      const unsupportedHeader = bodyOnlyTemplateHeaderError(template.headerType);
      if (unsupportedHeader) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, unsupportedHeader);
      await assertComplianceAllowed({
        tenantId: req.tenantId!,
        scope: ComplianceScope.TEMPLATE,
        refId: template.id,
        content: template.bodyText,
        createdByUserId: req.userId,
        useAi: false,
      });
      const config = await getTenantWabaConfig(req.tenantId!);
      const billing = await resolveWhatsAppMessageBilling(req.tenantId!, config);
      await assertCanAffordMessage(req.tenantId!, billing);
      await assertCanSend(req.tenantId!, { phoneNumberId: config.phoneNumberId });
      const metaMessageId = await sendWhatsAppTemplate({
        ...billing,
        tenantId: req.tenantId!,
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to: contact.phoneNumber.replace(/^\+/, ""),
        templateName: body.templateName,
        languageCode: body.languageCode,
        bodyParams: body.bodyParams,
        deliveryFee: exactTemplate ? { templateId: exactTemplate.id, source: "MANUAL" } : undefined,
      });
      await recordSend(req.tenantId!, { phoneNumberId: config.phoneNumberId });
      await debitMessage(req.tenantId!, metaMessageId, {
        ...billing,
        actorUserId: req.userId,
        reason: "WhatsApp send-template",
      });

      const message = await recordOutboundWhatsAppMessage({
        tenantId: req.tenantId!,
        contactId: contact.id,
        phoneNumberId: config.phoneNumberId,
        content: `[Template: ${body.templateName}]`,
        metaMessageId,
      });

      res.json({ success: true, data: { messageId: message.id, metaMessageId } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
