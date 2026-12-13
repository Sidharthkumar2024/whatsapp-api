import { randomUUID } from "node:crypto";
import { prisma, type PublicExactTemplateAttempt } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { getReplySender } from "./conversationSend.service";
import { verifyTemplateOnMeta } from "./conversationTemplate.service";
import { resolveApiNumber } from "./publicApiSend.service";
import { assertComplianceAllowed, ComplianceScope } from "./compliance.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { recordOutboundWhatsAppMessage } from "./whatsappConversation.service";
import { sendWhatsAppExactMetaTemplate } from "./whatsapp";
import { variableNumbers } from "./whatsappTemplate.service";
import { isPartnerBasicPlanTenant } from "./features.service";
import { enqueueExactWebhookEvidence } from "./webhook.service";
import { createExactDeliveryEvidenceService } from "./publicTemplateExactDelivery.service";
import { EXACT_TEMPLATE_CONTRACT, EXACT_TEMPLATE_ORIGIN, exactHash, exactTemplateContentHash, exactTemplateSendInput, type ExactTemplateEvidence, type ExactTemplateSendInput } from "./publicTemplateExact.contracts";

export type ExactApiScope = { tenantId: string; apiKeyId: string };
const replayKnownAttempt = (row: Pick<PublicExactTemplateAttempt, "tenantId" | "numberId" | "providerMessageId">) => { if (row.providerMessageId) void createExactDeliveryEvidenceService(prisma, enqueueExactWebhookEvidence).replay({ tenantId: row.tenantId, numberId: row.numberId, providerMessageId: row.providerMessageId }).catch(() => undefined); };
function denied(message: string): never { throw new ApiError(ErrorCodes.CONFLICT, 409, message); }
const validId = (value: string) => /^[A-Za-z0-9_-]{1,191}$/.test(value);
const identity = (scope: ExactApiScope, input: ExactTemplateSendInput) => ({ tenantId: scope.tenantId, numberId: input.wabaNumberId, clientEventId: input.clientEventId });
function result(row: PublicExactTemplateAttempt, duplicate: boolean) {
  return { contract: EXACT_TEMPLATE_CONTRACT, attemptId: row.id, status: row.status, duplicate, delivered: false, ...(row.providerMessageId ? { metaMessageId: row.providerMessageId } : {}), ...(row.messageId ? { messageId: row.messageId } : {}) };
}

/** Re-read the actual key, owner, active number and local exact template.
 * API middleware alone is insufficient once an external proof read has run. */
async function snapshot(scope: ExactApiScope, selection: { templateId: string; wabaNumberId: string; language: string }, verify: boolean) {
  if (![scope.tenantId, scope.apiKeyId, selection.templateId, selection.wabaNumberId].every(validId)) denied("Exact template scope is invalid.");
  const key = await prisma.apiKey.findFirst({ where: { id: scope.apiKeyId, tenantId: scope.tenantId, tenant: { status: "ACTIVE" }, user: { status: "ACTIVE", tenantId: scope.tenantId } }, select: { id: true, userId: true, keyHash: true, wabaNumberId: true, expiresAt: true } });
  if (!key || key.expiresAt && key.expiresAt <= new Date()) throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "API key is no longer authorized.");
  if (await isPartnerBasicPlanTenant(scope.tenantId)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "API access is not included in this plan.");
  const numberId = await resolveApiNumber(scope.tenantId, key.wabaNumberId, selection.wabaNumberId);
  if (!numberId || numberId !== selection.wabaNumberId) denied("Choose the exact active WhatsApp number.");
  const number = await prisma.wabaNumber.findFirst({ where: { id: numberId, tenantId: scope.tenantId, status: "ACTIVE" }, select: { id: true, phoneNumberId: true, wabaId: true, accessToken: true, isPrimary: true, tenant: { select: { wabaId: true } } } });
  const wabaId = number?.wabaId ?? (number?.isPrimary ? number.tenant.wabaId : null);
  if (!number || !wabaId || !/^\d+$/.test(wabaId) || !/^\d+$/.test(number.phoneNumberId)) denied("This number needs its own verified Meta account binding.");
  const sender = await getReplySender(scope.tenantId, numberId);
  if (sender.phoneNumberId !== number.phoneNumberId) denied("The selected number changed.");
  const template = await prisma.whatsAppTemplate.findFirst({ where: { id: selection.templateId, tenantId: scope.tenantId, language: selection.language, status: "APPROVED", category: { in: ["UTILITY", "MARKETING"] }, metaTemplateId: { not: null } }, select: { id: true, name: true, language: true, category: true, bodyText: true, headerType: true, footerText: true, buttons: true, templateType: true, metaTemplateId: true, updatedAt: true } });
  if (!template?.metaTemplateId || !/^\d+$/.test(template.metaTemplateId) || template.name.length > 100 || !/^[a-z][a-z0-9_]+$/.test(template.name) || template.bodyText.length > 1024 || !template.bodyText.trim() || ![null, "NONE"].includes(template.headerType) || template.footerText || template.templateType && template.templateType !== "CUSTOM" || template.buttons !== null && (!Array.isArray(template.buttons) || template.buttons.length)) denied("Choose an exact approved body-only utility template.");
  if (template.category !== "UTILITY" && template.category !== "MARKETING") denied("Unsupported exact template category.");
  const positions = variableNumbers(template.bodyText);
  if (positions.length > 20 || positions.some((position, index) => position !== index + 1) || /\{\{|\}\}/.test(template.bodyText.replace(/\{\{\s*[1-9]\d*\s*\}\}/g, ""))) denied("Only ordered positional body parameters are supported.");
  if (verify) {
    if (new URL(META_GRAPH_BASE).origin !== "https://graph.facebook.com") denied("Exact template checks require the official Meta origin.");
    await verifyTemplateOnMeta(wabaId, sender.accessToken, template, { bodyParamsCount: positions.length, buttons: [] }, { strictResponse: true });
  }
  const revision = exactHash([key.id, key.keyHash, key.wabaNumberId, key.expiresAt, number.id, number.phoneNumberId, wabaId, exactHash(sender.accessToken), template.id, template.updatedAt]);
  const evidenceBase: Omit<ExactTemplateEvidence, "contentSha256" | "observedAt"> = { contract: EXACT_TEMPLATE_CONTRACT, origin: EXACT_TEMPLATE_ORIGIN, providerTenantId: scope.tenantId, apiKeyId: scope.apiKeyId, numberId, templateId: template.id, metaTemplateId: template.metaTemplateId, revision, status: "APPROVED", category: template.category, name: template.name, language: template.language, headerFormat: "NONE", body: template.bodyText, footer: "", buttons: [] };
  const evidence: ExactTemplateEvidence = { ...evidenceBase, contentSha256: exactTemplateContentHash(evidenceBase), observedAt: new Date().toISOString() };
  return { key, number, sender, template, evidence, bodyParamsCount: positions.length };
}

export async function inspectPublicExactTemplate(scope: ExactApiScope, selection: { templateId: string; wabaNumberId: string; language: string }) {
  const proof = await snapshot(scope, selection, true), fresh = await snapshot(scope, selection, false);
  if (fresh.evidence.contentSha256 !== proof.evidence.contentSha256) denied("The template, number or API key changed during verification.");
  return fresh.evidence;
}

/** Single request/attempt. Never re-enter a SENDING, uncertain or accepted row;
 * the same canonical event on a rotated key is still not a fresh message. */
export async function sendPublicExactTemplate(scope: ExactApiScope, value: ExactTemplateSendInput) {
  const input = exactTemplateSendInput.parse(value), event = identity(scope, input), requestHash = exactHash([scope.apiKeyId, input]);
  await snapshot(scope, input, false);
  const previous = await prisma.publicExactTemplateAttempt.findUnique({ where: { tenantId_numberId_clientEventId: event } });
  if (previous) { if (previous.requestHash !== requestHash) denied("This event already belongs to a different exact send request."); replayKnownAttempt(previous); return result(previous, true); }
  if (+new Date(input.expiresAt) <= Date.now()) denied("The originating message intent expired.");
  const proof = await snapshot(scope, input, true);
  if (proof.evidence.revision !== input.expectedRevision || proof.evidence.contentSha256 !== input.expectedContentSha256) denied("Exact template evidence changed. Verify it again before a new event.");
  if (input.bodyParams.length !== proof.bodyParamsCount) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Provide one value per approved template body parameter.");
  const contact = await prisma.$transaction(async tx => {
    const saved = await tx.contact.upsert({ where: { tenantId_phoneNumber: { tenantId: scope.tenantId, phoneNumber: input.phoneNumber } }, update: {}, create: { tenantId: scope.tenantId, phoneNumber: input.phoneNumber, name: input.phoneNumber, tags: [], source: "EXACT_TEMPLATE_API" } });
    await tx.auditLog.create({ data: { tenantId: scope.tenantId, userId: proof.key.userId, action: "UPDATE", resource: "Contact", resourceId: saved.id, newValues: JSON.stringify({ operation: "exact_template_contact_upsert", consentChanged: false, messagesSent: 0 }) } });
    return saved;
  });
  if (contact.optedOut) throw new ApiError(ErrorCodes.OPTED_OUT, 403, "Contact has opted out; cannot send.");
  if (proof.evidence.category === "MARKETING" && (!(contact.optedInAt instanceof Date) || !Number.isFinite(+contact.optedInAt) || contact.optedInAt > new Date())) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Marketing requires recorded contact opt-in.");
  const content = proof.template.bodyText.replace(/\{\{\s*([1-9]\d*)\s*\}\}/g, (_match, position: string) => input.bodyParams[Number(position) - 1]!);
  await assertComplianceAllowed({ tenantId: scope.tenantId, scope: ComplianceScope.TEMPLATE, refId: proof.template.id, content, createdByUserId: proof.key.userId, useAi: false });
  const billing = await resolveWhatsAppMessageBilling(scope.tenantId, proof.sender);
  await assertCanAffordMessage(scope.tenantId, billing); await assertCanSend(scope.tenantId, { phoneNumberId: proof.sender.phoneNumberId });
  const beforeClaim = await snapshot(scope, input, false);
  if (beforeClaim.evidence.contentSha256 !== proof.evidence.contentSha256) denied("Exact sender or template changed before claim.");
  const attemptId = randomUUID();
  const inserted = await prisma.$transaction(async tx => {
    const claimed = await tx.publicExactTemplateAttempt.createMany({ data: [{ id: attemptId, ...event, apiKeyId: scope.apiKeyId, templateId: input.templateId, requestHash, evidenceHash: input.expectedContentSha256, status: "SENDING" }], skipDuplicates: true });
    if (claimed.count === 1) await tx.auditLog.create({ data: { tenantId: scope.tenantId, userId: proof.key.userId, action: "CREATE", resource: "PublicExactTemplateAttempt", resourceId: attemptId, newValues: JSON.stringify({ numberId: event.numberId, templateId: input.templateId, status: "SENDING", delivered: false }) } });
    return claimed.count;
  });
  if (inserted !== 1) { const row = await prisma.publicExactTemplateAttempt.findUnique({ where: { tenantId_numberId_clientEventId: event } }); if (!row || row.requestHash !== requestHash) denied("This event already belongs to a different exact send request."); replayKnownAttempt(row); return result(row, true); }
  let submitted = false, providerMessageId: string | undefined;
  try {
    providerMessageId = await sendWhatsAppExactMetaTemplate({ tenantId: scope.tenantId, ...proof.sender, ...billing, to: input.phoneNumber.slice(1), templateName: proof.evidence.name, languageCode: proof.evidence.language, bodyParams: input.bodyParams, deliveryFee: { templateId: input.templateId, source: "PUBLIC_API" }, beforeRequest: async () => {
      const remote = await snapshot(scope, input, true), fresh = await snapshot(scope, input, false), recipient = await prisma.contact.findFirst({ where: { id: contact.id, tenantId: scope.tenantId, phoneNumber: input.phoneNumber, optedOut: false, ...(proof.evidence.category === "MARKETING" ? { optedInAt: { not: null, lte: new Date() } } : {}) }, select: { id: true } });
      const current = await prisma.publicExactTemplateAttempt.findFirst({ where: { id: attemptId, tenantId: scope.tenantId, numberId: event.numberId, status: "SENDING", requestHash }, select: { id: true } });
      if (!recipient || !current || +new Date(input.expiresAt) <= Date.now() || remote.evidence.contentSha256 !== proof.evidence.contentSha256 || fresh.evidence.contentSha256 !== proof.evidence.contentSha256) denied("Exact send authority was revoked or expired before submission.");
      submitted = true;
    } });
    if (!/^wamid\.[A-Za-z0-9_+\/=.-]{1,500}$/.test(providerMessageId)) throw Error("Provider acceptance unconfirmed");
    // Link acceptance before bookkeeping. A signed Meta receipt may already
    // be in the early journal; replay it without another message submission.
    await prisma.$transaction(async tx => { const linked = await tx.publicExactTemplateAttempt.updateMany({ where: { id: attemptId, tenantId: scope.tenantId, numberId: event.numberId, status: "SENDING", requestHash, OR: [{ providerMessageId: null }, { providerMessageId }] }, data: { providerMessageId } }); if (linked.count !== 1) throw Error("Exact acceptance linkage changed"); await tx.auditLog.create({ data: { tenantId: scope.tenantId, userId: proof.key.userId, action: "UPDATE", resource: "PublicExactTemplateAttempt", resourceId: attemptId, newValues: JSON.stringify({ operation: "provider_acceptance_linked", status: "SENDING", delivered: false }) } }); });
    void createExactDeliveryEvidenceService(prisma, enqueueExactWebhookEvidence).replay({ tenantId: scope.tenantId, numberId: event.numberId, providerMessageId }).catch(() => undefined);
    await recordSend(scope.tenantId, { phoneNumberId: proof.sender.phoneNumberId });
    await debitMessage(scope.tenantId, providerMessageId, { ...billing, actorUserId: proof.key.userId, reason: "Exact public API template" });
    const message = await recordOutboundWhatsAppMessage({ tenantId: scope.tenantId, contactId: contact.id, phoneNumberId: proof.sender.phoneNumberId, content: `[Template: ${proof.evidence.name}]`, templateId: proof.template.id, metaMessageId: providerMessageId });
    await finish("ACCEPTED", message.id);
  } catch {
    try { await finish(submitted ? "UNCERTAIN" : "CANCELLED"); } catch { return { contract: EXACT_TEMPLATE_CONTRACT, attemptId, status: submitted ? "UNCERTAIN" : "SENDING", duplicate: false, delivered: false }; }
  }
  const saved = await prisma.publicExactTemplateAttempt.findFirst({ where: { id: attemptId, tenantId: scope.tenantId, numberId: event.numberId } });
  return saved ? result(saved, false) : { contract: EXACT_TEMPLATE_CONTRACT, attemptId, status: "UNCERTAIN", duplicate: false, delivered: false };
  async function finish(status: string, messageId?: string) {
    await prisma.$transaction(async tx => {
      const changed = await tx.publicExactTemplateAttempt.updateMany({ where: { id: attemptId, tenantId: scope.tenantId, numberId: event.numberId, status: "SENDING", requestHash }, data: { status, ...(providerMessageId ? { providerMessageId } : {}), ...(messageId ? { messageId } : {}), ...(status !== "ACCEPTED" ? { failureCode: submitted ? "provider_acceptance_or_recording_uncertain" : "preflight_cancelled" } : {}) } });
      if (changed.count !== 1) throw Error("Exact attempt changed");
      await tx.auditLog.create({ data: { tenantId: scope.tenantId, userId: proof.key.userId, action: "UPDATE", resource: "PublicExactTemplateAttempt", resourceId: attemptId, newValues: JSON.stringify({ status, delivered: false }) } });
    });
  }
}
