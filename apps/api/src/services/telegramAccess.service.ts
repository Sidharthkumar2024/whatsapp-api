import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, type Permission, type UserRole } from "@nexaflow/shared";
import { getUserFeatures } from "./features.service";
import { assertChannelAvailable } from "./channelAvailability.service";
import { platformRoleCanAccessRequest } from "../middleware/rbac";
import { conversationScopeConditions, type ChatAccess } from "./conversationAccess";

export interface TelegramScope { tenantId: string; userId: string; impersonating?: boolean; authSessionVersion?: number; platformSessionId?: string }
export async function telegramActor(scope: TelegramScope, mode: "read" | "reply" | "manage" = "read", db: Prisma.TransactionClient = prisma, allowDisabled = false) {
  const actor = await db.user.findFirst({ where: { id: scope.userId, tenantId: scope.tenantId, status: "ACTIVE", ...(scope.authSessionVersion !== undefined ? { authSessionVersion: scope.authSessionVersion } : {}), tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] } },
    select: { role: true, platformRole: true, assignedTeamId: true, authSessionVersion: true, customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true } } } });
  const has = (p: Permission) => Boolean(actor && RolePermissions[actor.role as UserRole]?.includes(p) && (!actor.customRole || actor.customRole.tenantId === scope.tenantId && actor.customRole.permissions.includes(p)));
  const platformEffectAllowed = actor?.role !== "SUPER_ADMIN" || platformRoleCanAccessRequest(actor.platformRole, "POST", "/api/v1/telegram/outbounds");
  if (!actor || scope.platformSessionId && !await (await import("./platformSession.service")).isPlatformSessionActive(scope.platformSessionId, scope.userId, scope.authSessionVersion ?? 0) || !has(Permissions.CONVERSATION_READ) || actor.customRole?.numberIds.length || mode === "reply" && (!platformEffectAllowed || !has(Permissions.CONVERSATION_REPLY) || scope.impersonating) || mode === "manage" && (!platformEffectAllowed || !has(Permissions.INTEGRATION_MANAGE) || scope.impersonating))
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Current Telegram conversation permissions are required. WhatsApp-number restricted roles cannot access Telegram.");
  const features = await getUserFeatures(scope.tenantId, scope.userId);
  if (!allowDisabled) await assertChannelAvailable("TELEGRAM", scope.tenantId);
  if (!allowDisabled && (!features.channelTelegram || mode === "manage" && !features.integrations)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Telegram is unavailable for this account.");
  const access: ChatAccess | null = actor.customRole ? { chatScope: actor.customRole.chatScope === "assigned" ? "assigned" : actor.customRole.chatScope === "team" ? "team" : "all", teamId: actor.assignedTeamId, numberIds: actor.customRole.numberIds } : null;
  return { ...actor, features, canManage: platformEffectAllowed && has(Permissions.INTEGRATION_MANAGE) && features.integrations && !scope.impersonating, canReply: platformEffectAllowed && has(Permissions.CONVERSATION_REPLY) && !scope.impersonating, canDisconnect: platformEffectAllowed && has(Permissions.INTEGRATION_MANAGE) && !scope.impersonating, canCancel: platformEffectAllowed && has(Permissions.CONVERSATION_REPLY) && !scope.impersonating, conditions: conversationScopeConditions(actor.role, scope.userId, access) };
}
export type TelegramActor = Awaited<ReturnType<typeof telegramActor>>;
export function telegramActorFingerprint(actor: TelegramActor) {
  return createHash("sha256").update(JSON.stringify([actor.role, actor.platformRole, actor.assignedTeamId, actor.authSessionVersion, actor.customRole, actor.features.channelTelegram, actor.features.integrations, actor.canManage, actor.canReply])).digest("hex");
}
export async function assertTelegramActorCurrent(scope: TelegramScope, actor: TelegramActor, mode: "read" | "reply" | "manage" = "read", db: Prisma.TransactionClient = prisma, allowDisabled = false) {
  const next = await telegramActor(scope, mode, db, allowDisabled);
  if (telegramActorFingerprint(actor) !== telegramActorFingerprint(next)) throw new ApiError(ErrorCodes.CONFLICT, 409, "Your account access changed. Reload to continue; your draft is kept.");
  return next;
}

export async function telegramCapabilities(scope: TelegramScope) {
  const actor = await telegramActor(scope, "read", prisma, true);
  const enabled = actor.features.channelTelegram === true;
  return { enabled, reason: enabled ? null : "Telegram is disabled or is not included in this workspace's plan. Existing channels are unchanged.", canManage: enabled && actor.canManage, canReply: enabled && actor.canReply, canDisconnect: actor.canDisconnect, canCancel: actor.canCancel, text: enabled, media: false, groups: false, channels: false, scheduling: enabled };
}
