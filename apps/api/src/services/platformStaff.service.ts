import crypto from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  PlatformRole,
  UserRole,
  UserStatus,
} from "@nexaflow/shared";
import { invalidateAuthContext } from "../lib/redis";
import { authService } from "./auth.service";
import { sendEmail } from "./email.service";

// Platform staff = platform operators. In this data model the platform's own
// SuperAdmins belong to a real "platform tenant" (seeded), so staff are
// SUPER_ADMIN users scoped to that tenant — the acting admin's own tenant.
// Least privilege is represented by User.platformRole while the stable outer
// role remains SUPER_ADMIN. The RBAC layer classifies every control-plane
// mutation and defaults unknown mutations to owner-only.
//
// Scoping to the platform tenant (rather than tenantId=null) means the existing
// compound unique @@unique([email, tenantId]) is a real DB backstop against
// duplicate accounts, and audits reference a valid tenant.

const WEB_URL = process.env.WEB_URL ?? "http://localhost:3000";

const PLATFORM_ROLE = UserRole.SUPER_ADMIN;
export const DEFAULT_PLATFORM_STAFF_SEATS = 10;

export const PLATFORM_OPERATOR_ROLES = [
  PlatformRole.OWNER,
  PlatformRole.OPERATIONS,
  PlatformRole.FINANCE,
  PlatformRole.SUPPORT,
  PlatformRole.AUDITOR,
] as const;

/** Statuses a platform admin can be moved between via this API. */
export const PLATFORM_STAFF_STATUSES = [
  UserStatus.ACTIVE,
  UserStatus.SUSPENDED,
] as const;

const staffSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  platformRole: true,
  status: true,
  emailVerified: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

type StaffRow = Prisma.UserGetPayload<{ select: typeof staffSelect }>;

export interface PlatformStaffPublic {
  id: string;
  email: string;
  name: string;
  status: string;
  platformRole: PlatformRole;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface InvitedPlatformStaffPublic extends PlatformStaffPublic {
  invitationSent: boolean;
}

export interface PlatformStaffRoster {
  staff: PlatformStaffPublic[];
  /** How many platform admins are currently ACTIVE (drives the lockout guard). */
  activeCount: number;
  activeOwnerCount: number;
  seatPolicy: {
    maxSeats: number;
    occupiedSeats: number;
    availableSeats: number;
  };
}

export function toPlatformStaffPublic(row: StaffRow): PlatformStaffPublic {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    status: row.status,
    platformRole: (row.platformRole ?? PlatformRole.OWNER) as PlatformRole,
    emailVerifiedAt: row.emailVerified?.toISOString() ?? null,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The canonical filter for a platform-staff row within the platform tenant. */
function platformWhere(tenantId: string): Prisma.UserWhereInput {
  return { tenantId, role: PLATFORM_ROLE };
}

function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

function isSerializationFailure(err: unknown): boolean {
  // P2034: transaction failed due to a write conflict or deadlock (SSI abort).
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034"
  );
}

export async function listPlatformStaff(
  tenantId: string,
): Promise<PlatformStaffRoster> {
  const [staff, activeCount, occupiedSeats, policy] = await Promise.all([
    prisma.user.findMany({
      where: platformWhere(tenantId),
      orderBy: [{ status: "asc" }, { name: "asc" }],
      select: staffSelect,
    }),
    prisma.user.count({
      where: { ...platformWhere(tenantId), status: UserStatus.ACTIVE },
    }),
    prisma.user.count({
      where: {
        ...platformWhere(tenantId),
        status: {
          in: [UserStatus.ACTIVE, UserStatus.PENDING_EMAIL_VERIFICATION],
        },
      },
    }),
    prisma.platformStaffPolicy.findUnique({ where: { tenantId } }),
  ]);
  const maxSeats = policy?.maxSeats ?? DEFAULT_PLATFORM_STAFF_SEATS;
  const publicStaff = staff.map(toPlatformStaffPublic);
  return {
    staff: publicStaff,
    activeCount,
    activeOwnerCount: publicStaff.filter(
      (member) =>
        member.status === UserStatus.ACTIVE &&
        member.platformRole === PlatformRole.OWNER,
    ).length,
    seatPolicy: {
      maxSeats,
      occupiedSeats,
      availableSeats: Math.max(0, maxSeats - occupiedSeats),
    },
  };
}

async function issueInviteToken(
  userId: string,
  tenantId: string,
): Promise<string> {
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

async function sendPlatformStaffInvite(args: {
  tenantId: string;
  email: string;
  name: string;
  inviteUrl: string;
}): Promise<void> {
  await sendEmail({
    tenantId: args.tenantId,
    to: args.email,
    subject: "You're invited as a NexaFlow platform administrator",
    text:
      `Hi ${args.name},\n\n` +
      "You've been invited to administer the NexaFlow platform.\n\n" +
      `Set your password and activate your account (link expires in 48 hours):\n${args.inviteUrl}\n\n` +
      "If you were not expecting this invitation, you can ignore this email.",
  });
}

export interface InvitePlatformStaffInput {
  email: string;
  name: string;
  platformRole: PlatformRole;
}

export async function invitePlatformStaff(args: {
  tenantId: string;
  input: InvitePlatformStaffInput;
}): Promise<InvitedPlatformStaffPublic> {
  const email = args.input.email.trim().toLowerCase();
  const password = await authService.hashPassword(
    crypto.randomBytes(48).toString("base64url"),
  );
  let staff: StaffRow;
  try {
    staff = await prisma.$transaction(
      async (tx) => {
        // A person is one account: reject an email already used anywhere.
        const existing = await tx.user.findFirst({
          where: { email },
          select: { id: true },
        });
        if (existing) {
          throw new ApiError(
            ErrorCodes.CONFLICT,
            409,
            "Email is already registered.",
          );
        }

        // Upserting the policy gives every concurrent invite/reactivation a
        // common row to contend on, while serializable isolation protects the
        // count-plus-create invariant from write skew.
        const policy = await tx.platformStaffPolicy.upsert({
          where: { tenantId: args.tenantId },
          create: {
            tenantId: args.tenantId,
            maxSeats: DEFAULT_PLATFORM_STAFF_SEATS,
          },
          update: {},
        });
        const occupiedSeats = await tx.user.count({
          where: {
            ...platformWhere(args.tenantId),
            status: {
              in: [UserStatus.ACTIVE, UserStatus.PENDING_EMAIL_VERIFICATION],
            },
          },
        });
        if (occupiedSeats >= policy.maxSeats) {
          throw new ApiError(
            ErrorCodes.QUOTA_EXCEEDED,
            409,
            `Platform staff seat limit reached (${policy.maxSeats}).`,
          );
        }

        return tx.user.create({
          data: {
            tenantId: args.tenantId,
            email,
            name: args.input.name.trim(),
            password,
            role: PLATFORM_ROLE,
            platformRole: args.input.platformRole,
            status: UserStatus.PENDING_EMAIL_VERIFICATION,
          },
          select: staffSelect,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    // Race backstop: the compound unique ([email, tenantId]) fired because a
    // concurrent invite created the same account between the check and here.
    if (isUniqueViolation(error)) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "Email is already registered.",
      );
    }
    if (isSerializationFailure(error)) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "Another platform seat change conflicted; please retry.",
      );
    }
    throw error;
  }

  let invitationSent = false;
  try {
    const inviteUrl = await issueInviteToken(staff.id, args.tenantId);
    await sendPlatformStaffInvite({
      tenantId: args.tenantId,
      email: staff.email,
      name: staff.name,
      inviteUrl,
    });
    invitationSent = true;
  } catch (error) {
    console.warn(
      "[platform-staff] invite delivery failed; can be re-invited:",
      error instanceof Error ? error.message : String(error),
    );
  }

  return { ...toPlatformStaffPublic(staff), invitationSent };
}

export interface UpdatePlatformStaffInput {
  name?: string;
  status?: "ACTIVE" | "SUSPENDED";
  platformRole?: PlatformRole;
}

export async function updatePlatformStaff(args: {
  tenantId: string;
  actorUserId: string;
  staffId: string;
  input: UpdatePlatformStaffInput;
}): Promise<PlatformStaffPublic> {
  if (
    args.staffId === args.actorUserId &&
    (args.input.status !== undefined || args.input.platformRole !== undefined)
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "You cannot change your own status or platform role here.",
    );
  }

  // The lockout guard (never suspend the last ACTIVE admin) is a check-then-act
  // that must be atomic against a concurrent mutual-suspend, so the count + the
  // update run in ONE serializable transaction — Postgres SSI aborts the losing
  // side of a write-skew rather than letting both suspensions through.
  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        const staff = await tx.user.findFirst({
          where: { id: args.staffId, ...platformWhere(args.tenantId) },
          select: staffSelect,
        });
        if (!staff) {
          throw new ApiError(
            ErrorCodes.NOT_FOUND,
            404,
            "Platform admin not found.",
          );
        }
        const suspending =
          args.input.status === UserStatus.SUSPENDED &&
          staff.status === UserStatus.ACTIVE;
        if (suspending) {
          const otherActive = await tx.user.count({
            where: {
              ...platformWhere(args.tenantId),
              status: UserStatus.ACTIVE,
              id: { not: staff.id },
            },
          });
          if (otherActive === 0) {
            throw new ApiError(
              ErrorCodes.BAD_REQUEST,
              400,
              "Cannot suspend the last active platform admin.",
            );
          }
        }

        const effectiveCurrentRole =
          staff.platformRole ?? PlatformRole.OWNER;
        const effectiveNextRole =
          args.input.platformRole ?? effectiveCurrentRole;
        const removesActiveOwner =
          staff.status === UserStatus.ACTIVE &&
          effectiveCurrentRole === PlatformRole.OWNER &&
          (args.input.status === UserStatus.SUSPENDED ||
            effectiveNextRole !== PlatformRole.OWNER);
        if (removesActiveOwner) {
          const otherActiveOwners = await tx.user.count({
            where: {
              ...platformWhere(args.tenantId),
              id: { not: staff.id },
              status: UserStatus.ACTIVE,
              OR: [
                { platformRole: PlatformRole.OWNER },
                { platformRole: null },
              ],
            },
          });
          if (otherActiveOwners === 0) {
            throw new ApiError(
              ErrorCodes.BAD_REQUEST,
              400,
              "Cannot remove or suspend the last active platform owner.",
            );
          }
        }

        const reactivating =
          args.input.status === UserStatus.ACTIVE &&
          staff.status !== UserStatus.ACTIVE;
        if (reactivating) {
          const policy = await tx.platformStaffPolicy.upsert({
            where: { tenantId: args.tenantId },
            create: {
              tenantId: args.tenantId,
              maxSeats: DEFAULT_PLATFORM_STAFF_SEATS,
            },
            update: {},
          });
          const occupiedSeats = await tx.user.count({
            where: {
              ...platformWhere(args.tenantId),
              status: {
                in: [UserStatus.ACTIVE, UserStatus.PENDING_EMAIL_VERIFICATION],
              },
            },
          });
          if (occupiedSeats >= policy.maxSeats) {
            throw new ApiError(
              ErrorCodes.QUOTA_EXCEEDED,
              409,
              `Platform staff seat limit reached (${policy.maxSeats}).`,
            );
          }
        }
        return tx.user.update({
          where: { id: staff.id },
          data: {
            name: args.input.name?.trim(),
            status: args.input.status,
            platformRole: args.input.platformRole,
          },
          select: staffSelect,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    // Drop cached auth/session so a suspension takes effect immediately.
    await invalidateAuthContext(updated.id);
    return toPlatformStaffPublic(updated);
  } catch (error) {
    if (isSerializationFailure(error)) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "Another change to platform admins conflicted; please retry.",
      );
    }
    throw error;
  }
}

export async function updatePlatformStaffPolicy(args: {
  tenantId: string;
  maxSeats: number;
}): Promise<PlatformStaffRoster["seatPolicy"]> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const occupiedSeats = await tx.user.count({
          where: {
            ...platformWhere(args.tenantId),
            status: {
              in: [UserStatus.ACTIVE, UserStatus.PENDING_EMAIL_VERIFICATION],
            },
          },
        });
        if (args.maxSeats < occupiedSeats) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            `Seat limit cannot be lower than the ${occupiedSeats} occupied seats.`,
          );
        }
        const policy = await tx.platformStaffPolicy.upsert({
          where: { tenantId: args.tenantId },
          create: { tenantId: args.tenantId, maxSeats: args.maxSeats },
          update: { maxSeats: args.maxSeats },
        });
        return {
          maxSeats: policy.maxSeats,
          occupiedSeats,
          availableSeats: Math.max(0, policy.maxSeats - occupiedSeats),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isSerializationFailure(error)) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "Another platform seat change conflicted; please retry.",
      );
    }
    throw error;
  }
}

export async function resendPlatformStaffInvite(args: {
  tenantId: string;
  staffId: string;
}): Promise<void> {
  const staff = await prisma.user.findFirst({
    where: { id: args.staffId, ...platformWhere(args.tenantId) },
    select: staffSelect,
  });
  if (!staff) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Platform admin not found.");
  }
  if (staff.status !== UserStatus.PENDING_EMAIL_VERIFICATION) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Only pending platform admins can be re-invited.",
    );
  }
  const inviteUrl = await issueInviteToken(staff.id, args.tenantId);
  await sendPlatformStaffInvite({
    tenantId: args.tenantId,
    email: staff.email,
    name: staff.name,
    inviteUrl,
  });
}
