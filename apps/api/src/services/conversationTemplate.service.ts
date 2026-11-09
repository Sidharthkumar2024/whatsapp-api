import { ConversationChannel, prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus, TemplateStatus } from "@nexaflow/shared";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertComplianceAllowed, ComplianceScope } from "./compliance.service";
import { conversationAssignmentScope } from "./conversationAccess";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { sendWhatsAppTemplate } from "./whatsapp.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";

interface InboxTemplateScope {
  tenantId: string;
  conversationId: string;
  actorUserId: string;
  actorRole?: string;
}

const approvedTextTemplate = {
  status: TemplateStatus.APPROVED,
  metaTemplateId: { not: null },
  category: { in: ["UTILITY", "MARKETING"] },
  footerText: null,
  AND: [
    { OR: [{ templateType: "CUSTOM" }, { templateType: null }] },
    { OR: [{ headerType: "NONE" }, { headerType: null }] },
  ],
} satisfies Prisma.WhatsAppTemplateWhereInput;

const templateSelect = {
  id: true, name: true, language: true, category: true, bodyText: true, buttons: true, metaTemplateId: true,
} as const;

function supportsStaticSend(template: Prisma.WhatsAppTemplateGetPayload<{ select: typeof templateSelect }>): boolean {
  return Boolean(template.metaTemplateId?.trim()) &&
    !template.bodyText.includes("{{") &&
    (!Array.isArray(template.buttons) || template.buttons.length === 0);
}

async function getInboxTemplateConversation(scope: InboxTemplateScope) {
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: scope.conversationId,
      tenantId: scope.tenantId,
      ...conversationAssignmentScope(scope.actorRole, scope.actorUserId),
    },
    include: {
      contact: { select: { id: true, phoneNumber: true, optedOut: true } },
      tenant: { select: { wabaId: true, wabaPhoneNumber: true, wabaAccessToken: true, metaBusinessId: true } },
      wabaNumber: { select: { tenantId: true, phoneNumberId: true, status: true } },
    },
  });
  if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  return conversation;
}

function canSendInboxTemplate(conversation: Awaited<ReturnType<typeof getInboxTemplateConversation>>) {
  const { tenant, wabaNumber } = conversation;
  return conversation.channel === ConversationChannel.WHATSAPP && !conversation.contact.optedOut &&
    Boolean(parseVerifiedMetaBusinessId(tenant.metaBusinessId)) &&
    Boolean(tenant.wabaId && tenant.wabaPhoneNumber && tenant.wabaAccessToken) &&
    (!conversation.wabaNumberId || (wabaNumber?.tenantId === conversation.tenantId &&
      wabaNumber.phoneNumberId === tenant.wabaPhoneNumber && wabaNumber.status === "ACTIVE"));
}

async function verifyTemplateOnMeta(
  wabaId: string,
  accessToken: string,
  template: Prisma.WhatsAppTemplateGetPayload<{ select: typeof templateSelect }>,
) {
  const query = new URLSearchParams({ name: template.name, fields: "id,name,language,category,status,components" });
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(wabaId)}/message_templates?${query}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const payload = await response?.json().catch(() => null) as {
    data?: { id?: string; name?: string; language?: string; category?: string; status?: string; components?: { type: string; text: string }[] }[];
  } | null;
  if (!response?.ok || !Array.isArray(payload?.data)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Could not verify the template with Meta. Try again shortly.");
  }
  const matches = payload.data.some((row) => row.id === template.metaTemplateId && row.name === template.name &&
    row.language === template.language && row.category === template.category && row.status === "APPROVED" &&
    Array.isArray(row.components) && row.components.length === 1 && row.components[0]?.type === "BODY" &&
    row.components[0].text === template.bodyText);
  if (!matches) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This template changed or is unavailable in the connected Meta account. Sync templates and try again.");
  }
}

export async function listInboxApprovedTemplates(scope: InboxTemplateScope) {
  const conversation = await getInboxTemplateConversation(scope);
  if (!canSendInboxTemplate(conversation)) return [];
  const templates = await prisma.whatsAppTemplate.findMany({
    where: { tenantId: scope.tenantId, ...approvedTextTemplate },
    select: templateSelect,
    orderBy: [{ name: "asc" }, { language: "asc" }],
  });
  return templates.filter(supportsStaticSend).map(({ id, name, language, category, bodyText }) => ({ id, name, language, category, bodyText }));
}

export async function sendInboxApprovedTemplate(scope: InboxTemplateScope & { templateId: string }) {
  const conversation = await getInboxTemplateConversation(scope);
  if (!canSendInboxTemplate(conversation)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Approved templates require the verified primary WhatsApp number and a contact who can receive messages.");
  }
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { tenantId: scope.tenantId, id: scope.templateId, ...approvedTextTemplate },
    select: templateSelect,
  });
  if (!template || !supportsStaticSend(template)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an approved text template without variables or buttons.");
  }
  await assertComplianceAllowed({
    tenantId: scope.tenantId,
    scope: ComplianceScope.TEMPLATE,
    refId: template.id,
    content: template.bodyText,
    createdByUserId: scope.actorUserId,
    useAi: false,
  });
  const { tenant } = conversation;
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect the primary WhatsApp number before sending templates.");
  const config = { phoneNumberId: tenant.wabaPhoneNumber!, accessToken };
  await assertCanSend(scope.tenantId, { phoneNumberId: config.phoneNumberId });
  await verifyTemplateOnMeta(tenant.wabaId!, accessToken, template);

  const current = await getInboxTemplateConversation(scope);
  const billing = await resolveWhatsAppMessageBilling(scope.tenantId, config);
  if (!canSendInboxTemplate(current) || !billing.metaBillingDirect || current.tenant.wabaId !== tenant.wabaId ||
      current.tenant.wabaPhoneNumber !== config.phoneNumberId || current.contact.phoneNumber !== conversation.contact.phoneNumber) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The chat or its Meta connection changed. Reload the chat before sending.");
  }
  const metaMessageId = await sendWhatsAppTemplate({
    ...billing,
    ...config,
    tenantId: scope.tenantId,
    to: conversation.contact.phoneNumber.replace(/^\+/, ""),
    templateName: template.name,
    languageCode: template.language,
    deliveryFee: { templateId: template.id, source: "MANUAL" },
  });
  await recordSend(scope.tenantId, { phoneNumberId: config.phoneNumberId });
  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content: template.bodyText,
      templateId: template.id,
      metaMessageId,
    },
  });
  return { conversation: current, message, metaMessageId };
}
