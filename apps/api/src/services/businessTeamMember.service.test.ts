import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  teamFindFirst: vi.fn(),
  tenantFindUnique: vi.fn(),
  userCount: vi.fn(),
  userFindFirst: vi.fn(),
  userFindMany: vi.fn(),
  userCreate: vi.fn(),
  userUpdate: vi.fn(),
  customRoleFind: vi.fn(),
  passwordResetCreate: vi.fn(),
  sendEmail: vi.fn(),
  invalidateAuthContext: vi.fn(),
  releaseChats: vi.fn(),
  emit: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const prisma = {
    $queryRaw: vi.fn(async () => []),
    $transaction: (work: (tx: unknown) => unknown) => work(prisma),
    conversation: { updateMany: mocks.releaseChats },
    team: { findFirst: mocks.teamFindFirst },
    tenant: { findUnique: mocks.tenantFindUnique },
    user: {
      count: mocks.userCount,
      findFirst: mocks.userFindFirst,
      findMany: mocks.userFindMany,
      create: mocks.userCreate,
      update: mocks.userUpdate,
    },
    passwordResetToken: { create: mocks.passwordResetCreate },
    customRole: { findFirst: mocks.customRoleFind },
  };
  return { prisma };
});
vi.mock("../lib/realtime", () => ({ emitToTenant: mocks.emit }));
vi.mock("../lib/redis", () => ({
  invalidateAuthContext: mocks.invalidateAuthContext,
}));
vi.mock("./email.service", () => ({
  sendEmail: mocks.sendEmail,
  buildPasswordResetEmail: (to: string, url: string) => ({ to, text: url }),
}));
vi.mock("./auth.service", () => ({
  authService: {
    hashPassword: vi.fn(async () => "hashed-password"),
    generateUrlSafeToken: vi.fn(() => ({ raw: "raw-token", hash: "token-hash" })),
  },
}));

import {
  canManageBusinessMember,
  inviteBusinessTeamMember,
  listBusinessTeamMembers,
  sendBusinessMemberPasswordReset,
  toBusinessTeamMemberPublic,
  updateBusinessTeamMember,
} from "./businessTeamMember.service";

function dbMember(overrides: Record<string, unknown> = {}) {
  return {
    id: "member_1",
    email: "agent@example.com",
    name: "Aarav",
    role: "AGENT",
    status: "ACTIVE",
    emailVerified: new Date("2026-08-01T00:00:00.000Z"),
    lastLoginAt: null,
    createdAt: new Date("2026-07-01T00:00:00.000Z"),
    assignedTeamId: "team_1",
    assignedTeam: { id: "team_1", name: "Support" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.teamFindFirst.mockResolvedValue({ id: "team_1", name: "Support" });
  mocks.tenantFindUnique.mockResolvedValue({ agentLimit: 5 });
  mocks.userCount.mockResolvedValue(1);
  mocks.userFindFirst.mockResolvedValue(null);
  mocks.passwordResetCreate.mockResolvedValue({});
  mocks.sendEmail.mockResolvedValue(undefined);
});

describe("business team permissions", () => {
  it("lets business admins manage both member roles", () => {
    expect(canManageBusinessMember(UserRole.BUSINESS_ADMIN, UserRole.AGENT)).toBe(true);
    expect(canManageBusinessMember(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD)).toBe(true);
  });

  it("lets team leads manage agents but not other team leads", () => {
    expect(canManageBusinessMember(UserRole.TEAM_LEAD, UserRole.AGENT)).toBe(true);
    expect(canManageBusinessMember(UserRole.TEAM_LEAD, UserRole.TEAM_LEAD)).toBe(false);
  });
});

describe("team member projection and roster", () => {
  it("serializes dates without exposing password fields", () => {
    expect(toBusinessTeamMemberPublic(dbMember())).toEqual({
      id: "member_1",
      email: "agent@example.com",
      name: "Aarav",
      role: "AGENT",
      status: "ACTIVE",
      emailVerifiedAt: "2026-08-01T00:00:00.000Z",
      lastLoginAt: null,
      createdAt: "2026-07-01T00:00:00.000Z",
      assignedTeamId: "team_1",
      assignedTeam: { id: "team_1", name: "Support" },
      customRole: null,
    });
  });

  it("returns plan seat usage with the roster", async () => {
    mocks.userFindMany.mockResolvedValue([dbMember()]);
    const result = await listBusinessTeamMembers("tenant_1");
    expect(result.seats).toEqual({ used: 1, limit: 5, unlimited: false });
    expect(result.members).toHaveLength(1);
    expect(mocks.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: "tenant_1" }),
      }),
    );
  });
});

describe("inviteBusinessTeamMember", () => {
  const customRoleId = "agent-support";
  const withRole = { email: "new@example.com", name: "New", role: "AGENT" as const, customRoleId };

  it("sets a same-workspace number-scoped custom role before issuing the email invite", async () => {
    const customRole = { id: customRoleId, name: "Support inbox" };
    mocks.customRoleFind.mockResolvedValue({ id: customRoleId, baseRole: "AGENT" });
    mocks.userCreate.mockResolvedValue(dbMember({ status: "PENDING_EMAIL_VERIFICATION", customRole }));
    await expect(inviteBusinessTeamMember({ tenantId: "tenant_1", actorRole: UserRole.BUSINESS_ADMIN, input: withRole }))
      .resolves.toMatchObject({ customRole, invitationSent: true });
    expect(mocks.customRoleFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: customRoleId, tenantId: "tenant_1" } }));
    expect(mocks.userCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: "tenant_1", customRoleId, role: "AGENT" }) }));
    expect(mocks.userCreate.mock.invocationCallOrder[0]).toBeLessThan(mocks.sendEmail.mock.invocationCallOrder[0]);
  });

  it("refuses Team Lead role assignment, another workspace's role, or a mismatched base before any invite", async () => {
    await expect(inviteBusinessTeamMember({ tenantId: "tenant_1", actorRole: UserRole.TEAM_LEAD, input: withRole }))
      .rejects.toThrow(/only a business admin/i);
    expect(mocks.customRoleFind).not.toHaveBeenCalled();
    mocks.customRoleFind.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: customRoleId, baseRole: "TEAM_LEAD" });
    await expect(inviteBusinessTeamMember({ tenantId: "tenant_1", actorRole: UserRole.BUSINESS_ADMIN, input: withRole })).rejects.toThrow(/role not found/i);
    await expect(inviteBusinessTeamMember({ tenantId: "tenant_1", actorRole: UserRole.BUSINESS_ADMIN, input: withRole })).rejects.toThrow(/different base role/i);
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("prevents a team lead from inviting another team lead", async () => {
    await expect(
      inviteBusinessTeamMember({
        tenantId: "tenant_1",
        actorRole: UserRole.TEAM_LEAD,
        input: { email: "lead@example.com", name: "Lead", role: "TEAM_LEAD" },
      }),
    ).rejects.toThrow(/agents only/i);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("enforces the agent seat limit before creating the account", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ agentLimit: 1 });
    mocks.userCount.mockResolvedValue(1);
    await expect(
      inviteBusinessTeamMember({
        tenantId: "tenant_1",
        actorRole: UserRole.BUSINESS_ADMIN,
        input: { email: "new@example.com", name: "New", role: "AGENT" },
      }),
    ).rejects.toThrow(/seat limit/i);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("reports a delivery failure while keeping the pending member available for resend", async () => {
    mocks.userCreate.mockResolvedValue(
      dbMember({
        status: "PENDING_EMAIL_VERIFICATION",
        emailVerified: null,
      }),
    );
    mocks.sendEmail.mockRejectedValue(new Error("provider unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const result = await inviteBusinessTeamMember({
      tenantId: "tenant_1",
      actorRole: UserRole.BUSINESS_ADMIN,
      input: { email: "new@example.com", name: "New", role: "AGENT" },
    });

    expect(result.invitationSent).toBe(false);
    expect(mocks.passwordResetCreate).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      "[team] invitation delivery failed; member can be re-invited:",
      "provider unavailable",
    );
    warn.mockRestore();
  });
});

describe("updateBusinessTeamMember", () => {
  it("puts a suspended member's open chats back in Unassigned", async () => {
    mocks.userFindFirst.mockResolvedValue(dbMember());
    mocks.userUpdate.mockResolvedValue(dbMember({ status: "SUSPENDED" }));
    mocks.releaseChats.mockResolvedValue({ count: 3 });
    const change = { tenantId: "tenant_1", actorUserId: "admin", actorRole: UserRole.BUSINESS_ADMIN, memberId: "member_1" };
    await updateBusinessTeamMember({ ...change, input: { status: "SUSPENDED" } });
    expect(mocks.releaseChats).toHaveBeenCalledWith({ where: { tenantId: "tenant_1", agentId: "member_1", isActive: true }, data: { agentId: null } });
    expect(mocks.emit).toHaveBeenCalledWith("tenant_1", "conversation:assigned", {});
    mocks.releaseChats.mockClear();
    await updateBusinessTeamMember({ ...change, input: { name: "New name" } });
    expect(mocks.releaseChats).not.toHaveBeenCalled();
  });

  it("asks for a seat only when the member will hold one", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ agentLimit: 1 });
    mocks.userCount.mockResolvedValue(1);
    mocks.userFindFirst.mockResolvedValue(dbMember({ status: "SUSPENDED" }));
    mocks.userUpdate.mockResolvedValue(dbMember({ role: "TEAM_LEAD" }));
    const change = { tenantId: "tenant_1", actorUserId: "admin", actorRole: UserRole.BUSINESS_ADMIN, memberId: "member_1" };
    await expect(updateBusinessTeamMember({ ...change, input: { status: "ACTIVE" } })).rejects.toMatchObject({ statusCode: 402 });
    await expect(updateBusinessTeamMember({ ...change, input: { status: "ACTIVE", role: "TEAM_LEAD" } })).resolves.toMatchObject({ role: "TEAM_LEAD" });
  });

  it("does not let a team lead mutate another team lead", async () => {
    mocks.userFindFirst.mockResolvedValue(dbMember({ role: "TEAM_LEAD" }));
    await expect(
      updateBusinessTeamMember({
        tenantId: "tenant_1",
        actorUserId: "lead_actor",
        actorRole: UserRole.TEAM_LEAD,
        memberId: "member_1",
        input: { status: "SUSPENDED" },
      }),
    ).rejects.toThrow(/not found/i);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });
});

describe("team password reset", () => {
  it("issues a hashed reset token and emails the active member in the workspace", async () => {
    mocks.userFindFirst.mockResolvedValueOnce(dbMember());
    mocks.sendEmail.mockResolvedValueOnce(undefined);
    await sendBusinessMemberPasswordReset("tenant_1", "member_1");
    expect(mocks.userFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "member_1", tenantId: "tenant_1", role: { in: ["TEAM_LEAD", "AGENT"] }, status: "ACTIVE" },
    }));
    expect(mocks.passwordResetCreate).toHaveBeenCalledWith({ data: {
      userId: "member_1", tenantId: "tenant_1", tokenHash: "token-hash", expiresAt: expect.any(Date),
    } });
    expect(mocks.sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: "agent@example.com", text: expect.stringContaining("/reset-password?token=raw-token"), authentication: true,
    }));
  });

  it("does not issue a reset token for a member outside the query scope", async () => {
    mocks.userFindFirst.mockResolvedValueOnce(null);
    await expect(sendBusinessMemberPasswordReset("tenant_1", "foreign")).rejects.toMatchObject({ message: "Active team member not found." });
    expect(mocks.passwordResetCreate).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
