import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  appFindFirst: vi.fn(), appCreate: vi.fn(), appFindUnique: vi.fn(), appUpdateMany: vi.fn(), appUpdate: vi.fn(),
  tierFindFirst: vi.fn(), userFindFirst: vi.fn(), tenantCreate: vi.fn(), userCreate: vi.fn(), tokenCreate: vi.fn(),
  sendEmail: vi.fn(),
  reserveManaged: vi.fn(),
}));

vi.mock("@nexaflow/db", async (orig) => {
  const actual = await orig<typeof import("@nexaflow/db")>();
  const app = { findFirst: m.appFindFirst, create: m.appCreate, findUnique: m.appFindUnique, updateMany: m.appUpdateMany, update: m.appUpdate };
  const tx = { partnerApplication: app, partnerTier: { findFirst: m.tierFindFirst }, tenant: { create: m.tenantCreate }, user: { create: m.userCreate, findFirst: m.userFindFirst }, passwordResetToken: { create: m.tokenCreate } };
  return {
    PartnerModel: actual.PartnerModel,
    Prisma: actual.Prisma,
    prisma: {
      partnerApplication: app,
      partnerTier: { findFirst: m.tierFindFirst },
      user: { findFirst: m.userFindFirst },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});
vi.mock("./auth.service", () => ({
  authService: { hashPassword: vi.fn(async () => "hash"), generateUrlSafeToken: () => ({ raw: "raw-token", hash: "token-hash" }) },
}));
vi.mock("./email.service", () => ({ sendEmail: m.sendEmail }));
vi.mock("./managedResellerSubdomain.service", () => ({ reserveManagedResellerSubdomainInTransaction: m.reserveManaged }));

import { approvePartnerApplication, submitPartnerApplication } from "./partnerApplication.service";

const pending = { id: "a1", status: "PENDING", email: "owner@agency.test", name: "Owner", company: "Agency", tierCode: "RESELLER" };

beforeEach(() => {
  vi.clearAllMocks();
  m.appFindFirst.mockResolvedValue(null);
  m.appCreate.mockResolvedValue({ id: "a1" });
  m.appFindUnique.mockResolvedValue(pending);
  m.appUpdateMany.mockResolvedValue({ count: 1 });
  m.tierFindFirst.mockResolvedValue({ id: "tier_reseller", code: "RESELLER" });
  m.userFindFirst.mockResolvedValue(null);
  m.tenantCreate.mockResolvedValue({ id: "t1", name: "Agency", partnerModel: "RESELLER", partnerTierId: "tier_reseller" });
  m.userCreate.mockResolvedValue({ id: "u1", email: "owner@agency.test" });
  m.sendEmail.mockResolvedValue(undefined);
  m.reserveManaged.mockResolvedValue({ hostname: "reseller-agency.nexadly.com", status: "PENDING_INFRASTRUCTURE", loginUrl: "https://login.nexadly.com/login" });
});

describe("submitPartnerApplication", () => {
  it("lower-cases the email, keeps only real tier codes and hashes the IP", async () => {
    m.tierFindFirst.mockResolvedValue(null);
    await submitPartnerApplication({ name: " A ", email: "Owner@Agency.TEST", phone: "+91 98100 00000", company: "Agency", tierCode: "MADE_UP" }, "1.2.3.4");
    const data = m.appCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ email: "owner@agency.test", name: "A", tierCode: null });
    expect(data.ipHash).toMatch(/^[0-9a-f]{32}$/);
  });

  it("returns the pending application instead of creating a second one", async () => {
    m.appFindFirst.mockResolvedValue({ id: "existing" });
    expect(await submitPartnerApplication({ name: "A", email: "owner@agency.test", phone: "1", company: "C" })).toEqual({ id: "existing", duplicate: true });
    expect(m.appCreate).not.toHaveBeenCalled();
  });
});

describe("approvePartnerApplication", () => {
  it("creates a white-label partner with a pending owner and a one-time set-password link", async () => {
    const res = await approvePartnerApplication("a1", "admin", {});
    expect(m.appUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "a1", status: "PENDING" } }));
    expect(m.tenantCreate.mock.calls[0][0].data).toMatchObject({ type: "WHITE_LABEL", partnerTierId: "tier_reseller", partnerModel: "RESELLER" });
    expect(m.userCreate.mock.calls[0][0].data).toMatchObject({ role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "PENDING_EMAIL_VERIFICATION", tenantId: "t1" });
    expect(m.tokenCreate.mock.calls[0][0].data).toMatchObject({ userId: "u1", tenantId: "t1", tokenHash: "token-hash" });
    expect(m.reserveManaged).toHaveBeenCalledWith(expect.any(Object), "t1", { userId: "admin" });
    expect(res.managedSubdomain).toMatchObject({ status: "PENDING_INFRASTRUCTURE" });
    expect(res.inviteUrl).toContain("token=raw-token&invite=1");
    expect(res.emailed).toBe(true);
  });

  it("reserves a managed name only for the reseller tier", async () => {
    expect((await approvePartnerApplication("a1", "admin", { tierCode: "REFERRAL" })).managedSubdomain).toBeNull();
    expect(m.reserveManaged).not.toHaveBeenCalled();
  });

  it("leaves the application pending when its requested tier is no longer active", async () => {
    m.tierFindFirst.mockResolvedValue(null);
    await expect(approvePartnerApplication("a1", "admin", {})).rejects.toMatchObject({ statusCode: 400 });
    expect(m.tierFindFirst).toHaveBeenCalledWith({ where: { code: "RESELLER", isActive: true }, select: { id: true } });
    expect(m.appUpdateMany).not.toHaveBeenCalled();
    expect(m.tenantCreate).not.toHaveBeenCalled();
    expect(m.sendEmail).not.toHaveBeenCalled();
  });

  it("refuses an email that already has an account", async () => {
    m.userFindFirst.mockResolvedValue({ id: "someone" });
    await expect(approvePartnerApplication("a1", "admin", {})).rejects.toMatchObject({ statusCode: 409 });
    expect(m.tenantCreate).not.toHaveBeenCalled();
  });

  it("creates nothing when another admin reviewed it first", async () => {
    m.appUpdateMany.mockResolvedValue({ count: 0 });
    await expect(approvePartnerApplication("a1", "admin", {})).rejects.toMatchObject({ statusCode: 409 });
    expect(m.tenantCreate).not.toHaveBeenCalled();
  });

  it("still approves when the email cannot be sent, and says so", async () => {
    m.sendEmail.mockRejectedValue(new Error("smtp down"));
    expect((await approvePartnerApplication("a1", "admin", {})).emailed).toBe(false);
  });
});
