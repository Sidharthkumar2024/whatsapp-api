import crypto from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  UserRole,
  UserStatus,
} from "@nexaflow/shared";
import { invalidateAuthContext } from "../lib/redis";
import { emitToTenant } from "../lib/realtime";
import { authService } from "./auth.service";
import { loginWebOrigin } from "../lib/webOrigins";
import { buildPasswordResetEmail, sendEmail } from "./email.service";

const WEB_URL = process.env.WEB_URL ?? "http://localhost:3000";

export const BUSINESS_MEMBER_ROLES = [
  UserRole.TEAM_LEAD,
  UserRole.AGENT,
] as const;
export const BUSINESS_MEMBER_STATUSES = [
  UserStatus.ACTIVE,
  UserStatus.SUSPENDED,
] as const;

const memberSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  status: true,
  emailVerified: true,
  lastLoginAt: true,
  createdAt: true,
  assignedTeamId: true,
  assignedTeam: { select: { id: true, name: true } },
  customRole: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

type MemberRow = Prisma.UserGetPayload<{ select: typeof memberSelect }>;

export interface BusinessTeamMemberPublic {
  id: string;
  email: string;
  name: string;
  role: "TEAM_LEAD" | "AGENT";
  status: string;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  assignedTeamId: string | null;
  assignedTeam: { id: string; name: string } | null;
  customRole: { id: string; name: string } | null;
}

export interface InvitedBusinessTeamMemberPublic
  extends BusinessTeamMemberPublic {
  invitationSent: boolean;
}

export interface BusinessTeamRoster {
  members: BusinessTeamMemberPublic[];
  seats: { used: number; limit: number; unlimited: boolean };
}

export function toBusinessTeamMemberPublic(
  row: MemberRow,
): BusinessTeamMemberPublic {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as "TEAM_LEAD" | "AGENT",
    status: row.status,
    emailVerifiedAt: row.emailVerified?.toISOString() ?? null,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    assignedTeamId: row.assignedTeamId,
    assignedTeam: row.assignedTeam,
    customRole: row.customRole ?? null,
  };
}

export function canManageBusinessMember(
  actorRole: UserRole,
  targetRole: UserRole,
): boolean {
  if (actorRole === UserRole.BUSINESS_ADMIN) {
    return BUSINESS_MEMBER_ROLES.includes(
      targetRole as (typeof BUSINESS_MEMBER_ROLES)[number],
    );
  }
  return actorRole === UserRole.TEAM_LEAD && targetRole === UserRole.AGENT;
}

async function assertTeam(tenantId: string, teamId: string | null | undefined) {
  if (!teamId) return null;
  const team = await prisma.team.findFirst({
    where: { id: teamId, tenantId },
    select: { id: true, name: true },
  });
  if (!team) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Selected team was not found.");
  }
  return team;
}

async function requireMemberCustomRole(tenantId: string, customRoleId: string, baseRole?: UserRole) {
  const customRole = await prisma.customRole.findFirst({
    where: { id: customRoleId, tenantId },
    select: { id: true, baseRole: true },
  });
  if (!customRole) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Role not found.");
  if (baseRole !== undefined && baseRole !== customRole.baseRole) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This role is built on a different base role.");
  }
  return customRole;
}

/** Runs in the same transaction as the change, so two invites can't share the last seat. */
async function assertAgentSeatAvailable(tenantId: string, db: Prisma.TransactionClient): Promise<void> {
  await db.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
  const [tenant, used] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: { agentLimit: true },
    }),
    db.user.count({
      where: {
        tenantId,
        role: UserRole.AGENT,
        status: {
          in: [UserStatus.ACTIVE, UserStatus.PENDING_EMAIL_VERIFICATION],
        },
      },
    }),
  ]);
  if (!tenant || tenant.agentLimit <= 0 || used < tenant.agentLimit) return;
  throw new ApiError(
    ErrorCodes.QUOTA_EXCEEDED,
    402,
    `Agent seat limit reached (${used}/${tenant.agentLimit}). Upgrade the plan or suspend an unused seat.`,
  );
}

export async function listBusinessTeamMembers(
  tenantId: string,
): Promise<BusinessTeamRoster> {
  const [members, tenant, used] = await Promise.all([
    prisma.user.findMany({
      where: { tenantId, role: { in: [...BUSINESS_MEMBER_ROLES] } },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      select: memberSelect,
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { agentLimit: true },
    }),
    prisma.user.count({
      where: {
        tenantId,
        role: UserRole.AGENT,
        status: {
          in: [UserStatus.ACTIVE, UserStatus.PENDING_EMAIL_VERIFICATION],
        },
      },
    }),
  ]);
  const limit = tenant?.agentLimit ?? 0;
  return {
    members: members.map(toBusinessTeamMemberPublic),
    seats: { used, limit, unlimited: limit <= 0 },
  };
}

async function issueInviteToken(userId: string, tenantId: string) {
  const { raw, hash } = authService.generateUrlSafeToken();
  await prisma.passwordResetToken.create({
    data: {
      userId,
      tenantId,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    },
  });
  return `${WEB_URL}/reset-password?token=${raw}&invite=1`;
}

async function sendBusinessTeamInvite(args: {
  tenantId: string;
  email: string;
  name: string;
  role: UserRole;
  inviteUrl: string;
}): Promise<void> {
  const roleLabel = args.role === UserRole.TEAM_LEAD ? "Team Lead" : "Agent";
  await sendEmail({
    tenantId: args.tenantId,
    to: args.email,
    subject: `You're invited to join the team as ${roleLabel}`,
    text:
      `Hi ${args.name},\n\n` +
      `You've been invited to join the account as ${roleLabel}.\n\n` +
      `Set your password and activate your account (link expires in 48 hours):\n${args.inviteUrl}\n\n` +
      "If you were not expecting this invitation, you can ignore this email.",
  });
}

export interface InviteBusinessMemberInput {
  email: string;
  name: string;
  role: "TEAM_LEAD" | "AGENT";
  assignedTeamId?: string | null;
  customRoleId?: string | null;
}

export async function inviteBusinessTeamMember(args: {
  tenantId: string;
  actorRole: UserRole;
  input: InviteBusinessMemberInput;
}): Promise<InvitedBusinessTeamMemberPublic> {
  const role = args.input.role as UserRole;
  if (
    args.actorRole === UserRole.TEAM_LEAD &&
    role !== UserRole.AGENT
  ) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "Team leads can invite agents only.",
    );
  }
  if (args.input.customRoleId && args.actorRole !== UserRole.BUSINESS_ADMIN) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only a business admin can assign a custom role.");
  }
  await assertTeam(args.tenantId, args.input.assignedTeamId);
  const customRole = args.input.customRoleId
    ? await requireMemberCustomRole(args.tenantId, args.input.customRoleId, role)
    : null;

  const email = args.input.email.trim().toLowerCase();
  const existing = await prisma.user.findFirst({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Email is already registered.");
  }

  const password = await authService.hashPassword(
    crypto.randomBytes(48).toString("base64url"),
  );
  const member = await prisma.$transaction(async (tx) => {
    if (role === UserRole.AGENT) await assertAgentSeatAvailable(args.tenantId, tx);
    return tx.user.create({ data: {
      tenantId: args.tenantId,
      email,
      name: args.input.name.trim(),
      password,
      role,
      status: UserStatus.PENDING_EMAIL_VERIFICATION,
      assignedTeamId: args.input.assignedTeamId || null,
      ...(customRole && { customRoleId: customRole.id }),
    }, select: memberSelect });
  });

  let invitationSent = false;
  try {
    const inviteUrl = await issueInviteToken(member.id, args.tenantId);
    await sendBusinessTeamInvite({
      tenantId: args.tenantId,
      email: member.email,
      name: member.name,
      role,
      inviteUrl,
    });
    invitationSent = true;
  } catch (error) {
    console.warn(
      "[team] invitation delivery failed; member can be re-invited:",
      error instanceof Error ? error.message : String(error),
    );
  }

  return { ...toBusinessTeamMemberPublic(member), invitationSent };
}

export interface UpdateBusinessMemberInput {
  name?: string;
  role?: "TEAM_LEAD" | "AGENT";
  status?: "ACTIVE" | "SUSPENDED";
  assignedTeamId?: string | null;
  /** Custom role (ADR-073). Setting one also sets the member's base role. */
  customRoleId?: string | null;
}

export async function updateBusinessTeamMember(args: {
  tenantId: string;
  actorUserId: string;
  actorRole: UserRole;
  memberId: string;
  input: UpdateBusinessMemberInput;
}): Promise<BusinessTeamMemberPublic> {
  if (args.memberId === args.actorUserId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "You cannot change your own role or status here.",
    );
  }
  const member = await prisma.user.findFirst({
    where: { id: args.memberId, tenantId: args.tenantId },
    select: memberSelect,
  });
  if (
    !member ||
    !canManageBusinessMember(args.actorRole, member.role as UserRole)
  ) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team member not found.");
  }
  if (args.actorRole === UserRole.TEAM_LEAD && (args.input.role !== undefined || args.input.customRoleId !== undefined)) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "Only a business admin can change member roles.",
    );
  }
  if (args.input.assignedTeamId !== undefined) {
    await assertTeam(args.tenantId, args.input.assignedTeamId);
  }
  // A custom role decides the base role; a plain role change drops the
  // custom role so a member never keeps rules built for another base.
  let customRoleId: string | null | undefined;
  if (args.input.customRoleId) {
    const custom = await requireMemberCustomRole(args.tenantId, args.input.customRoleId, args.input.role as UserRole | undefined);
    args.input.role = custom.baseRole as "TEAM_LEAD" | "AGENT";
    customRoleId = custom.id;
  } else if (args.input.customRoleId === null) {
    customRoleId = null;
  } else if (args.input.role !== undefined && args.input.role !== member.role) {
    customRoleId = null;
  }
  const holdsSeat = (role: string, status: string) => role === UserRole.AGENT && status !== UserStatus.SUSPENDED;
  const needsSeat = holdsSeat(args.input.role ?? member.role, args.input.status ?? member.status) && !holdsSeat(member.role, member.status);
  const suspending = args.input.status === UserStatus.SUSPENDED && member.status !== UserStatus.SUSPENDED;

  const { updated, released } = await prisma.$transaction(async (tx) => {
    if (needsSeat) await assertAgentSeatAvailable(args.tenantId, tx);
    const updated = await tx.user.update({
    where: { id: member.id },
    data: {
      name: args.input.name?.trim(),
      role: args.input.role,
      customRoleId,
      status: args.input.status,
      assignedTeamId:
        args.input.assignedTeamId === undefined
          ? undefined
          : args.input.assignedTeamId || null,
    },
    select: memberSelect,
    });
    // Nobody would see new messages in a suspended member's open chats, so
    // they go back to Unassigned and are routed again on the next message.
    const { count: released } = suspending
      ? await tx.conversation.updateMany({ where: { tenantId: args.tenantId, agentId: member.id, isActive: true }, data: { agentId: null } })
      : { count: 0 };
    return { updated, released };
  });
  await invalidateAuthContext(updated.id);
  if (released) emitToTenant(args.tenantId, "conversation:assigned", {});
  return toBusinessTeamMemberPublic(updated);
}

export async function resendBusinessTeamInvite(args: {
  tenantId: string;
  actorRole: UserRole;
  memberId: string;
}): Promise<void> {
  const member = await prisma.user.findFirst({
    where: { id: args.memberId, tenantId: args.tenantId },
    select: memberSelect,
  });
  if (
    !member ||
    !canManageBusinessMember(args.actorRole, member.role as UserRole)
  ) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team member not found.");
  }
  if (member.status !== UserStatus.PENDING_EMAIL_VERIFICATION) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Only pending members can be re-invited.",
    );
  }
  const inviteUrl = await issueInviteToken(member.id, args.tenantId);
  await sendBusinessTeamInvite({
    tenantId: args.tenantId,
    email: member.email,
    name: member.name,
    role: member.role as UserRole,
    inviteUrl,
  });
}

export async function sendBusinessMemberPasswordReset(tenantId: string, memberId: string): Promise<void> {
  const member = await prisma.user.findFirst({
    where: { id: memberId, tenantId, role: { in: [...BUSINESS_MEMBER_ROLES] }, status: UserStatus.ACTIVE },
    select: { id: true, email: true },
  });
  if (!member) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active team member not found.");
  const { raw, hash } = authService.generateUrlSafeToken();
  await prisma.passwordResetToken.create({
    data: { userId: member.id, tenantId, tokenHash: hash, expiresAt: new Date(Date.now() + 30 * 60 * 1000) },
  });
  try {
    const resetUrl = `${loginWebOrigin()}/reset-password?token=${raw}`;
    await sendEmail({ ...buildPasswordResetEmail(member.email, resetUrl), authentication: true });
  } catch {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Could not send the password reset email.");
  }
}
