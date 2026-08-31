import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformRole } from "@nexaflow/shared";

const mocks = vi.hoisted(() => {
  class FakePrismaError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return {
    userCount: vi.fn(),
    userFindFirst: vi.fn(),
    userFindMany: vi.fn(),
    userCreate: vi.fn(),
    userUpdate: vi.fn(),
    policyFindUnique: vi.fn(),
    policyUpsert: vi.fn(),
    passwordResetCreate: vi.fn(),
    transaction: vi.fn(),
    sendEmail: vi.fn(),
    invalidateAuthContext: vi.fn(),
    FakePrismaError,
  };
});

vi.mock("@nexaflow/db", () => ({
  prisma: {
    user: {
      count: mocks.userCount,
      findFirst: mocks.userFindFirst,
      findMany: mocks.userFindMany,
      create: mocks.userCreate,
      update: mocks.userUpdate,
    },
    passwordResetToken: { create: mocks.passwordResetCreate },
    platformStaffPolicy: {
      findUnique: mocks.policyFindUnique,
      upsert: mocks.policyUpsert,
    },
    $transaction: mocks.transaction,
  },
  Prisma: {
    PrismaClientKnownRequestError: mocks.FakePrismaError,
    TransactionIsolationLevel: { Serializable: "Serializable" },
  },
}));
vi.mock("../lib/redis", () => ({
  invalidateAuthContext: mocks.invalidateAuthContext,
}));
vi.mock("./email.service", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("./auth.service", () => ({
  authService: {
    hashPassword: vi.fn(async () => "hashed-password"),
    generateUrlSafeToken: vi.fn(() => ({ raw: "raw-token", hash: "token-hash" })),
  },
}));

import {
  invitePlatformStaff,
  listPlatformStaff,
  resendPlatformStaffInvite,
  toPlatformStaffPublic,
  updatePlatformStaff,
  updatePlatformStaffPolicy,
} from "./platformStaff.service";

const TENANT = "platform_tenant";

function dbStaff(overrides: Record<string, unknown> = {}) {
  return {
    id: "staff_1",
    email: "ops@nexaflow.dev",
    name: "Ops One",
    role: "SUPER_ADMIN",
    platformRole: "OWNER",
    status: "ACTIVE",
    emailVerified: new Date("2026-08-01T00:00:00.000Z"),
    lastLoginAt: null,
    createdAt: new Date("2026-07-01T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFindFirst.mockResolvedValue(null);
  mocks.userCount.mockResolvedValue(2);
  mocks.passwordResetCreate.mockResolvedValue({});
  mocks.policyFindUnique.mockResolvedValue(null);
  mocks.policyUpsert.mockResolvedValue({ tenantId: TENANT, maxSeats: 10 });
  mocks.sendEmail.mockResolvedValue(undefined);
  // Interactive transaction: run the callback with a tx that delegates to the
  // same user mocks, so per-method mocks drive the in-transaction behavior.
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({
      user: {
        findFirst: mocks.userFindFirst,
        count: mocks.userCount,
        create: mocks.userCreate,
        update: mocks.userUpdate,
      },
      platformStaffPolicy: {
        upsert: mocks.policyUpsert,
      },
    }),
  );
});

describe("toPlatformStaffPublic", () => {
  it("serializes dates and never exposes role/password internals", () => {
    expect(toPlatformStaffPublic(dbStaff())).toEqual({
      id: "staff_1",
      email: "ops@nexaflow.dev",
      name: "Ops One",
      status: "ACTIVE",
      platformRole: "OWNER",
      emailVerifiedAt: "2026-08-01T00:00:00.000Z",
      lastLoginAt: null,
      createdAt: "2026-07-01T00:00:00.000Z",
    });
  });
});

describe("listPlatformStaff", () => {
  it("scopes to SUPER_ADMIN in the platform tenant and reports active count", async () => {
    mocks.userFindMany.mockResolvedValue([dbStaff()]);
    mocks.userCount.mockResolvedValue(3);
    const result = await listPlatformStaff(TENANT);
    expect(result.staff).toHaveLength(1);
    expect(result.activeCount).toBe(3);
    expect(result.activeOwnerCount).toBe(1);
    expect(result.seatPolicy).toEqual({
      maxSeats: 10,
      occupiedSeats: 3,
      availableSeats: 7,
    });
    expect(mocks.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: TENANT, role: "SUPER_ADMIN" }),
      }),
    );
  });
});

describe("invitePlatformStaff", () => {
  it("rejects an already-registered email before creating an account", async () => {
    mocks.userFindFirst.mockResolvedValue({ id: "existing" });
    await expect(
      invitePlatformStaff({
        tenantId: TENANT,
        input: {
          email: "ops@nexaflow.dev",
          name: "Ops",
          platformRole: PlatformRole.SUPPORT,
        },
      }),
    ).rejects.toThrow(/already registered/i);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("creates a PENDING platform SUPER_ADMIN in the tenant and issues a scoped token", async () => {
    mocks.userCreate.mockResolvedValue(
      dbStaff({ status: "PENDING_EMAIL_VERIFICATION", emailVerified: null }),
    );
    const result = await invitePlatformStaff({
      tenantId: TENANT,
      input: {
        email: "new@nexaflow.dev",
        name: "New Op",
        platformRole: PlatformRole.OPERATIONS,
      },
    });
    expect(result.invitationSent).toBe(true);
    expect(mocks.userCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: TENANT,
          role: "SUPER_ADMIN",
          platformRole: "OPERATIONS",
          status: "PENDING_EMAIL_VERIFICATION",
        }),
      }),
    );
    expect(mocks.passwordResetCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: TENANT, tokenHash: "token-hash" }),
      }),
    );
  });

  it("maps a concurrent-insert unique violation (P2002) to a clean 409", async () => {
    mocks.userCreate.mockRejectedValue(new mocks.FakePrismaError("P2002"));
    await expect(
      invitePlatformStaff({
        tenantId: TENANT,
        input: {
          email: "race@nexaflow.dev",
          name: "Race",
          platformRole: PlatformRole.AUDITOR,
        },
      }),
    ).rejects.toThrow(/already registered/i);
  });

  it("keeps the pending account for resend when email delivery fails", async () => {
    mocks.userCreate.mockResolvedValue(
      dbStaff({ status: "PENDING_EMAIL_VERIFICATION", emailVerified: null }),
    );
    mocks.sendEmail.mockRejectedValue(new Error("smtp down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const result = await invitePlatformStaff({
      tenantId: TENANT,
      input: {
        email: "new@nexaflow.dev",
        name: "New Op",
        platformRole: PlatformRole.SUPPORT,
      },
    });
    expect(result.invitationSent).toBe(false);
    expect(mocks.passwordResetCreate).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("enforces occupied seats inside the serializable invite transaction", async () => {
    mocks.policyUpsert.mockResolvedValue({ tenantId: TENANT, maxSeats: 2 });
    mocks.userCount.mockResolvedValue(2);
    await expect(
      invitePlatformStaff({
        tenantId: TENANT,
        input: {
          email: "seat@nexaflow.dev",
          name: "No Seat",
          platformRole: PlatformRole.SUPPORT,
        },
      }),
    ).rejects.toThrow(/seat limit/i);
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "Serializable" }),
    );
  });
});

describe("updatePlatformStaff", () => {
  it("refuses to let an admin change their own status", async () => {
    await expect(
      updatePlatformStaff({
        tenantId: TENANT,
        actorUserId: "staff_1",
        staffId: "staff_1",
        input: { status: "SUSPENDED" },
      }),
    ).rejects.toThrow(/your own status/i);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("404s when the target is not a platform admin in this tenant", async () => {
    mocks.userFindFirst.mockResolvedValue(null);
    await expect(
      updatePlatformStaff({
        tenantId: TENANT,
        actorUserId: "actor",
        staffId: "ghost",
        input: { status: "SUSPENDED" },
      }),
    ).rejects.toThrow(/not found/i);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("blocks suspending the LAST active platform admin (lockout guard)", async () => {
    mocks.userFindFirst.mockResolvedValue(dbStaff({ status: "ACTIVE" }));
    mocks.userCount.mockResolvedValue(0); // no OTHER active admin
    await expect(
      updatePlatformStaff({
        tenantId: TENANT,
        actorUserId: "actor",
        staffId: "staff_1",
        input: { status: "SUSPENDED" },
      }),
    ).rejects.toThrow(/last active platform admin/i);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("runs the lockout check inside a serializable transaction", async () => {
    mocks.userFindFirst.mockResolvedValue(dbStaff({ status: "ACTIVE" }));
    mocks.userCount.mockResolvedValue(1);
    mocks.userUpdate.mockResolvedValue(dbStaff({ status: "SUSPENDED" }));
    await updatePlatformStaff({
      tenantId: TENANT,
      actorUserId: "actor",
      staffId: "staff_1",
      input: { status: "SUSPENDED" },
    });
    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "Serializable" }),
    );
  });

  it("suspends when another active admin remains and drops the auth cache", async () => {
    mocks.userFindFirst.mockResolvedValue(dbStaff({ status: "ACTIVE" }));
    mocks.userCount.mockResolvedValue(1); // one other active admin
    mocks.userUpdate.mockResolvedValue(dbStaff({ status: "SUSPENDED" }));
    const result = await updatePlatformStaff({
      tenantId: TENANT,
      actorUserId: "actor",
      staffId: "staff_1",
      input: { status: "SUSPENDED" },
    });
    expect(result.status).toBe("SUSPENDED");
    expect(mocks.userUpdate).toHaveBeenCalledOnce();
    expect(mocks.invalidateAuthContext).toHaveBeenCalledWith("staff_1");
  });

  it("maps a serialization failure (P2034) to a retryable 409", async () => {
    mocks.transaction.mockRejectedValue(new mocks.FakePrismaError("P2034"));
    await expect(
      updatePlatformStaff({
        tenantId: TENANT,
        actorUserId: "actor",
        staffId: "staff_1",
        input: { status: "SUSPENDED" },
      }),
    ).rejects.toThrow(/conflicted|retry/i);
  });

  it("protects the last active owner from demotion", async () => {
    mocks.userFindFirst.mockResolvedValue(dbStaff({ platformRole: "OWNER" }));
    mocks.userCount.mockResolvedValue(0);
    await expect(
      updatePlatformStaff({
        tenantId: TENANT,
        actorUserId: "actor",
        staffId: "staff_1",
        input: { platformRole: PlatformRole.OPERATIONS },
      }),
    ).rejects.toThrow(/last active platform owner/i);
  });
});

describe("updatePlatformStaffPolicy", () => {
  it("rejects a limit below occupied active and pending seats", async () => {
    mocks.userCount.mockResolvedValue(4);
    await expect(
      updatePlatformStaffPolicy({ tenantId: TENANT, maxSeats: 3 }),
    ).rejects.toThrow(/occupied seats/i);
    expect(mocks.policyUpsert).not.toHaveBeenCalled();
  });

  it("persists a valid seat limit and returns availability", async () => {
    mocks.userCount.mockResolvedValue(4);
    mocks.policyUpsert.mockResolvedValue({ tenantId: TENANT, maxSeats: 8 });
    await expect(
      updatePlatformStaffPolicy({ tenantId: TENANT, maxSeats: 8 }),
    ).resolves.toEqual({ maxSeats: 8, occupiedSeats: 4, availableSeats: 4 });
  });
});

describe("resendPlatformStaffInvite", () => {
  it("only re-invites a PENDING admin", async () => {
    mocks.userFindFirst.mockResolvedValue(dbStaff({ status: "ACTIVE" }));
    await expect(
      resendPlatformStaffInvite({ tenantId: TENANT, staffId: "staff_1" }),
    ).rejects.toThrow(/only pending/i);
    expect(mocks.passwordResetCreate).not.toHaveBeenCalled();
  });

  it("issues a fresh token for a pending admin", async () => {
    mocks.userFindFirst.mockResolvedValue(
      dbStaff({ status: "PENDING_EMAIL_VERIFICATION", emailVerified: null }),
    );
    await resendPlatformStaffInvite({ tenantId: TENANT, staffId: "staff_1" });
    expect(mocks.passwordResetCreate).toHaveBeenCalledOnce();
    expect(mocks.sendEmail).toHaveBeenCalledOnce();
  });
});
