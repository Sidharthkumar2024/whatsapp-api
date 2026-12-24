import { ConversationChannel, prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus, TemplateStatus } from "@nexaflow/shared";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertComplianceAllowed, ComplianceScope } from "./compliance.service";
import { conversationAssignmentScope, type ChatAccess } from "./conversationAccess";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { sendWhatsAppTemplate } from "./whatsapp.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { TEMPLATE_LIMITS, variableNumbers } from "./whatsappTemplate.service";

interface InboxTemplateScope {
  tenantId: string;
  conversationId: string;
  actorUserId: string;
  actorRole?: string;
  chatAccess?: ChatAccess | null;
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
type InboxTemplate = Prisma.WhatsAppTemplateGetPayload<{ select: typeof templateSelect }>;
type InboxQuickReply = { type: "QUICK_REPLY"; text: string };
type InboxTemplateContent = { bodyParamsCount: number; buttons: InboxQuickReply[] };

export const INBOX_TEMPLATE_MAX_BODY_PARAMS = 20;
export const INBOX_TEMPLATE_MAX_PARAM_LENGTH = 1000;
const positionalPlaceholder = /\{\{\s*([1-9]\d*)\s*\}\}/g;

function staticQuickReplies(value: unknown): InboxQuickReply[] | null {
  if (!Array.isArray(value) || value.length > 10) return null;
  const replies: InboxQuickReply[] = [];
  for (const button of value) {
    const { type, text } = (button ?? {}) as { type?: unknown; text?: unknown };
    if (type !== "QUICK_REPLY" || typeof text !== "string" || !text.trim() ||
        text.length > TEMPLATE_LIMITS.buttonText || /\{\{|\}\}/.test(text)) return null;
    replies.push({ type, text });
  }
  return replies;
}

function templateContent(template: InboxTemplate): InboxTemplateContent | null {
  if (!template.metaTemplateId?.trim() || !template.bodyText.trim()) return null;
  const bodyPositions = variableNumbers(template.bodyText);
  if (bodyPositions.length > INBOX_TEMPLATE_MAX_BODY_PARAMS || bodyPositions.some((number, index) => number !== index + 1) ||
      /\{\{|\}\}/.test(template.bodyText.replace(positionalPlaceholder, ""))) return null;
  const buttons = staticQuickReplies(template.buttons ?? []);
  return buttons ? { bodyParamsCount: bodyPositions.length, buttons } : null;
}

async function getInboxTemplateConversation(scope: InboxTemplateScope) {
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: scope.conversationId,
      tenantId: scope.tenantId,
      contact: { tenantId: scope.tenantId },
      ...conversationAssignmentScope(scope.actorRole, scope.actorUserId, scope.chatAccess),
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

export async function verifyTemplateOnMeta(
  wabaId: string,
  accessToken: string,
  template: InboxTemplate,
  { bodyParamsCount, buttons }: InboxTemplateContent,
  options: { strictResponse?: boolean } = {},
) {
  const query = new URLSearchParams({ name: template.name, fields: "id,name,language,category,status,parameter_format,components" });
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(wabaId)}/message_templates?${query}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
    ...(options.strictResponse ? { redirect: "error" as const } : {}),
  }).catch(() => null);
  const read = async () => {
    if (!response) return null;
    if (!options.strictResponse) return response.json();
    const reader = response.body?.getReader(); if (!reader) return null;
    const chunks: Uint8Array[] = []; let bytes = 0;
    try { for (;;) { const part = await reader.read(); if (part.done) break; bytes += part.value.length; if (bytes > 1024 * 1024) throw Error("Meta template response limit"); chunks.push(part.value); } }
    finally { await reader.cancel().catch(() => {}); }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  };
  const payload = await read().catch(() => null) as {
    data?: {
      id?: string; name?: string; language?: string; category?: string; status?: string; parameter_format?: string | null;
      components?: { type: string; text?: string; buttons?: unknown }[];
    }[];
  } | null;
  if (!response?.ok || !Array.isArray(payload?.data)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Could not verify the template with Meta. Try again shortly.");
  }
  const matches = payload.data.some((row) => {
    if (row?.id !== template.metaTemplateId || row.name !== template.name || row.language !== template.language ||
        row.category !== template.category || row.status !== "APPROVED" ||
        (bodyParamsCount > 0 && row.parameter_format != null && row.parameter_format !== "POSITIONAL") ||
        !Array.isArray(row.components) || row.components.length !== (buttons.length ? 2 : 1) ||
        row.components[0]?.type !== "BODY" || row.components[0].text !== template.bodyText) return false;
    if (buttons.length === 0) return true;
    const approved = row.components[1]?.type === "BUTTONS" ? staticQuickReplies(row.components[1].buttons) : null;
    return approved?.length === buttons.length && approved.every((button, index) => button.text === buttons[index].text);
  });
  if (!matches) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This template changed or is unavailable in the connected Meta account. Sync templates and try again.");
  }
}

export async function listInboxApprovedTemplates(scope: InboxTemplateScope, options: { explainUnavailable?: boolean } = {}) {
  const conversation = await getInboxTemplateConversation(scope);
  if (!canSendInboxTemplate(conversation)) {
    // Older API/mobile clients keep their array response. The web picker can
    // distinguish connection eligibility from an actually empty template list.
    if (options.explainUnavailable) {
      const message = conversation.channel !== ConversationChannel.WHATSAPP
        ? "Choose a WhatsApp conversation before sending an approved template."
        : conversation.contact.optedOut
          ? "This contact has opted out of WhatsApp messages. Approved templates cannot be sent."
          : !parseVerifiedMetaBusinessId(conversation.tenant.metaBusinessId)
            ? "Approved template sending requires a verified primary WhatsApp connection. Reconnect through Connect now in WhatsApp Settings, or ask your workspace admin. Saving a manual token does not complete this verification."
            : "Approved templates require the active primary WhatsApp number and its saved Meta connection. Check WhatsApp Settings, or ask your workspace admin.";
      throw new ApiError(ErrorCodes.CONFLICT, 409, message);
    }
    return [];
  }
  return listApprovedTextTemplates(scope.tenantId);
}

export async function listApprovedTextTemplates(tenantId: string) {
  const templates = await prisma.whatsAppTemplate.findMany({
    where: { tenantId, ...approvedTextTemplate },
    select: templateSelect,
    orderBy: [{ name: "asc" }, { language: "asc" }],
  });
  return templates.flatMap((template) => {
    const content = templateContent(template);
    if (!content) return [];
    const { id, name, language, category, bodyText } = template;
    return [{ id, name, language, category, bodyText, ...content }];
  });
}

export async function prepareApprovedTextTemplate(scope: { tenantId: string; templateId: string; bodyParams?: string[] }) {
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { tenantId: scope.tenantId, id: scope.templateId, ...approvedTextTemplate },
    select: templateSelect,
  });
  const definition = template && templateContent(template);
  if (!template || !definition) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an approved text template.");
  }
  const rawParams = scope.bodyParams ?? [];
  if (!Array.isArray(rawParams) || rawParams.length !== definition.bodyParamsCount || rawParams.some((value) =>
    typeof value !== "string" || !value.trim() || value.length > INBOX_TEMPLATE_MAX_PARAM_LENGTH || /[\r\n\t]/.test(value))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter one nonblank, single-line value for every template body variable.");
  }
  const bodyParams = rawParams.map((value) => value.trim());
  const content = template.bodyText.replace(positionalPlaceholder, (_placeholder, position: string) => bodyParams[Number(position) - 1]);
  return { template, bodyParams, content, verify: (wabaId: string, accessToken: string) => verifyTemplateOnMeta(wabaId, accessToken, template, definition) };
}

export async function sendInboxApprovedTemplate(scope: InboxTemplateScope & { templateId: string; bodyParams?: string[] }) {
  const conversation = await getInboxTemplateConversation(scope);
  if (!canSendInboxTemplate(conversation)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Approved templates require the verified primary WhatsApp number and a contact who can receive messages.");
  }
  const { template, bodyParams, content, verify } = await prepareApprovedTextTemplate(scope);
  await assertComplianceAllowed({
    tenantId: scope.tenantId,
    scope: ComplianceScope.TEMPLATE,
    refId: template.id,
    content,
    createdByUserId: scope.actorUserId,
    useAi: false,
  });
  const { tenant } = conversation;
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect the primary WhatsApp number before sending templates.");
  const config = { phoneNumberId: tenant.wabaPhoneNumber!, accessToken };
  await assertCanSend(scope.tenantId, { phoneNumberId: config.phoneNumberId });
  await verify(tenant.wabaId!, accessToken);

  const current = await getInboxTemplateConversation(scope);
  const billing = await resolveWhatsAppMessageBilling(scope.tenantId, config);
  if (!canSendInboxTemplate(current) || !billing.metaBillingDirect || current.tenant.wabaId !== tenant.wabaId ||
      current.tenant.wabaPhoneNumber !== config.phoneNumberId || current.tenant.wabaAccessToken !== tenant.wabaAccessToken ||
      current.contact.id !== conversation.contact.id || current.contact.phoneNumber !== conversation.contact.phoneNumber) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The chat or its Meta connection changed. Reload the chat before sending.");
  }
  const metaMessageId = await sendWhatsAppTemplate({
    ...billing,
    ...config,
    tenantId: scope.tenantId,
    to: conversation.contact.phoneNumber.replace(/^\+/, ""),
    templateName: template.name,
    languageCode: template.language,
    // Meta renders approved static quick-reply labels. Only body values are supplied at send time.
    bodyParams,
    deliveryFee: { templateId: template.id, source: "MANUAL" },
  });
  await recordSend(scope.tenantId, { phoneNumberId: config.phoneNumberId });
  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content,
      templateId: template.id,
      metaMessageId,
      inboxHumanReply: true,
    },
  });
  return { conversation: current, message, metaMessageId };
}
