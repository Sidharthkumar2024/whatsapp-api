import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tier: vi.fn(), tiers: vi.fn(), user: vi.fn(), transaction: vi.fn(), send: vi.fn(), reserve: vi.fn(),
  createUser: vi.fn(), createTenant: vi.fn(), usedToken: vi.fn(), audit: vi.fn(),
  findApplication: vi.fn(), createApplication: vi.fn(), updateApplication: vi.fn(),
  redisGet: vi.fn(), redisSet: vi.fn(), redisDelete: vi.fn(), password: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: { partnerTier: { findFirst: mocks.tier, findMany: mocks.tiers }, user: { findFirst: mocks.user }, $transaction: mocks.transaction },
}));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({ get: mocks.redisGet, set: mocks.redisSet, del: mocks.redisDelete }),
}));
vi.mock("../lib/webOrigins", () => ({ loginWebOrigin: () => "https://login.nexadly.com" }));
vi.mock("./auth.service", () => ({
  authService: {
    generateUrlSafeToken: () => ({ raw: "A".repeat(43) }),
    hashOpaqueToken: (input: string) => createHash("sha256").update(input).digest("hex"),
    hashPassword: mocks.password,
  },
}));
vi.mock("./email.service", () => ({ sendEmail: mocks.send }));
vi.mock("./managedResellerSubdomain.service", () => ({ reserveManagedResellerSubdomainInTransaction: mocks.reserve }));

import { Prisma } from "@nexaflow/db";
import {
  activateResellerRegistration, activateWhiteLabelRegistration, listPaidWhiteLabelRegistrationTiers,
  requestResellerRegistration, requestWhiteLabelRegistration,
} from "./resellerRegistration.service";

const fixture = { name: "Alex West", email: "ALEX@EXAMPLE.TEST", company: "Agency", website: "https://example.test" };
const meta = { ipAddress: "192.0.2.10", userAgent: "Test Browser" };
const tx = {
  partnerTier: { findFirst: mocks.tier }, user: { findFirst: mocks.user, create: mocks.createUser },
  tenant: { create: mocks.createTenant }, passwordResetToken: { create: mocks.usedToken },
  partnerApplication: { findFirst: mocks.findApplication, create: mocks.createApplication, update: mocks.updateApplication },
  auditLog: { create: mocks.audit },
};

async function requestSetupLink(): Promise<string> {
  await requestResellerRegistration(fixture);
  const text = mocks.send.mock.lastCall?.[0].text as string;
  const url = new URL(text.split("\n").find((line) => line.startsWith("https://"))!);
  expect(url.origin + url.pathname).toBe("https://login.nexadly.com/reset-password");
  expect(url.searchParams.get("portal")).toBe("reseller");
  expect(url.searchParams.get("invite")).toBe("1");
  return url.searchParams.get("token")!;
}

beforeEach(() => {
  vi.resetAllMocks();
  const redis = new Map<string, string>();
  mocks.redisSet.mockImplementation(async (key: string, value: string, options: { NX?: boolean }) => {
    if (options.NX && redis.has(key)) return null;
    redis.set(key, value);
    return "OK";
  });
  mocks.redisGet.mockImplementation(async (key: string) => redis.get(key) ?? null);
  mocks.redisDelete.mockImplementation(async (key: string) => redis.delete(key));
  mocks.tier.mockResolvedValue({ id: "reseller-tier" });
  mocks.user.mockResolvedValue(null);
  mocks.createTenant.mockResolvedValue({ id: "reseller-tenant" });
  mocks.createUser.mockResolvedValue({ id: "reseller-owner" });
  mocks.findApplication.mockResolvedValue(null);
  mocks.password.mockResolvedValue("test-password-hash");
  mocks.send.mockResolvedValue(undefined);
  mocks.transaction.mockImplementation((work: (client: typeof tx) => Promise<unknown>) => work(tx));
});

describe("self-serve White-label registration", () => {
  const tierCode = "PAID_WHITE_LABEL";
  const paidTier = { code: tierCode, isActive: true, whiteLabel: true, feePaise: { gt: 0 } };

  async function requestWhiteLabelLink() {
    await requestWhiteLabelRegistration({ ...fixture, tierCode });
    const text = mocks.send.mock.lastCall?.[0].text as string;
    const url = new URL(text.split("\n").find(line => line.startsWith("https://"))!);
    expect(url.pathname).toBe("/reset-password");
    expect(url.searchParams.get("portal")).toBe("partner");
    expect(url.searchParams.get("invite")).toBe("1");
    return url.searchParams.get("token")!;
  }

  it("lists only configured active paid White-label tiers", async () => {
    const tiers = [{ code: tierCode, name: "Example White-label", feePaise: 500_000, termMonths: 12 }];
    mocks.tiers.mockResolvedValue(tiers);
    expect(await listPaidWhiteLabelRegistrationTiers()).toEqual({ tiers });
    expect(mocks.tiers).toHaveBeenCalledWith(expect.objectContaining({
      where: { isActive: true, whiteLabel: true, feePaise: { gt: 0 } },
    }));
  });

  it("creates an owner and an unpaid branded tier after email verification without an approval or reseller hostname", async () => {
    mocks.tier.mockResolvedValue({ id: "white-label-tier" });
    const token = await requestWhiteLabelLink();
    expect(token).toMatch(/^whitelabel_/);
    expect(mocks.createTenant).not.toHaveBeenCalled();
    await expect(activateResellerRegistration(token, "New password", meta)).rejects.toMatchObject({ statusCode: 401 });
    await activateWhiteLabelRegistration(token, "New password", meta);
    expect(mocks.tier).toHaveBeenCalledTimes(2);
    expect(mocks.tier).toHaveBeenCalledWith({ where: paidTier, select: { id: true } });
    const created = mocks.createTenant.mock.lastCall?.[0].data;
    expect(created).toMatchObject({
      type: "WHITE_LABEL", partnerTierId: "white-label-tier", status: "ACTIVE", partnerFirstTermPaymentRequired: true,
    });
    expect(created).not.toHaveProperty("partnerTierPaidUntil");
    expect(mocks.findApplication).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tierCode }) }));
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      partnerRole: "OWNER", emailVerified: expect.any(Date),
    }) }));
    expect(mocks.reserve).not.toHaveBeenCalled();
    await expect(activateWhiteLabelRegistration(token, "New password", meta)).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.createTenant).toHaveBeenCalledTimes(1);
  });

  it("rechecks the selected tier at activation so a withdrawn or free tier grants no access", async () => {
    const token = await requestWhiteLabelLink();
    mocks.tier.mockResolvedValue(null);
    await expect(activateWhiteLabelRegistration(token, "New password", meta)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });
});

describe("reseller registration", () => {
  it("sends one one-time link without creating a workspace or reserving DNS before verification", async () => {
    const token = await requestSetupLink();
    await requestResellerRegistration(fixture);
    expect(mocks.tier).toHaveBeenCalledWith({ where: { code: "RESELLER", isActive: true, feePaise: 0, whiteLabel: false }, select: { id: true } });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.lastCall?.[0]).toMatchObject({ to: "alex@example.test", authentication: true });
    expect(mocks.redisSet.mock.lastCall?.[0]).not.toContain(token);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it("silently accepts a registration request for an occupied email", async () => {
    mocks.user.mockResolvedValue({ id: "used-address" });
    await expect(requestResellerRegistration(fixture)).resolves.toBeUndefined();
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("rejects activation when the zero-fee tier changed after the setup link was sent", async () => {
    const token = await requestSetupLink();
    mocks.tier.mockResolvedValue(null);
    await expect(activateResellerRegistration(token, "New password", meta)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.createTenant).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it("blocks signup while the free reseller tier is unavailable", async () => {
    mocks.tier.mockResolvedValue(null);
    await expect(requestResellerRegistration(fixture)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("activates a verified owner, consumes the link and reserves the subdomain in one transaction", async () => {
    const token = await requestSetupLink();
    await activateResellerRegistration(token, "New password", meta);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.createTenant).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      type: "WHITE_LABEL", partnerModel: "RESELLER", partnerTierId: "reseller-tier", status: "ACTIVE",
      partnerFirstTermPaymentRequired: false,
    }) }));
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE", emailVerified: expect.any(Date), password: "test-password-hash",
    }) }));
    expect(mocks.usedToken).toHaveBeenCalledWith({ data: expect.objectContaining({
      userId: "reseller-owner", tenantId: "reseller-tenant", usedAt: expect.any(Date), tokenHash: createHash("sha256").update(token).digest("hex"),
    }) });
    expect(mocks.reserve).toHaveBeenCalledWith(tx, "reseller-tenant", { userId: "reseller-owner", ...meta });
    await expect(activateResellerRegistration(token, "Another password", meta)).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.createUser).toHaveBeenCalledTimes(1);
  });

  it("rejects stale links if the email was used since issuance and never changes an existing account", async () => {
    const token = await requestSetupLink();
    mocks.user.mockResolvedValue({ id: "newly-occupied" });
    await expect(activateResellerRegistration(token, "New password", meta)).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it("does not use the setup token if transaction provisioning fails", async () => {
    const token = await requestSetupLink();
    mocks.transaction.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(activateResellerRegistration(token, "New password", meta)).rejects.toThrow("database unavailable");
    expect(mocks.redisDelete).not.toHaveBeenCalled();
    await activateResellerRegistration(token, "New password", meta);
    expect(mocks.reserve).toHaveBeenCalledTimes(1);
  });

  it("retries serialization conflicts and finishes an existing pending reseller application", async () => {
    const token = await requestSetupLink();
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Retry", { code: "P2034", clientVersion: "test" }));
    mocks.findApplication.mockResolvedValue({ id: "existing-app" });
    await activateResellerRegistration(token, "New password", meta);
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.updateApplication).toHaveBeenCalledWith({
      where: { id: "existing-app" }, data: expect.objectContaining({ status: "APPROVED", partnerTenantId: "reseller-tenant" }),
    });
    expect(mocks.createApplication).not.toHaveBeenCalled();
  });
});
