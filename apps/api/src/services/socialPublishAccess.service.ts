import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export async function assertSocialWorkspaceActive(tenantId: string) {
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE",
    OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!tenant) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Social publishing is unavailable for this workspace.");
}

/** Uploads can take time. Recheck the exact connection and claim before posting. */
export async function assertLinkedInPublishClaim(scope: { tenantId: string; postId: string; revision: Date; accountId: string; accountRevision: Date; authorUrn: string }) {
  await assertSocialWorkspaceActive(scope.tenantId);
  const [account, post] = await Promise.all([
    prisma.socialAccount.findFirst({ where: { tenantId: scope.tenantId, id: scope.accountId, platform: "LINKEDIN", status: "CONNECTED",
      updatedAt: scope.accountRevision, externalId: scope.authorUrn, oauthAccessExpiresAt: { gt: new Date() } }, select: { id: true } }),
    prisma.socialPost.findFirst({ where: { tenantId: scope.tenantId, id: scope.postId, status: "PUBLISHING", updatedAt: scope.revision }, select: { id: true } }),
  ]);
  if (!account || !post) throw new ApiError(ErrorCodes.CONFLICT, 409, "Publishing access or ownership changed.");
}
