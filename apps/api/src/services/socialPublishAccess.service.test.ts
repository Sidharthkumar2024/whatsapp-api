import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ tenant: vi.fn(), account: vi.fn(), post: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findFirst: m.tenant }, socialAccount: { findFirst: m.account }, socialPost: { findFirst: m.post } } }));
import { assertLinkedInPublishClaim, assertSocialWorkspaceActive } from "./socialPublishAccess.service";
const revision = new Date("2026-12-04T01:00:00Z");
const scope = { tenantId: "tenant-a", postId: "post-a", accountId: "member-a", authorUrn: "urn:li:person:abc", revision, accountRevision: revision };
beforeEach(() => { vi.clearAllMocks(); m.tenant.mockResolvedValue({ id: scope.tenantId }); m.account.mockResolvedValue({ id: scope.accountId }); m.post.mockResolvedValue({ id: scope.postId }); });
it("requires active workspace and parent before every external post", async () => {
  await assertSocialWorkspaceActive(scope.tenantId);
  expect(m.tenant).toHaveBeenCalledWith({ where: { id: scope.tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
});
it("binds the author, current connection revision and publishing claim to the same tenant", async () => {
  await assertLinkedInPublishClaim(scope);
  expect(m.account).toHaveBeenCalledWith({ where: { tenantId: scope.tenantId, id: scope.accountId, platform: "LINKEDIN", status: "CONNECTED", updatedAt: revision, externalId: scope.authorUrn, oauthAccessExpiresAt: { gt: expect.any(Date) } }, select: { id: true } });
  expect(m.post).toHaveBeenCalledWith({ where: { tenantId: scope.tenantId, id: scope.postId, status: "PUBLISHING", updatedAt: revision }, select: { id: true } });
});
it("does not inspect account or claim after workspace or parent revocation", async () => {
  m.tenant.mockResolvedValue(null); await expect(assertLinkedInPublishClaim(scope)).rejects.toMatchObject({ statusCode: 403 });
  expect(m.account).not.toHaveBeenCalled(); expect(m.post).not.toHaveBeenCalled();
});
it.each(["account", "post"] as const)("blocks a changed or missing %s", async resource => {
  m[resource].mockResolvedValue(null); await expect(assertLinkedInPublishClaim(scope)).rejects.toMatchObject({ statusCode: 409 });
});
