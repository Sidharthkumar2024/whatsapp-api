import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions } from "@nexaflow/shared";
import { platformRoleCanAccessRequest } from "../middleware/rbac";
import { isPlatformSessionActive } from "./platformSession.service";
import { assertProductEnabled } from "./productAccess.service";

export interface SocialCommentActor { tenantId: string; userId: string; authSessionVersion?: number; platformSessionId?: string }
export async function assertSocialCommentActor(actor: SocialCommentActor, db: Pick<Prisma.TransactionClient, "user"> = prisma, requireProduct = true, platformEffect = true) {
  const user = await db.user.findFirst({ where: { id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE",
    ...(actor.authSessionVersion !== undefined && { authSessionVersion: actor.authSessionVersion }), tenant: { status: "ACTIVE" } },
    select: { role: true, platformRole: true, customRole: { select: { tenantId: true, permissions: true } },
      tenant: { select: { parentTenant: { select: { status: true } } } } } });
  const custom = user && (user.role === "TEAM_LEAD" || user.role === "AGENT") ? user.customRole : null;
  if (!user || platformEffect && user.role === "SUPER_ADMIN" && !platformRoleCanAccessRequest(user.platformRole, "POST", "/api/v1/social/comment-automation/accounts/_/rules") || user.tenant?.parentTenant && user.tenant.parentTenant.status !== "ACTIVE" ||
    !RolePermissions[user.role]?.includes(Permissions.SOCIAL_MANAGE) ||
    custom && (custom.tenantId !== actor.tenantId || !custom.permissions.includes(Permissions.SOCIAL_MANAGE)) ||
    actor.platformSessionId && !await isPlatformSessionActive(actor.platformSessionId, actor.userId, actor.authSessionVersion ?? 0)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Social reply permissions changed. Review this workspace and authorization.");
  }
  // Uses the existing global → partner → customer → expiry → legacy resolver.
  // There is no new price, entitlement or permissive fallback for this slice.
  if (requireProduct) await assertProductEnabled(actor.tenantId, "social_scheduling");
  return user;
}
