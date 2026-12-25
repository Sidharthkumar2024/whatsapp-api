import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  slots: vi.fn(), trial: vi.fn(), notify: vi.fn(),
  tenantFindUnique: vi.fn(), planFindUnique: vi.fn(), planFindMany: vi.fn(),
  userFindFirst: vi.fn(), tenantCreate: vi.fn(), userCreate: vi.fn(), subCreate: vi.fn(), auditCreate: vi.fn(),
}));
vi.mock("@nexaflow/db", () => {
  const tx = {
    user: { findFirst: m.userFindFirst, create: m.userCreate }, tenant: { create: m.tenantCreate },
    subscription: { create: m.subCreate }, auditLog: { create: m.auditCreate },
  };
  return {
    PartnerModel: { RESELLER: "RESELLER" },
    prisma: {
      tenant: { findUnique: m.tenantFindUnique },
      plan: { findUnique: m.planFindUnique, findMany: m.planFindMany },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});
vi.mock("./partnerProgram.service", () => ({ trialSlotsLeft: m.slots, trialSubscriptionFields: m.trial, recordPartnerActivationDeadline: vi.fn() }));
vi.mock("./partnerDomainSleep.service", () => ({ notifyPartnerOwners: m.notify }));

import { partnerSignupsOpen, provisionPartnerTrialWorkspace, signupPlanFor, SIGNUPS_CLOSED, SIGNUPS_FULL } from "./partnerSignup.service";

const partner = { id: "p1", name: "Acme", status: "ACTIVE", domainAsleepSince: null, branding: null };
const plan = { id: "plan-full", name: "PRO", displayName: "Pro", priceInPaisa: 100, billingCycle: "annual", messageQuota: 1000, contactLimit: 500, agentLimit: 3, aiCreditsPerMonth: 100, campaignLimit: 10 };
const trialEndsAt = new Date("2026-11-15T00:00:00Z");
const input = { partner, email: "Owner@Biz.test", name: "Owner", companyName: "Biz", passwordHash: "hash", meta: { ipAddress: "1.1.1.1", userAgent: "t" } };

beforeEach(() => {
  vi.clearAllMocks();
  m.slots.mockResolvedValue(3);
  m.trial.mockResolvedValue({ isTrial: true, trialEndsAt, currentPeriodStart: new Date(), currentPeriodEnd: trialEndsAt });
  m.notify.mockResolvedValue(undefined);
  m.tenantFindUnique.mockResolvedValue({ partnerSignupPlanId: null, partnerModel: "BRING_YOUR_OWN_META" });
  m.planFindMany.mockResolvedValue([plan]);
  m.userFindFirst.mockResolvedValue(null);
  m.tenantCreate.mockResolvedValue({ id: "c1", name: "Biz" });
  m.userCreate.mockResolvedValue({ id: "u1", role: "BUSINESS_ADMIN", tenantId: "c1" });
  m.subCreate.mockResolvedValue({ id: "s1" });
});

describe("partnerSignupsOpen", () => {
  it("is open only for an active, awake partner with a free trial slot", async () => {
    expect(await partnerSignupsOpen(partner)).toBe(true);
    expect(await partnerSignupsOpen({ ...partner, status: "SUSPENDED" })).toBe(false);
    expect(await partnerSignupsOpen({ ...partner, domainAsleepSince: new Date() })).toBe(false);
    m.slots.mockResolvedValue(0);
    expect(await partnerSignupsOpen(partner)).toBe(false);
  });
});

describe("signupPlanFor", () => {
  it("uses the partner's choice, else the cheapest full plan", async () => {
    m.tenantFindUnique.mockResolvedValueOnce({ partnerSignupPlanId: "chosen" });
    m.planFindUnique.mockResolvedValueOnce({ id: "chosen" });
    expect(await signupPlanFor("p1")).toEqual({ id: "chosen" });
    m.tenantFindUnique.mockResolvedValueOnce({ partnerSignupPlanId: null });
    m.planFindMany.mockResolvedValueOnce([
      { id: "free", name: "STARTER", priceInPaisa: 0, billingCycle: "monthly" },
      { id: "solo", name: "SOLO", priceInPaisa: 100, billingCycle: "annual", partnerLevel: "BASIC" },
      { id: "growth-month", name: "GROWTH", priceInPaisa: 150, billingCycle: "monthly", partnerLevel: "FULL" },
      { id: "growth-year", name: "GROWTH", priceInPaisa: 900, billingCycle: "annual", partnerLevel: null },
    ]);
    expect(await signupPlanFor("p1")).toMatchObject({ id: "growth-year" });
  });
});

describe("provisionPartnerTrialWorkspace", () => {
  it("creates the business under the partner as a pending trial and tells the partner", async () => {
    const r = await provisionPartnerTrialWorkspace(input);
    expect(r.kind).toBe("created");
    expect(m.tenantCreate.mock.calls[0][0].data).toMatchObject({
      type: "BUSINESS", parentTenantId: "p1", providerOwnership: "PARTNER_OWNED", creditSource: "CUSTOMER_WALLET", contactLimit: 500,
    });
    expect(m.userCreate.mock.calls[0][0].data).toMatchObject({ email: "owner@biz.test", status: "PENDING_EMAIL_VERIFICATION", role: "BUSINESS_ADMIN", tenantId: "c1" });
    expect(m.subCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "c1", planId: "plan-full", isTrial: true, trialEndsAt });
    expect(m.notify).toHaveBeenCalledWith("p1", "New trial sign-up: Biz", expect.stringContaining("owner@biz.test"));
  });

  it("refuses when sign-ups are closed or the trial slots filled up meanwhile", async () => {
    m.slots.mockResolvedValueOnce(0);
    await expect(provisionPartnerTrialWorkspace(input)).rejects.toThrow(SIGNUPS_CLOSED);
    m.trial.mockRejectedValueOnce(new Error("cap"));
    await expect(provisionPartnerTrialWorkspace(input)).rejects.toThrow(SIGNUPS_FULL);
    expect(m.tenantCreate).not.toHaveBeenCalled();
  });

  it("resends only for a pending owner belonging to the requesting partner", async () => {
    m.userFindFirst.mockResolvedValueOnce({ id: "u0", status: "PENDING_EMAIL_VERIFICATION", tenantId: "c0" });
    expect((await provisionPartnerTrialWorkspace(input)).kind).toBe("pending");
    expect(m.userFindFirst).toHaveBeenCalledWith({ where: {
      email: "owner@biz.test", role: "BUSINESS_ADMIN", status: "PENDING_EMAIL_VERIFICATION",
      tenant: { type: "BUSINESS", parentTenantId: "p1", status: "ACTIVE" },
    } });
    m.userFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "u0" });
    await expect(provisionPartnerTrialWorkspace(input)).rejects.toMatchObject({ statusCode: 409 });
    expect(m.tenantCreate).not.toHaveBeenCalled();
  });
});
