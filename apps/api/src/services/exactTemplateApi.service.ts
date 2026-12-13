import { Prisma, prisma, type ApiTemplateSendAttempt, type PrismaClient } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, TemplateStatus } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertComplianceAllowed, ComplianceScope } from "./compliance.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { sendWhatsAppTemplate } from "./whatsapp";
import { recordOutboundWhatsAppMessage } from "./whatsappConversation.service";
import { EXACT_EVENT_CONTRACT, EXACT_TEMPLATE_CONTRACT, EXACT_TEMPLATE_ORIGIN, exactBodyPositions,
  exactHash, exactTemplateContentHash, exactTemplateSendSchema, type ExactTemplateProof } from "./exactTemplateApiContract";

export type ExactApiActor = { tenantId: string; apiKeyId: string };
function fail(message: string, status = 409): never { throw new ApiError(status === 403 ? ErrorCodes.FORBIDDEN : ErrorCodes.CONFLICT, status, message); }
type Database = Prisma.TransactionClient;
type Selection = { wabaNumberId: string; templateId: string; language: string };

async function readContext(db: Database, actor: ExactApiActor, selection: Selection) {
  const key = await db.apiKey.findFirst({ where: { id: actor.apiKeyId, tenantId: actor.tenantId }, include: {
    tenant: { include: { parentTenant: { select: { status: true } } } },
    user: { include: { customRole: true } },
  } });
  if (!key || key.expiresAt && key.expiresAt <= new Date() || key.tenant.status !== "ACTIVE" ||
      key.tenant.parentTenant && key.tenant.parentTenant.status !== "ACTIVE" || key.user.tenantId !== actor.tenantId ||
      key.user.status !== "ACTIVE" || !["BUSINESS_ADMIN", "TEAM_LEAD"].includes(key.user.role) ||
      !RolePermissions[key.user.role]?.includes(Permissions.CAMPAIGN_SEND)) fail("An active workspace operator with campaign-send access must own this API key.", 403);
  const role = key.user.customRole;
  if (role && (role.tenantId !== actor.tenantId || !role.permissions.includes(Permissions.CAMPAIGN_SEND) || role.chatScope !== "all" ||
      role.numberIds.length > 0 && !role.numberIds.includes(selection.wabaNumberId))) fail("This API key owner's role cannot send to this number and audience.", 403);
  if (key.wabaNumberId && key.wabaNumberId !== selection.wabaNumberId) fail("This API key can only use its selected WhatsApp number.", 403);
  const number = await db.wabaNumber.findFirst({ where: { id: selection.wabaNumberId, tenantId: actor.tenantId, status: "ACTIVE" } });
  if (!number) fail("No active WhatsApp number with this ID in this workspace.", 403);
  // V1 is deliberately the verified primary direct-Meta route. It never falls
  // back to a BSP/platform sender or another number when a connection changes.
  const tenant = key.tenant;
  const token = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!number.isPrimary || !tenant.wabaId || number.wabaId !== tenant.wabaId || number.phoneNumberId !== tenant.wabaPhoneNumber ||
      !token || !parseVerifiedMetaBusinessId(tenant.metaBusinessId)) fail("Exact-template v1 requires the verified primary Meta connection.");
  const template = await db.whatsAppTemplate.findFirst({ where: { id: selection.templateId, tenantId: actor.tenantId } });
  if (!template || template.status !== TemplateStatus.APPROVED || !template.metaTemplateId ||
      !/^[A-Za-z0-9_-]{1,191}$/u.test(template.metaTemplateId) || !["UTILITY", "MARKETING"].includes(template.category) ||
      template.language !== selection.language || !/^[a-z][a-z0-9_]{1,99}$/u.test(template.name) ||
      ![null, "CUSTOM"].includes(template.templateType) || ![null, "NONE"].includes(template.headerType) ||
      Boolean(template.footerText) || !Array.isArray(template.buttons ?? []) || (template.buttons as unknown[] | null)?.length ||
      !template.bodyText.trim() || template.bodyText.length > 1024 || !exactBodyPositions(template.bodyText)) {
    fail("Choose an approved body-only Utility or Marketing template, without a footer or buttons.");
  }
  const revision = exactHash([template.id, template.metaTemplateId, template.name, template.language, template.category,
    template.status, "NONE", template.bodyText, "", []]);
  const base: Omit<ExactTemplateProof, "contentSha256" | "observedAt"> = {
    contract: EXACT_TEMPLATE_CONTRACT, origin: EXACT_TEMPLATE_ORIGIN, providerTenantId: actor.tenantId,
    apiKeyId: actor.apiKeyId, numberId: number.id, templateId: template.id, metaTemplateId: template.metaTemplateId,
    revision, status: "APPROVED" as const, category: template.category as "UTILITY" | "MARKETING",
    name: template.name, language: template.language, headerFormat: "NONE" as const, body: template.bodyText, footer: "" as const, buttons: [] as [],
  };
  const proof: ExactTemplateProof = { ...base, contentSha256: exactTemplateContentHash(base), observedAt: new Date().toISOString() };
  const binding = exactHash([key.keyHash, key.wabaNumberId, key.expiresAt, key.user.role, role,
    tenant.wabaId, tenant.wabaPhoneNumber, tenant.wabaAccessToken, tenant.metaBusinessId, number.id, number.phoneNumberId, number.wabaId, number.isPrimary, number.status]);
  return { proof, binding, config: { phoneNumberId: number.phoneNumberId, accessToken: token }, userId: key.userId, wabaId: tenant.wabaId };
}

async function verifyOnMeta(context: Awaited<ReturnType<typeof readContext>>, request: typeof fetch) {
  const { proof, config, wabaId } = context;
  const query = new URLSearchParams({ name: proof.name, limit: "100", fields: "id,name,language,category,status,parameter_format,components" });
  const response = await request(`${META_GRAPH_BASE}/${encodeURIComponent(wabaId)}/message_templates?${query}`, {
    method: "GET", redirect: "error", headers: { Authorization: `Bearer ${config.accessToken}` }, signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok || !response.body) fail("Could not verify the selected template with Meta.", 503);
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 1_048_576) fail("Meta template response exceeded its limit.", 503); chunks.push(part.value); } }
  finally { await reader.cancel().catch(() => {}); }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { fail("Meta template verification was unavailable.", 503); }
  const data = (value as { data?: unknown[] })?.data;
  if (!Array.isArray(data) || !data.some(raw => {
    const row = raw as Record<string, unknown>;
    const components = row?.components as Array<{ type?: string; text?: string }> | undefined;
    return row?.id === proof.metaTemplateId && row.name === proof.name && row.language === proof.language && row.category === proof.category &&
      row.status === "APPROVED" && (exactBodyPositions(proof.body)!.length === 0 || row.parameter_format == null || row.parameter_format === "POSITIONAL") &&
      Array.isArray(components) && components.length === 1 && components[0]?.type === "BODY" && components[0]?.text === proof.body;
  })) fail("The selected template changed or is not approved on this number's Meta account.");
}

function publicAttempt(row: ApiTemplateSendAttempt, duplicate: boolean) {
  return { contract: EXACT_TEMPLATE_CONTRACT, attemptId: row.id, status: row.status, duplicate, delivered: false as const,
    ...(row.metaMessageId ? { metaMessageId: row.metaMessageId } : {}) };
}
export function createExactTemplateApi(deps: { db?: PrismaClient; fetch?: typeof fetch; send?: typeof sendWhatsAppTemplate;
  compliance?: typeof assertComplianceAllowed; afford?: typeof assertCanAffordMessage; throttle?: typeof assertCanSend;
  recordSend?: typeof recordSend; debit?: typeof debitMessage; recordMessage?: typeof recordOutboundWhatsAppMessage } = {}) {
  const db = deps.db ?? prisma;
  const send = deps.send ?? sendWhatsAppTemplate;
  return {
    async proof(actor: ExactApiActor, selection: Selection) {
      const context = await readContext(db, actor, selection);
      await verifyOnMeta(context, deps.fetch ?? fetch);
      const current = await readContext(db, actor, selection);
      if (current.binding !== context.binding || current.proof.contentSha256 !== context.proof.contentSha256) fail("The API key, number or template changed during verification.");
      return current.proof;
    },
    async send(actor: ExactApiActor, raw: unknown) {
      const input = exactTemplateSendSchema.parse(raw), requestSha256 = exactHash([actor.apiKeyId, input]);
      const selection = { ...input };
      // Authentication is rechecked even for a replay, but changing a template,
      // consent or key after an accepted event never authorizes another send.
      const context = await readContext(db, actor, selection);
      const unique = { tenantId_clientEventId: { tenantId: actor.tenantId, clientEventId: input.clientEventId } };
      const replay = (row: ApiTemplateSendAttempt) => {
        if (row.requestSha256 !== requestSha256 || row.apiKeyId !== actor.apiKeyId) fail("This business event already has a different immutable request.");
        return publicAttempt(row, true);
      };
      const previous = await db.apiTemplateSendAttempt.findUnique({ where: unique });
      if (previous) return replay(previous);
      const expiry = +new Date(input.expiresAt);
      if (expiry <= Date.now() || expiry > Date.now() + 86_400_000) fail("The business event has expired or its expiry exceeds 24 hours.");
      if (context.proof.revision !== input.expectedRevision || context.proof.contentSha256 !== input.expectedContentSha256 ||
          exactBodyPositions(context.proof.body)!.length !== input.bodyParams.length) fail("The exact template proof or body values changed. Verify the template again.");
      const contact = await db.contact.findUnique({ where: { tenantId_phoneNumber: { tenantId: actor.tenantId, phoneNumber: input.phoneNumber } } });
      if (!contact?.optedInAt || contact.optedOut) fail("Record this recipient's WhatsApp consent before sending; opted-out contacts cannot receive messages.", 403);
      const rendered = context.proof.body.replace(/\{\{\s*([1-9]\d*)\s*\}\}/gu, (_match, position: string) => input.bodyParams[Number(position) - 1]);
      await (deps.compliance ?? assertComplianceAllowed)({ tenantId: actor.tenantId, scope: ComplianceScope.TEMPLATE, refId: input.templateId,
        content: rendered, createdByUserId: context.userId, useAi: false });
      await (deps.afford ?? assertCanAffordMessage)(actor.tenantId, { metaBillingDirect: true });
      await (deps.throttle ?? assertCanSend)(actor.tenantId, { phoneNumberId: context.config.phoneNumberId });
      await verifyOnMeta(context, deps.fetch ?? fetch);
      let claimed: { row: ApiTemplateSendAttempt; created: boolean } | undefined;
      for (let retry = 0; retry < 4; retry++) {
        try {
          claimed = await db.$transaction(async tx => {
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`exact-template:${actor.tenantId}:${input.clientEventId}`}, 0)) IS NULL AS locked`;
            const existing = await tx.apiTemplateSendAttempt.findUnique({ where: unique });
            if (existing) { replay(existing); return { row: existing, created: false }; }
            // These locks define the submission boundary. No provider request
            // is retried inside a transaction or serialization retry.
            await tx.$queryRaw`SELECT "id" FROM "ApiKey" WHERE "id"=${actor.apiKeyId} AND "tenantId"=${actor.tenantId} FOR SHARE`;
            await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${context.userId} AND "tenantId"=${actor.tenantId} FOR SHARE`;
            await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id"=${actor.tenantId} FOR SHARE`;
            await tx.$queryRaw`SELECT "id" FROM "WabaNumber" WHERE "id"=${input.wabaNumberId} AND "tenantId"=${actor.tenantId} FOR SHARE`;
            await tx.$queryRaw`SELECT "id" FROM "WhatsAppTemplate" WHERE "id"=${input.templateId} AND "tenantId"=${actor.tenantId} FOR SHARE`;
            await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id"=${contact.id} AND "tenantId"=${actor.tenantId} FOR SHARE`;
            const current = await readContext(tx, actor, selection);
            const recipient = await tx.contact.findFirst({ where: { id: contact.id, tenantId: actor.tenantId, phoneNumber: input.phoneNumber } });
            if (!recipient?.optedInAt || recipient.optedOut || Date.now() >= expiry || current.binding !== context.binding ||
                current.proof.contentSha256 !== input.expectedContentSha256 || current.proof.revision !== input.expectedRevision) fail("The recipient, connection, key or template changed before submission.");
            const row = await tx.apiTemplateSendAttempt.create({ data: { tenantId: actor.tenantId, apiKeyId: actor.apiKeyId,
              clientEventId: input.clientEventId, numberId: input.wabaNumberId, phoneNumberId: context.config.phoneNumberId, wabaId: context.wabaId,
              recipientHash: exactHash(input.phoneNumber), templateId: input.templateId, requestSha256, contentSha256: input.expectedContentSha256,
              status: "SENDING", expiresAt: new Date(input.expiresAt) } });
            await tx.auditLog.create({ data: { tenantId: actor.tenantId, userId: context.userId, action: "CREATE", resource: "ApiTemplateSendAttempt", resourceId: row.id,
              newValues: JSON.stringify({ numberId: row.numberId, templateId: row.templateId, status: row.status }) } });
            return { row, created: true };
          }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 15_000 });
          break;
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code) || retry === 3) throw error;
        }
      }
      if (!claimed) fail("Could not reserve the business event.", 503);
      if (!claimed.created) return replay(claimed.row);
      let metaMessageId: string;
      let providerStarted = false;
      try {
        metaMessageId = await send({ ...context.config, tenantId: actor.tenantId, metaBillingDirect: true, to: input.phoneNumber.slice(1),
          templateName: context.proof.name, languageCode: input.language, bodyParams: input.bodyParams,
          beforeProviderSend: async () => {
            const current = await readContext(db, actor, selection);
            const recipient = await db.contact.findFirst({ where: { tenantId: actor.tenantId, id: contact.id, phoneNumber: input.phoneNumber } });
            if (Date.now() >= expiry || !recipient?.optedInAt || recipient.optedOut || current.binding !== context.binding ||
                current.proof.contentSha256 !== input.expectedContentSha256) fail("The exact send authority changed before provider submission.");
            await verifyOnMeta(current, deps.fetch ?? fetch);
            const afterVerification = await readContext(db, actor, selection);
            const currentRecipient = await db.contact.findFirst({ where: { tenantId: actor.tenantId, id: contact.id, phoneNumber: input.phoneNumber } });
            if (Date.now() >= expiry || !currentRecipient?.optedInAt || currentRecipient.optedOut || afterVerification.binding !== context.binding ||
                afterVerification.proof.contentSha256 !== input.expectedContentSha256) fail("The exact send authority changed during final Meta verification.");
            providerStarted = true;
          },
          deliveryFee: { templateId: input.templateId, source: "PUBLIC_API" } });
        if (!/^wamid\.[A-Za-z0-9_+\/=.-]{1,500}$/u.test(metaMessageId)) throw Error("Provider result unavailable");
      } catch {
        const row = await db.apiTemplateSendAttempt.update({ where: { id: claimed.row.id }, data: { status: providerStarted ? "UNCERTAIN" : "CANCELLED" } });
        return publicAttempt(row, false);
      }
      // Persist provider acceptance before accounting/inbox work. A failure in
      // either follow-up must never cause this business event to submit again.
      const accepted = await db.apiTemplateSendAttempt.update({ where: { id: claimed.row.id }, data: { status: "ACCEPTED", metaMessageId } });
      try {
        await (deps.recordSend ?? recordSend)(actor.tenantId, { phoneNumberId: context.config.phoneNumberId });
        await (deps.debit ?? debitMessage)(actor.tenantId, metaMessageId, { metaBillingDirect: true, actorUserId: context.userId, reason: "Conditional public API template" });
        const message = await (deps.recordMessage ?? recordOutboundWhatsAppMessage)({ tenantId: actor.tenantId, contactId: contact.id,
          phoneNumberId: context.config.phoneNumberId, content: rendered, templateId: input.templateId, metaMessageId });
        await db.apiTemplateSendAttempt.update({ where: { id: accepted.id }, data: { messageId: message.id } });
      } catch { console.warn("[exact-template] provider accepted; local follow-up requires review", { attemptId: accepted.id }); }
      return publicAttempt(accepted, false);
    },
  };
}
export const exactTemplateApi = createExactTemplateApi();

/** Called only from the existing signature-verified Meta webhook path. */
export async function exactEventCorrelation(input: { tenantId: string; wabaId: string; phoneNumberId: string; relatedProviderMessageId: string;
  conversationId?: string; phoneNumber?: string }, db: PrismaClient = prisma) {
  const row = await db.apiTemplateSendAttempt.findFirst({ where: { tenantId: input.tenantId, wabaId: input.wabaId,
    phoneNumberId: input.phoneNumberId, metaMessageId: input.relatedProviderMessageId, status: "ACCEPTED" } });
  if (!row || input.phoneNumber && row.recipientHash !== exactHash(input.phoneNumber)) return null;
  if (input.conversationId && (!row.messageId || !await db.message.findFirst({ where: { id: row.messageId, conversationId: input.conversationId,
    metaMessageId: input.relatedProviderMessageId, direction: "OUTBOUND", conversation: { tenantId: input.tenantId, channel: "WHATSAPP" } }, select: { id: true } }))) return null;
  return { contract: EXACT_EVENT_CONTRACT, numberId: row.numberId, apiKeyId: row.apiKeyId, clientEventId: row.clientEventId, relatedProviderMessageId: input.relatedProviderMessageId };
}

/** Ingress routing uses only the signature-verified receiving WABA/phone and
 * globally unique provider ID, never a tenant/key supplied by a callback body. */
export async function exactUnrecordedStatusCorrelation(wabaId: string, phoneNumberId: string, providerId: string) {
  const row = await prisma.apiTemplateSendAttempt.findFirst({ where: { wabaId, phoneNumberId, metaMessageId: providerId, status: "ACCEPTED" } });
  if (!row) return null;
  return { tenantId: row.tenantId, exactCorrelation: { contract: EXACT_EVENT_CONTRACT, numberId: row.numberId,
    apiKeyId: row.apiKeyId, clientEventId: row.clientEventId, relatedProviderMessageId: providerId } };
}
