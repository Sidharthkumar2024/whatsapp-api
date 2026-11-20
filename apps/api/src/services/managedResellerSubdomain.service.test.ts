import { Prisma } from "@nexaflow/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindFirst: vi.fn(),
  domainFindFirst: vi.fn(),
  domainCreateMany: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => {
  const actual = await original<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      tenant: { findFirst: mocks.tenantFindFirst },
      domain: { findFirst: mocks.domainFindFirst, createMany: mocks.domainCreateMany },
      auditLog: { create: mocks.auditCreate },
      $transaction: mocks.transaction,
    },
  };
});

import { assertExternallyManagedDomain, assertUnmanagedHostname, MANAGED_RESELLER_TOKEN_PREFIX } from "../lib/resellerManagedHost";
import { getManagedResellerSubdomain, reserveManagedResellerSubdomain } from "./managedResellerSubdomain.service";

const tenantId = "reseller-workspace";
const actor = { userId: "reseller-owner" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("API_URL", "https://api.nexadly.com");
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
  vi.stubEnv("WEB_URL", "http://localhost:3000");
  mocks.tenantFindFirst.mockResolvedValue({ name: "  Déjà Vu Studio  " });
  mocks.domainFindFirst.mockResolvedValue(null);
  mocks.domainCreateMany.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation((callback) => callback({
    tenant: { findFirst: mocks.tenantFindFirst },
    domain: { findFirst: mocks.domainFindFirst, createMany: mocks.domainCreateMany },
    auditLog: { create: mocks.auditCreate },
  }));
});

afterEach(() => vi.unstubAllEnvs());

describe("managed reseller reservations", () => {
  it("returns a canonical fallback and leaves an eligible GET read-only", async () => {
    expect(await getManagedResellerSubdomain(tenantId)).toEqual({
      hostname: null,
      status: "NOT_RESERVED",
      loginUrl: "https://login.nexadly.com/login",
    });
    expect(mocks.tenantFindFirst).toHaveBeenCalledWith({
      where: {
        id: tenantId, type: "WHITE_LABEL", status: "ACTIVE", partnerModel: "RESELLER",
        partnerTier: { is: { code: "RESELLER", isActive: true, whiteLabel: false } },
      },
      select: { name: true },
    });
    expect(mocks.domainFindFirst.mock.calls[0][0].where).toMatchObject({
      tenantId, portalType: "PARTNER", verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
    });
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("does not look up or allocate a hostname outside an eligible workspace", async () => {
    mocks.tenantFindFirst.mockResolvedValue(null);
    expect(await getManagedResellerSubdomain("other-workspace")).toMatchObject({ status: "NOT_ELIGIBLE", hostname: null });
    await expect(reserveManagedResellerSubdomain("other-workspace", actor)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.domainFindFirst).not.toHaveBeenCalled();
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("only assigns managed names in the exact configured Nexadly split deployment", async () => {
    vi.stubEnv("API_URL", "https://api.nexadly.com.example.test");
    expect(await reserveManagedResellerSubdomain(tenantId, actor)).toEqual({
      hostname: null, status: "UNAVAILABLE", loginUrl: "http://localhost:3000/login",
    });
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("allocates a first-level pending alias and keeps it after the workspace is renamed", async () => {
    const reservation = await reserveManagedResellerSubdomain(tenantId, actor);
    expect(reservation).toEqual({
      hostname: "reseller-deja-vu-studio.nexadly.com",
      status: "PENDING_INFRASTRUCTURE",
      loginUrl: "https://login.nexadly.com/login",
    });
    expect(mocks.domainCreateMany).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId, domain: reservation.hostname, portalType: "PARTNER", status: "PENDING_DNS",
        cnameValue: "whatsapp.nexadly.com", verificationToken: expect.stringMatching(/^managed-reseller-v1-.+/),
      }),
      skipDuplicates: true,
    });
    expect(mocks.auditCreate.mock.calls[0][0].data).toMatchObject({
      tenantId, ...actor, action: "CREATE", resource: "ManagedResellerSubdomain", resourceId: reservation.hostname,
    });

    mocks.tenantFindFirst.mockResolvedValue({ name: "Rebranded Studio" });
    mocks.domainFindFirst.mockResolvedValue({ domain: reservation.hostname });
    expect(await reserveManagedResellerSubdomain(tenantId, actor)).toEqual(reservation);
    expect(mocks.domainCreateMany).toHaveBeenCalledTimes(1);
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("does not overwrite a taken name and keeps the fallback label within DNS limits", async () => {
    mocks.tenantFindFirst.mockResolvedValue({ name: "a".repeat(100) });
    mocks.domainCreateMany.mockResolvedValueOnce({ count: 0 });
    const reservation = await reserveManagedResellerSubdomain(tenantId, actor);
    expect(reservation.hostname).toMatch(/^reseller-a+-[a-f0-9]{10}\.nexadly\.com$/);
    expect(reservation.hostname?.split(".")[0]).toHaveLength(63);
    expect(mocks.domainCreateMany).toHaveBeenCalledTimes(2);
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("reconciles a serializable race by reading the reservation again", async () => {
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("conflict", {
      code: "P2034", clientVersion: "test",
    }));
    mocks.domainFindFirst.mockResolvedValue({ domain: "reseller-race-winner.nexadly.com" });
    expect(await reserveManagedResellerSubdomain(tenantId, actor)).toMatchObject({ hostname: "reseller-race-winner.nexadly.com" });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });
});

describe("managed reseller namespace", () => {
  it("reserves only first-level reseller names even without split configuration", () => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
    expect(() => assertUnmanagedHostname("reseller-taken.nexadly.com")).toThrow(/reserved/);
    expect(() => assertUnmanagedHostname("reseller-taken.example.test")).not.toThrow();
    expect(() => assertUnmanagedHostname("external.nexadly.com")).not.toThrow();
  });

  it("keeps managed rows out of the manual lifecycle and leaves other domains alone", () => {
    expect(() => assertExternallyManagedDomain({ verificationToken: `${MANAGED_RESELLER_TOKEN_PREFIX}proof` })).toThrow(/managed/);
    expect(() => assertExternallyManagedDomain({ verificationToken: "ordinary-proof" })).not.toThrow();
  });
});
