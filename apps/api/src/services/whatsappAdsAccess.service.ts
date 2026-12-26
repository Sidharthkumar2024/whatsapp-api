import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, type Permission, type UserRole } from "@nexaflow/shared";
import { getUserFeatures } from "./features.service";
import { assertConversationHistoryChannelAvailable } from "./channelAvailability.service";
import { conversationScopeConditions, type ChatAccess } from "./conversationAccess";
import { listNumbers, resolveSendIdentities, resolveSendIdentity } from "./wabaNumber.service";
import { maskPhone } from "../middleware/privacy";

export interface WhatsAppAdsScope { tenantId: string; userId: string }
export async function whatsappAdsActor(scope: WhatsAppAdsScope, mode: "read" | "manage" | "export" = "read", db: Prisma.TransactionClient = prisma) {
  const actor = await db.user.findFirst({
    where: { id: scope.userId, tenantId: scope.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] } },
    select: { role: true, assignedTeamId: true, customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true, maskPhone: true, allowExport: true, crmScope: true } } },
  });
  const has = (permission: Permission) => Boolean(actor && RolePermissions[actor.role as UserRole]?.includes(permission) &&
    (!actor.customRole || actor.customRole.tenantId === scope.tenantId && actor.customRole.permissions.includes(permission)));
  if (!actor || !has(Permissions.META_ADS_VIEW) || !has(Permissions.CONVERSATION_READ) || mode === "manage" && !has(Permissions.META_ADS_MANAGE)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Current WhatsApp Ads and conversation permissions are required.");
  }
  if (mode === "export" && actor.customRole?.allowExport === false) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role does not allow exports.");
  const features = await getUserFeatures(scope.tenantId, scope.userId);
  if (!features.adsIntegration) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "WhatsApp Ads is unavailable for this account.");
  await assertConversationHistoryChannelAvailable("WHATSAPP", scope.tenantId);
  const access: ChatAccess | null = actor.customRole ? { chatScope: actor.customRole.chatScope === "assigned" ? "assigned" : actor.customRole.chatScope === "team" ? "team" : "all",
    teamId: actor.assignedTeamId, numberIds: actor.customRole.numberIds } : null;
  return { ...actor, access, features, canManage: has(Permissions.META_ADS_MANAGE), canCreateFlow: has(Permissions.FLOW_PUBLISH) && features.flows,
    canExport: actor.customRole?.allowExport !== false, canReadDeals: features.crm && has(Permissions.CONTACT_READ) && (actor.customRole?.crmScope ?? "all") === "all",
    conditions: conversationScopeConditions(actor.role, scope.userId, access) };
}
export type WhatsAppAdsActor = Awaited<ReturnType<typeof whatsappAdsActor>>;
function effectiveScope(actor: WhatsAppAdsActor) {
  return JSON.stringify([actor.role, actor.assignedTeamId, actor.access?.chatScope ?? "all", actor.access?.teamId ?? null,
    [...new Set(actor.access?.numberIds ?? [])].sort(), actor.customRole ? [...actor.customRole.permissions].sort() : null,
    actor.customRole?.maskPhone === true, actor.canManage, actor.canCreateFlow, actor.canExport, actor.canReadDeals,
    actor.features.adsIntegration, actor.features.channelWhatsApp, actor.features.flows, actor.features.crm]);
}
/** A slow multi-query operation may not disclose or save under an earlier, wider role. */
export async function assertWhatsAppAdsActorUnchanged(scope: WhatsAppAdsScope, actor: WhatsAppAdsActor,
  mode: "read" | "manage" | "export" = "read", db: Prisma.TransactionClient = prisma) {
  const current = await whatsappAdsActor(scope, mode, db);
  if (effectiveScope(actor) !== effectiveScope(current)) throw new ApiError(ErrorCodes.CONFLICT, 409, "Your account access changed. Reload and try again; your draft is kept.");
  return current;
}
export const visibleAdsNumber = (actor: WhatsAppAdsActor, id: string) => !actor.access?.numberIds?.length || actor.access.numberIds.includes(id);
export interface AdsNumberRow { id: string; phoneNumberId: string; wabaId: string | null; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean; status: string }
function senderRevision(tenantId: string, number: AdsNumberRow, sender: { phoneNumberId: string; accessToken: string } | null | undefined, sendingEnabled: boolean) {
  if (!sendingEnabled || number.status !== "ACTIVE" || !sender || sender.phoneNumberId !== number.phoneNumberId) return null;
  return createHash("sha256").update(JSON.stringify([tenantId, number.id, sender.phoneNumberId, number.wabaId, number.isPrimary, number.status, sender.accessToken])).digest("hex");
}

/** Private credential resolution is reused; only an opaque generation digest leaves this service. */
export async function adsSenderRevision(tenantId: string, number: AdsNumberRow, sendingEnabled: boolean): Promise<string | null> {
  if (!sendingEnabled || number.status !== "ACTIVE") return null;
  return senderRevision(tenantId, number, await resolveSendIdentity(tenantId, number.id), sendingEnabled);
}
export async function adsSenderRevisions(tenantId: string, rows: AdsNumberRow[], sendingEnabled: boolean) {
  const identities = sendingEnabled ? await resolveSendIdentities(tenantId, rows.filter(row => row.status === "ACTIVE").map(row => row.id)) : new Map();
  return new Map(rows.map(row => [row.id, senderRevision(tenantId, row, identities.get(row.id), sendingEnabled)]));
}
export async function adsNumberOptions(scope: WhatsAppAdsScope, actor: WhatsAppAdsActor) {
  // Existing number service repairs only the primary mirror, never a provider or ad.
  const rows = (await listNumbers(scope.tenantId)).filter(row => visibleAdsNumber(actor, row.id));
  const revisions = await adsSenderRevisions(scope.tenantId, rows, actor.features.channelWhatsApp);
  return rows.map(row => {
    const revision = revisions.get(row.id) ?? null;
    const digits = row.displayPhoneNumber?.replace(/\D/g, "") ?? "";
    const hidden = actor.customRole?.maskPhone === true;
    return { id: row.id, phoneNumberId: row.phoneNumberId, label: hidden ? "WhatsApp number" : row.label,
      displayPhoneNumber: hidden && row.displayPhoneNumber ? maskPhone(row.displayPhoneNumber) : row.displayPhoneNumber,
      isPrimary: row.isPrimary, status: row.status, available: revision !== null,
      reason: revision ? null : row.status !== "ACTIVE" ? "This number is disabled." : "Connect and verify this WhatsApp number before saving an ad setup.",
      senderRevision: actor.canManage ? revision : null, testPhoneNumber: !hidden && revision && /^[1-9]\d{6,14}$/.test(digits) ? digits : null };
  });
}
