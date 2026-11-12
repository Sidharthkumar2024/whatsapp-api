import { beforeEach, describe, expect, it, vi } from "vitest";
import { provisionDirectWorkspace } from "./directSignup.service";
import { CONFIRMED_GOOGLE_PROVIDER } from "./connectedAccounts.service";
import { hasLocalPassword } from "../lib/localPassword";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  findUser: vi.fn(),
  createTenant: vi.fn(),
  createUser: vi.fn(),
  findSubject: vi.fn(),
  createSubject: vi.fn(),
  findPlan: vi.fn(),
  createSubscription: vi.fn(),
  createAudit: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: { $transaction: mocks.transaction } }));

const input = {
  email: "Owner@Gmail.com", name: "Owner", companyName: "Shop", passwordHash: "unusable-random-hash",
  selectedPlanName: "Growth", meta: { ipAddress: "127.0.0.1", userAgent: "Test" },
};
const google = { subject: "google-subject", picture: null };
const free = {
  id: "free", name: "STARTER", displayName: "Free Forever", priceInPaisa: 0, billingCycle: "monthly",
  messageQuota: 100, contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 10, campaignLimit: 1,
};
const paid = { ...free, id: "growth", name: "GROWTH", displayName: "Growth", priceInPaisa: 399900 };
const owner = { id: "owner", email: "owner@gmail.com", role: "BUSINESS_ADMIN", tenantId: "tenant" };
const tx = {
  user: { findFirst: mocks.findUser, create: mocks.createUser },
  tenant: { create: mocks.createTenant },
  oAuthAccount: { findFirst: mocks.findSubject, create: mocks.createSubject },
  plan: { findFirst: mocks.findPlan },
  subscription: { create: mocks.createSubscription },
  auditLog: { create: mocks.createAudit },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (run) => run(tx));
  mocks.findUser.mockResolvedValue(null);
  mocks.findSubject.mockResolvedValue(null);
  mocks.findPlan.mockResolvedValueOnce(free).mockResolvedValueOnce(paid);
  mocks.createTenant.mockResolvedValue({ id: "tenant" });
  mocks.createUser.mockResolvedValue(owner);
  mocks.createSubscription.mockResolvedValue({ id: "subscription" });
});

describe("direct workspace provisioning", () => {
  it("activates a Google-verified owner and only the zero-price plan in one serializable transaction", async () => {
    await expect(provisionDirectWorkspace({ ...input, google })).resolves.toMatchObject({ kind: "created", requestedPlan: paid, freePlan: free });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.findUser).toHaveBeenCalledWith({ where: { email: "owner@gmail.com" } });
    expect(mocks.findPlan).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { name: "STARTER", priceInPaisa: 0 } }));
    expect(mocks.createTenant).toHaveBeenCalledWith({ data: expect.objectContaining({ name: "Shop", type: "DIRECT", campaignLimit: 1 }) });
    expect(mocks.createUser).toHaveBeenCalledWith({ data: expect.objectContaining({
      email: "owner@gmail.com", role: "BUSINESS_ADMIN", status: "ACTIVE", emailVerified: expect.any(Date),
    }) });
    expect(hasLocalPassword(mocks.createUser.mock.calls[0][0].data.password)).toBe(false);
    expect(mocks.createSubject).toHaveBeenCalledWith({ data: expect.objectContaining({
      provider: CONFIRMED_GOOGLE_PROVIDER, providerAccountId: google.subject, userId: owner.id,
    }) });
    expect(mocks.createSubscription).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "tenant", planId: "free" }) });
    expect(JSON.parse(mocks.createAudit.mock.calls[0][0].data.newValues)).toMatchObject({
      method: "google", requestedPlan: "GROWTH", selectedPlan: { id: "free" }, subscriptionId: "subscription",
    });
  });

  it("preserves pending password resends and rejects Google even for a pending email", async () => {
    const pending = { ...owner, status: "PENDING_EMAIL_VERIFICATION" };
    mocks.findUser.mockResolvedValue(pending);
    await expect(provisionDirectWorkspace(input)).resolves.toEqual({ kind: "pending", user: pending });
    await expect(provisionDirectWorkspace({ ...input, google })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.createTenant).not.toHaveBeenCalled();
    expect(mocks.createSubject).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("rejects a subject enrolled by either provider variant and unavailable Free plans", async () => {
    mocks.findSubject.mockResolvedValueOnce({ id: "legacy-google-account" });
    await expect(provisionDirectWorkspace({ ...input, google })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.findSubject).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: { in: ["google", CONFIRMED_GOOGLE_PROVIDER] }, providerAccountId: google.subject },
    }));
    mocks.findPlan.mockReset().mockResolvedValue(null);
    await expect(provisionDirectWorkspace({ ...input, google })).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.createTenant).not.toHaveBeenCalled();
    expect(mocks.createSubscription).not.toHaveBeenCalled();
  });

  it("retries a serialization failure and recognizes the other signup instead of creating a duplicate", async () => {
    mocks.transaction.mockRejectedValueOnce({ code: "P2034" });
    mocks.findUser.mockResolvedValue({ ...owner, status: "ACTIVE" });
    await expect(provisionDirectWorkspace({ ...input, google })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.createTenant).not.toHaveBeenCalled();
  });
});
