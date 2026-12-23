import { createHash } from "node:crypto";
import { prisma, type Prisma, type WhatsAppAdSetup } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { lockPlanConnectionTenant } from "./planEntitlements.service";
import { logAudit, type AuditInput } from "./audit.service";
import { adsNumberOptions, adsSenderRevision, adsSenderRevisions, assertWhatsAppAdsActorUnchanged, visibleAdsNumber, whatsappAdsActor, type WhatsAppAdsActor, type WhatsAppAdsScope } from "./whatsappAdsAccess.service";

const phoneId = z.string().regex(/^\d{1,32}$/);
const setupFields = z.object({ phoneNumberId: phoneId, adName: z.string().trim().max(120).default(""), businessName: z.string().trim().max(120).default(""),
  prefill: z.string().trim().min(1).max(300), flowId: z.string().cuid().nullable().default(null), senderRevision: z.string().regex(/^[a-f0-9]{64}$/) });
export const createAdSetupSchema = setupFields.extend({ clientRequestKey: z.string().uuid() }).strict();
export const updateAdSetupSchema = setupFields.extend({ expectedRevision: z.number().int().min(1).max(2147483646) }).strict();
export type CreateAdSetup = z.infer<typeof createAdSetupSchema>;
export type UpdateAdSetup = z.infer<typeof updateAdSetupSchema>;
type SetupAudit = Pick<AuditInput, "ipAddress" | "userAgent"> & { actorUserId?: string };
function auditSetup(scope: WhatsAppAdsScope, row: WhatsAppAdSetup, action: "CREATE" | "UPDATE", audit: SetupAudit, tx: Prisma.TransactionClient) {
  return logAudit({ tenantId: scope.tenantId, userId: audit.actorUserId ?? scope.userId, action, resource: "WhatsAppAdSetup", resourceId: row.id,
    newValues: { phoneNumberId: row.phoneNumberId, revision: row.revision, flowId: row.flowId }, ipAddress: audit.ipAddress, userAgent: audit.userAgent }, tx);
}
const gone = () => new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp ad setup or number not found.");
const conflict = () => new ApiError(ErrorCodes.CONFLICT, 409, "This setup or number connection changed. Your draft is kept; reload before saving.");
function contentHash(scope: WhatsAppAdsScope, value: Pick<CreateAdSetup, "phoneNumberId" | "adName" | "businessName" | "prefill" | "flowId">) {
  return createHash("sha256").update(JSON.stringify([scope.tenantId, scope.userId, value.phoneNumberId, value.adName, value.businessName, value.prefill, value.flowId])).digest("hex");
}
async function setupVisibility(scope: WhatsAppAdsScope, actor: WhatsAppAdsActor, db: Prisma.TransactionClient = prisma): Promise<Prisma.WhatsAppAdSetupWhereInput> {
  if (!actor.access?.numberIds?.length) return { tenantId: scope.tenantId };
  const numbers = await db.wabaNumber.findMany({ where: { tenantId: scope.tenantId, id: { in: actor.access.numberIds } }, select: { phoneNumberId: true } });
  return { tenantId: scope.tenantId, phoneNumberId: { in: numbers.map(number => number.phoneNumberId) } };
}
async function setupViews(scope: WhatsAppAdsScope, rows: WhatsAppAdSetup[], actor: WhatsAppAdsActor) {
  if (!rows.length) { await assertWhatsAppAdsActorUnchanged(scope, actor); return []; }
  const [numbers, flows] = await Promise.all([
    prisma.wabaNumber.findMany({ where: { tenantId: scope.tenantId, phoneNumberId: { in: [...new Set(rows.map(row => row.phoneNumberId))] } }, select: {
      id: true, phoneNumberId: true, wabaId: true, label: true, displayPhoneNumber: true, isPrimary: true, status: true,
    } }), prisma.chatbotFlow.findMany({ where: { tenantId: scope.tenantId, id: { in: rows.flatMap(row => row.flowId ? [row.flowId] : []) }, isPublished: true, isActive: true, whatsappEnabled: true }, select: { id: true } }),
  ]);
  const revisions = await adsSenderRevisions(scope.tenantId, numbers.filter(number => visibleAdsNumber(actor, number.id)), actor.features.channelWhatsApp);
  const availablePhoneIds = new Set(numbers.filter(number => revisions.get(number.id)).map(number => number.phoneNumberId));
  const availableFlows = new Set(actor.canCreateFlow ? flows.map(flow => flow.id) : []);
  await assertWhatsAppAdsActorUnchanged(scope, actor);
  return rows.map(row => {
    const numberAvailable = availablePhoneIds.has(row.phoneNumberId);
    const flowAvailable = !row.flowId || availableFlows.has(row.flowId);
    return { id: row.id, phoneNumberId: row.phoneNumberId, adName: row.adName, businessName: row.businessName, prefill: row.prefill, flowId: row.flowId,
      revision: row.revision, clientRequestKey: row.clientRequestKey, createdAt: row.createdAt, updatedAt: row.updatedAt, numberAvailable, flowAvailable,
      warnings: [...(numberAvailable ? [] : ["The saved WhatsApp number is unavailable. Choose a current number before saving."]),
        ...(flowAvailable ? [] : ["The saved chatbot is unavailable or not published. Choose None or another published chatbot."])] };
  });
}
export async function getWhatsAppAdsOptions(scope: WhatsAppAdsScope) {
  const actor = await whatsappAdsActor(scope);
  const [numbers, flows] = await Promise.all([adsNumberOptions(scope, actor), actor.canCreateFlow
    ? prisma.chatbotFlow.findMany({ where: { tenantId: scope.tenantId, isPublished: true, isActive: true, whatsappEnabled: true }, select: { id: true, name: true }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 100 }) : []]);
  await assertWhatsAppAdsActorUnchanged(scope, actor);
  return { canManage: actor.canManage, canCreateFlow: actor.canCreateFlow, canExport: actor.canExport, numbers, flows,
    capabilities: { followUp: false, platformBreakdown: false, spend: false, attribution: "CONVERSATION_FIRST_SNAPSHOT" as const } };
}
const cursorSchema = z.object({ id: z.string().cuid(), updatedAt: z.string().datetime() });
function readCursor(cursor?: string) {
  if (!cursor) return null;
  try { return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))); }
  catch { throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid saved-setup page."); }
}
export async function listWhatsAppAdSetups(scope: WhatsAppAdsScope, cursor?: string) {
  const actor = await whatsappAdsActor(scope); const after = readCursor(cursor);
  const rows = await prisma.whatsAppAdSetup.findMany({ where: { ...await setupVisibility(scope, actor), ...(after && { OR: [
    { updatedAt: { lt: new Date(after.updatedAt) } }, { updatedAt: new Date(after.updatedAt), id: { lt: after.id } },
  ] }) }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 51 });
  const items = await setupViews(scope, rows.slice(0, 50), actor);
  const last = rows[49];
  return { items, nextCursor: rows.length > 50 && last ? Buffer.from(JSON.stringify({ id: last.id, updatedAt: last.updatedAt.toISOString() })).toString("base64url") : null };
}
export async function getWhatsAppAdSetup(scope: WhatsAppAdsScope, id: string) {
  const actor = await whatsappAdsActor(scope);
  const row = await prisma.whatsAppAdSetup.findFirst({ where: { id, ...await setupVisibility(scope, actor) } });
  if (!row) throw gone(); return (await setupViews(scope, [row], actor))[0];
}
async function validateSetupTarget(scope: WhatsAppAdsScope, value: z.infer<typeof setupFields>, actor: WhatsAppAdsActor, tx: Prisma.TransactionClient) {
  // Match the established advisory→Tenant→Plan order before any number row lock.
  await tx.$queryRaw`SELECT "id" FROM "WabaNumber" WHERE "tenantId"=${scope.tenantId} AND "phoneNumberId"=${value.phoneNumberId} FOR SHARE`;
  const number = await tx.wabaNumber.findFirst({ where: { tenantId: scope.tenantId, phoneNumberId: value.phoneNumberId }, select: {
    id: true, phoneNumberId: true, wabaId: true, label: true, displayPhoneNumber: true, isPrimary: true, status: true,
  } });
  if (!number || !visibleAdsNumber(actor, number.id)) throw gone();
  const revision = await adsSenderRevision(scope.tenantId, number, actor.features.channelWhatsApp);
  if (!revision || revision !== value.senderRevision) throw conflict();
  if (value.flowId && (!actor.canCreateFlow || !await tx.chatbotFlow.findFirst({ where: { id: value.flowId, tenantId: scope.tenantId, isActive: true, isPublished: true, whatsappEnabled: true }, select: { id: true } }))) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Choose an available published WhatsApp chatbot.");
  }
  await assertWhatsAppAdsActorUnchanged(scope, actor, "manage", tx);
}
export async function createWhatsAppAdSetup(scope: WhatsAppAdsScope, value: CreateAdSetup, audit: SetupAudit = {}) {
  const result = await prisma.$transaction(async tx => {
    await lockPlanConnectionTenant(tx, scope.tenantId); const actor = await whatsappAdsActor(scope, "manage", tx);
    const hash = contentHash(scope, value);
    const existing = await tx.whatsAppAdSetup.findUnique({ where: { tenantId_clientRequestKey: { tenantId: scope.tenantId, clientRequestKey: value.clientRequestKey } } });
    if (existing) {
      if (existing.requestHash !== hash || !await tx.whatsAppAdSetup.findFirst({ where: { id: existing.id, ...await setupVisibility(scope, actor, tx) }, select: { id: true } })) throw conflict();
      return { row: existing, changed: false, actor };
    }
    await validateSetupTarget(scope, value, actor, tx);
    const written = await tx.whatsAppAdSetup.createMany({ data: [{ tenantId: scope.tenantId, phoneNumberId: value.phoneNumberId, adName: value.adName,
      businessName: value.businessName, prefill: value.prefill, flowId: value.flowId, clientRequestKey: value.clientRequestKey, requestHash: hash, createdByUserId: scope.userId }], skipDuplicates: true });
    const row = await tx.whatsAppAdSetup.findUniqueOrThrow({ where: { tenantId_clientRequestKey: { tenantId: scope.tenantId, clientRequestKey: value.clientRequestKey } } });
    if (row.requestHash !== hash) throw conflict();
    if (written.count === 1) await auditSetup(scope, row, "CREATE", audit, tx);
    return { row, changed: written.count === 1, actor };
  });
  return { value: (await setupViews(scope, [result.row], result.actor))[0], changed: result.changed };
}
export async function updateWhatsAppAdSetup(scope: WhatsAppAdsScope, id: string, value: UpdateAdSetup, audit: SetupAudit = {}) {
  const result = await prisma.$transaction(async tx => {
    await lockPlanConnectionTenant(tx, scope.tenantId); const actor = await whatsappAdsActor(scope, "manage", tx);
    const existing = await tx.whatsAppAdSetup.findFirst({ where: { id, ...await setupVisibility(scope, actor, tx) } });
    if (!existing) throw gone();
    if (existing.revision !== value.expectedRevision) {
      if (existing.revision === value.expectedRevision + 1 && contentHash(scope, existing) === contentHash(scope, value)) return { row: existing, changed: false, actor };
      throw conflict();
    }
    await validateSetupTarget(scope, value, actor, tx);
    const updated = await tx.whatsAppAdSetup.updateMany({ where: { id, tenantId: scope.tenantId, revision: value.expectedRevision }, data: {
      phoneNumberId: value.phoneNumberId, adName: value.adName, businessName: value.businessName, prefill: value.prefill, flowId: value.flowId, revision: { increment: 1 },
    } });
    if (updated.count !== 1) throw conflict();
    const row = await tx.whatsAppAdSetup.findFirstOrThrow({ where: { id, tenantId: scope.tenantId } });
    await auditSetup(scope, row, "UPDATE", audit, tx);
    return { row, changed: true, actor };
  });
  return { value: (await setupViews(scope, [result.row], result.actor))[0], changed: result.changed };
}
