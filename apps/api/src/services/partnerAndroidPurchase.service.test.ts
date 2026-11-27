import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginPartnerAndroidCheckout,
  checkPartnerAndroidOrder,
  getPartnerAndroidCheckout,
  handlePaidPartnerAndroidOrder,
  reconcilePendingPartnerAndroidOrders,
  retryPartnerAndroidBuild,
} from "./partnerAndroidPurchase.service";

const mocks = vi.hoisted(() => {
  const db = {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    user: { findFirst: vi.fn() },
    tenant: { findUnique: vi.fn() },
    domain: { findFirst: vi.fn() },
    partnerAndroidOrder: {
      findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), findMany: vi.fn(),
      create: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
    },
    partnerAndroidBuild: { create: vi.fn(), updateMany: vi.fn() },
  };
  return {
    db, credential: vi.fn(), ready: vi.fn(), tax: vi.fn(), audit: vi.fn(), invoice: vi.fn(),
    checkIntent: vi.fn(), createIntent: vi.fn(), findIntent: vi.fn(),
  };
});

vi.mock("@nexaflow/db", () => ({ prisma: mocks.db }));
vi.mock("./audit.service", () => ({ logAudit: mocks.audit }));
vi.mock("./invoice.service", () => ({ createInvoiceForPartnerAndroidOrder: mocks.invoice }));
vi.mock("./customerPlanCheckoutTax.service", () => ({ getCustomerPlanCheckoutTax: mocks.tax }));
vi.mock("./platformSwiftUpiSettings.service", () => ({ loadPlatformSwiftUpiCredentials: mocks.credential }));
vi.mock("./partnerAndroidBuildConfig", () => ({ isPartnerAndroidRunnerReady: mocks.ready }));
vi.mock("./partnerMerchantClient", () => ({
  checkMerchantIntent: mocks.checkIntent, createMerchantIntent: mocks.createIntent,
  findSwiftUpiIntent: mocks.findIntent,
}));

const owner = { tenantId: "fixture-partner", userId: "fixture-owner" };
const domain = { id: "fixture-domain", domain: "portal.studio.example" };
const reference = `c${"a".repeat(24)}`;
const providerId = "fixture-provider-order";
const credentialId = "fixture-credential";
const paymentUrl = "https://checkout.example.test/pay";
const total = 3_500_000;
const input = { ...owner, expectedAmountPaise: total, idempotencyKey: "fixture-checkout-key" };
const now = () => new Date();
const merchant = { gateway: "SWIFTUPI", mode: "live" };
const quote = {
  id: reference, tenantId: owner.tenantId, createdByUserId: owner.userId, gatewayCredentialId: credentialId,
  brandDomainId: domain.id, brandDomain: domain.domain, amountPaise: total, subtotalPaise: 2_966_102,
  taxPaise: 533_898, expiresAt: new Date(Date.now() + 10 * 60_000), nextCheckAt: now(),
  status: "PENDING", gatewayOrderId: providerId, paymentUrl, createdAt: now(), paidAt: null as Date | null,
};
const paidProvider = {
  id: providerId, reference, amountInPaisa: total,
  currency: "INR", paid: true, failed: false, paymentUrl: null, live: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.db.$transaction.mockImplementation(async callback => callback(mocks.db));
  mocks.db.user.findFirst.mockResolvedValue({ id: owner.userId });
  mocks.db.tenant.findUnique.mockResolvedValue({
    domainAsleepSince: null,
    partnerTierPaidUntil: new Date(Date.now() + 86_400_000),
    partnerTier: { isActive: true, whiteLabel: true, feePaise: 1_000_000 },
    partnerSmtpConfig: { enabled: true, verifiedAt: now(), passwordCipher: "fixture-encrypted-value" },
  });
  mocks.db.domain.findFirst.mockResolvedValue(domain);
  mocks.db.partnerAndroidOrder.findFirst.mockResolvedValue(null);
  mocks.tax.mockResolvedValue({ taxBps: 1800 });
  mocks.credential.mockResolvedValue({ credentialId, value: merchant });
  mocks.ready.mockResolvedValue(true);
});

describe("White-label Android purchase", () => {
  it("requires an active owner and blocks cross-tenant order lookup", async () => {
    mocks.db.user.findFirst.mockResolvedValue(null);
    await expect(getPartnerAndroidCheckout(owner)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.db.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: owner.userId, tenantId: owner.tenantId, status: "ACTIVE" }),
    }));
    expect(mocks.ready).not.toHaveBeenCalled();
    mocks.db.user.findFirst.mockResolvedValue({ id: "other-owner" });
    await expect(checkPartnerAndroidOrder({ tenantId: "other-partner", userId: "other-owner" }, reference))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.db.partnerAndroidOrder.findFirst).toHaveBeenCalledWith({ where: { id: reference, tenantId: "other-partner" } });
    expect(mocks.checkIntent).not.toHaveBeenCalled();
  });

  it("opens no payment when readiness, verified hostname, or exact price is missing", async () => {
    await expect(beginPartnerAndroidCheckout({ ...input, expectedAmountPaise: 3_500_001 }))
      .rejects.toMatchObject({ statusCode: 409 });
    mocks.ready.mockResolvedValueOnce(false);
    await expect(beginPartnerAndroidCheckout(input)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("temporarily unavailable") });
    mocks.db.domain.findFirst.mockResolvedValueOnce(null);
    await expect(beginPartnerAndroidCheckout(input)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("verified customer domain") });
    expect(mocks.db.partnerAndroidOrder.create).not.toHaveBeenCalled();
    expect(mocks.createIntent).not.toHaveBeenCalled();
  });

  it("prices the order from platform settings, preserving the approved total and the branded domain", async () => {
    const created = { ...quote, status: "CREATED", gatewayOrderId: null, paymentUrl: null };
    mocks.db.partnerAndroidOrder.create.mockResolvedValue(created);
    mocks.db.partnerAndroidOrder.findUniqueOrThrow.mockResolvedValue(created);
    mocks.db.partnerAndroidOrder.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null).mockResolvedValue(quote);
    mocks.findIntent.mockResolvedValue(null);
    mocks.createIntent.mockResolvedValue({ ...paidProvider, paid: false, paymentUrl });
    await expect(beginPartnerAndroidCheckout(input)).resolves.toMatchObject({
      canPurchase: false, entitlement: null, order: { id: reference, amountPaise: total, checkoutUrl: paymentUrl },
    });
    expect(mocks.db.partnerAndroidOrder.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      amountPaise: total, subtotalPaise: 2_966_102, taxPaise: 533_898, brandDomainId: domain.id, brandDomain: domain.domain,
    }) });
    expect(mocks.createIntent).toHaveBeenCalledWith(merchant, expect.objectContaining({
      id: reference, amountInPaisa: total, currency: "INR",
      returnUrl: expect.stringMatching(/\/partner\/android-app\?order=c[a-z0-9]{24}$/),
    }));
    expect(mocks.db.partnerAndroidBuild.create).not.toHaveBeenCalled();
  });

  it("requires a verified partner SMTP configuration and never returns its credentials", async () => {
    mocks.db.tenant.findUnique.mockResolvedValueOnce({
      partnerTierPaidUntil: new Date(Date.now() + 86_400_000),
      partnerTier: { isActive: true, whiteLabel: true, feePaise: 1_000_000 },
      partnerSmtpConfig: { enabled: false, verifiedAt: null, passwordCipher: "fixture-encrypted-value" },
    });
    const status = await getPartnerAndroidCheckout(owner);
    expect(status).toMatchObject({ canPurchase: false, purchaseBlockReason: expect.stringContaining("Verify and enable SMTP") });
    expect(JSON.stringify(status)).not.toContain("fixture-encrypted-value");
    expect(mocks.createIntent).not.toHaveBeenCalled();
  });

  it("rejects a mismatched provider order and creates one paid entitlement and tenant-bound build on replay", async () => {
    mocks.db.partnerAndroidOrder.findFirst.mockResolvedValue(quote);
    mocks.db.partnerAndroidOrder.findUniqueOrThrow.mockResolvedValue(quote);
    mocks.checkIntent.mockResolvedValueOnce({ ...paidProvider, amountInPaisa: total - 1 });
    await expect(handlePaidPartnerAndroidOrder(reference, providerId, credentialId)).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.invoice).not.toHaveBeenCalled();
    expect(mocks.db.partnerAndroidBuild.create).not.toHaveBeenCalled();

    mocks.checkIntent.mockResolvedValueOnce(paidProvider);
    await handlePaidPartnerAndroidOrder(reference, providerId, credentialId);
    expect(mocks.invoice).toHaveBeenCalledWith(mocks.db, expect.objectContaining({ amountPaise: total, paidAt: expect.any(Date) }));
    expect(mocks.db.partnerAndroidBuild.create).toHaveBeenCalledExactlyOnceWith({ data: {
      orderId: reference, tenantId: owner.tenantId, brandDomainId: domain.id, brandDomain: domain.domain,
    } });
    expect(mocks.db.partnerAndroidOrder.update).toHaveBeenCalledWith({
      where: { id: reference },
      data: { status: "PAID", paidAt: expect.any(Date), gatewayOrderId: providerId, paymentUrl: null },
    });

    const paid = { ...quote, status: "PAID", paidAt: now(), build: { id: "fixture-build", status: "QUEUED" } };
    mocks.db.partnerAndroidOrder.findFirst.mockResolvedValue(paid);
    await handlePaidPartnerAndroidOrder(reference, providerId, credentialId);
    expect(mocks.db.partnerAndroidBuild.create).toHaveBeenCalledTimes(1);
    await expect(getPartnerAndroidCheckout(owner)).resolves.toMatchObject({
      canPurchase: false, entitlement: { orderId: reference }, order: { status: "PAID", checkoutUrl: null },
      build: { status: "QUEUED", downloadUrl: null },
    });
  });

  it("reconciles a missing callback without opening another payment", async () => {
    mocks.db.partnerAndroidOrder.findMany.mockResolvedValue([quote]);
    mocks.db.partnerAndroidOrder.updateMany.mockResolvedValue({ count: 1 });
    mocks.db.partnerAndroidOrder.findUniqueOrThrow.mockResolvedValue(quote);
    mocks.checkIntent.mockResolvedValueOnce(paidProvider);
    await reconcilePendingPartnerAndroidOrders();
    expect(mocks.checkIntent).toHaveBeenCalledWith(merchant, providerId);
    expect(mocks.db.partnerAndroidBuild.create).toHaveBeenCalledTimes(1);
    expect(mocks.createIntent).not.toHaveBeenCalled();
  });

  it("requeues a failed build on the existing paid order without a second payment", async () => {
    const failedBuild = { id: "fixture-build", status: "FAILED", brandDomainId: domain.id, brandDomain: domain.domain };
    const paid = { ...quote, status: "PAID", paidAt: now(), build: failedBuild };
    mocks.db.partnerAndroidOrder.findFirst.mockResolvedValue(paid);
    mocks.db.domain.findFirst.mockResolvedValueOnce(null);
    await expect(retryPartnerAndroidBuild(owner)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.db.partnerAndroidBuild.updateMany).not.toHaveBeenCalled();

    mocks.db.partnerAndroidOrder.findFirst.mockResolvedValueOnce(paid)
      .mockResolvedValueOnce({ ...paid, build: { ...failedBuild, status: "QUEUED" } });
    mocks.db.partnerAndroidBuild.updateMany.mockResolvedValue({ count: 1 });
    await expect(retryPartnerAndroidBuild(owner)).resolves.toMatchObject({
      entitlement: { orderId: reference }, build: { status: "QUEUED" },
    });
    expect(mocks.db.partnerAndroidBuild.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        id: failedBuild.id, tenantId: owner.tenantId, orderId: reference,
        status: "FAILED", order: { status: "PAID", paidAt: { not: null } },
      },
      data: {
        status: "QUEUED", attempts: 0, nextAttemptAt: expect.any(Date),
        leaseUntil: null, leaseToken: null, failureMessage: null,
      },
    });
    expect(mocks.createIntent).not.toHaveBeenCalled();
    expect(mocks.invoice).not.toHaveBeenCalled();
  });
});
