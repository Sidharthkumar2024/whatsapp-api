import { beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
const m = vi.hoisted(() => ({ user: vi.fn(), session: vi.fn(), product: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: m.user } } }));
vi.mock("./platformSession.service", () => ({ isPlatformSessionActive: m.session }));
vi.mock("./productAccess.service", () => ({ assertProductEnabled: m.product }));
import { assertSocialCommentActor } from "./socialCommentActor.service";
const actor = { tenantId: "tenant-a", userId: "owner", authSessionVersion: 4, platformSessionId: "session" };
beforeEach(() => { vi.resetAllMocks(); m.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null, tenant: { parentTenant: null } }); m.session.mockResolvedValue(true); m.product.mockResolvedValue({ enabled: true }); });
it("requires exact active actor, active tenant, normal session and existing Social product", async () => {
  await assertSocialCommentActor(actor);
  expect(m.user).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "owner", tenantId: "tenant-a", status: "ACTIVE", authSessionVersion: 4, tenant: { status: "ACTIVE" } } }));
  expect(m.product).toHaveBeenCalledExactlyOnceWith("tenant-a", "social_scheduling"); expect(m.session).toHaveBeenCalledExactlyOnceWith("session", "owner", 4);
});
it.each(["inactive", "parent", "role", "session"])("fails closed for revoked %s", async changed => {
  if (changed === "inactive") m.user.mockResolvedValue(null);
  if (changed === "parent") m.user.mockResolvedValue({ role: "BUSINESS_ADMIN", tenant: { parentTenant: { status: "SUSPENDED" } } });
  if (changed === "role") m.user.mockResolvedValue({ role: "AGENT", customRole: { tenantId: "tenant-a", permissions: [Permissions.SOCIAL_MANAGE] }, tenant: { parentTenant: null } });
  if (changed === "session") m.session.mockResolvedValue(false);
  await expect(assertSocialCommentActor(actor)).rejects.toMatchObject({ statusCode: 403 }); expect(m.product).not.toHaveBeenCalled();
});
it.each(["expired", "disabled", "not-seeded"])("propagates the product resolver's %s denial without legacy fallback", async changed => {
  m.product.mockRejectedValue(new ApiError(changed === "not-seeded" ? ErrorCodes.NOT_FOUND : ErrorCodes.FORBIDDEN, changed === "not-seeded" ? 404 : 403, "Unavailable"));
  await expect(assertSocialCommentActor(actor)).rejects.toBeDefined();
});
it("does not change existing upload-only OAuth's product requirement", async () => {
  await assertSocialCommentActor(actor, undefined, false); expect(m.product).not.toHaveBeenCalled(); expect(m.session).toHaveBeenCalledOnce();
});

it.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("platform %s can read overview but cannot perform new comment effects or safe stops", async platformRole => {
  m.user.mockResolvedValue({ role: "SUPER_ADMIN", platformRole, customRole: null, tenant: { parentTenant: null } });
  await expect(assertSocialCommentActor(actor, undefined, true, false)).resolves.toBeDefined();
  await expect(assertSocialCommentActor(actor)).rejects.toMatchObject({ statusCode: 403 });
  await expect(assertSocialCommentActor(actor, undefined, false)).rejects.toMatchObject({ statusCode: 403 });
});
it.each(["OWNER", null])("platform %s retains current Owner comment authority", async platformRole => { m.user.mockResolvedValue({ role: "SUPER_ADMIN", platformRole, tenant: { parentTenant: null } }); await expect(assertSocialCommentActor(actor)).resolves.toBeDefined(); });
it("does not change legacy upload-only OAuth platform authority", async () => { m.user.mockResolvedValue({ role: "SUPER_ADMIN", platformRole: "FINANCE", tenant: { parentTenant: null } }); await expect(assertSocialCommentActor(actor, undefined, false, false)).resolves.toBeDefined(); expect(m.product).not.toHaveBeenCalled(); });
it("the current role is checked again after a platform Owner is downgraded", async () => { m.user.mockResolvedValue({ role: "SUPER_ADMIN", platformRole: "OWNER", tenant: { parentTenant: null } }); await assertSocialCommentActor({ tenantId: actor.tenantId, userId: actor.userId }); m.user.mockResolvedValue({ role: "SUPER_ADMIN", platformRole: "FINANCE", tenant: { parentTenant: null } }); await expect(assertSocialCommentActor({ tenantId: actor.tenantId, userId: actor.userId })).rejects.toMatchObject({ statusCode: 403 }); });
