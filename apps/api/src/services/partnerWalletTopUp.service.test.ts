import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginPartnerWalletTopUp, handlePaidPartnerWalletTopUp, reconcilePendingPartnerWalletTopUps,
  verifyPartnerWalletTopUp,
} from "./partnerWalletTopUp.service";

const mocks = vi.hoisted(() => {
  const db = {
    $executeRaw: vi.fn(),
    user: { findFirst: vi.fn() },
    wallet: { findUnique: vi.fn(), upsert: vi.fn() },
    paymentOrder: {
      findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
    },
  };
  return {
    db, check: vi.fn(), create: vi.fn(), find: vi.fn(),
    credential: vi.fn(), credit: vi.fn(), invoice: vi.fn(), audit: vi.fn(),
  };
});

vi.mock("@nexaflow/db", () => ({ prisma: mocks.db }));
vi.mock("./partnerCommerceTransaction", () => ({
  partnerCommerceTransaction: async (run: (tx: typeof mocks.db) => Promise<unknown>) => run(mocks.db),
}));
vi.mock("./platformSwiftUpiSettings.service", () => ({ loadPlatformSwiftUpiCredentials: mocks.credential }));
vi.mock("./audit.service", () => ({ logAudit: mocks.audit }));
vi.mock("./invoice.service", () => ({ createInvoiceForPartnerWalletTopUp: mocks.invoice }));
vi.mock("./wallet.service", () => ({ creditCapturedSwiftUpiPartnerTopUpInTransaction: mocks.credit }));
vi.mock("./partnerMerchantClient", () => ({
  checkMerchantIntent: mocks.check, createMerchantIntent: mocks.create, findSwiftUpiIntent: mocks.find,
}));

const owner = { tenantId: "fixture-partner", userId: "fixture-owner" };
const type = { gateway: "SWIFTUPI", walletType: "PARTNER_CREDIT" };
const wallet = { id: "partner-wallet", status: "ACTIVE", balanceCredits: 1000 };
const amount = 425_000;
const reference = `c${"b".repeat(24)}`;
const providerId = "topup-provider-order";
const credentialId = "platform-credential";
const merchant = { gateway: "SWIFTUPI", mode: "live" };
const paymentLink = "https://gateway.example.test/pay";
const order = {
  ...type, tenantId: owner.tenantId, walletId: wallet.id, id: reference, amount,
  walletCreditAmount: amount, currency: "INR", status: "PENDING", gatewayOrderId: providerId,
  swiftUpiCredentialId: credentialId, swiftUpiCheckoutUrl: paymentLink,
  swiftUpiExpiresAt: new Date(Date.now() + 600_000), swiftUpiNextCheckAt: new Date(),
  ledgerTransactionId: null,
};
const paid = {
  id: providerId, reference, amountInPaisa: amount, currency: "INR",
  paid: true, failed: false, paymentUrl: null, live: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.db.user.findFirst.mockResolvedValue({ id: owner.userId });
  mocks.db.wallet.findUnique.mockResolvedValue(wallet);
  mocks.db.wallet.upsert.mockResolvedValue(wallet);
  mocks.credential.mockResolvedValue({ credentialId, value: merchant });
});

describe("SwiftUPI partner wallet funding", () => {
  it("uses the active platform gateway for an exact partner wallet top-up and applies no credit when opening checkout", async () => {
    const created = { ...order, status: "CREATED", gatewayOrderId: null, swiftUpiCheckoutUrl: null };
    mocks.db.paymentOrder.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(order);
    mocks.db.paymentOrder.findFirst.mockResolvedValue(null);
    mocks.db.paymentOrder.create.mockResolvedValue(created);
    mocks.db.paymentOrder.findUniqueOrThrow.mockResolvedValue(created);
    mocks.find.mockResolvedValue(null);
    mocks.create.mockResolvedValue({ ...paid, paid: false, paymentUrl: paymentLink });
    const status = await beginPartnerWalletTopUp({ ...owner, amountPaise: amount, idempotencyKey: "top-up-fixture-key" });
    expect(status).toMatchObject({
      available: true, currency: "INR", order: { status: "PENDING", amountPaise: amount, walletCredits: amount, checkoutUrl: paymentLink },
    });
    expect(mocks.db.paymentOrder.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      ...type, amount, currency: "INR", walletCreditAmount: amount, walletId: wallet.id, swiftUpiCredentialId: credentialId,
    }) });
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(merchant, expect.objectContaining({
      id: reference, amountInPaisa: amount, currency: "INR", returnUrl: expect.stringMatching(/\/partner\/wallet\?topUpOrder=c[b]{24}$/),
    }));
    expect(mocks.credit).not.toHaveBeenCalled();
  });

  it("requires an owner bound to the checkout tenant", async () => {
    mocks.db.paymentOrder.findFirst.mockResolvedValue(null);
    await expect(verifyPartnerWalletTopUp({ tenantId: "other-partner", userId: owner.userId }, reference))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.db.paymentOrder.findFirst).toHaveBeenCalledWith({
      where: { id: reference, tenantId: "other-partner", ...type },
    });
    expect(mocks.check).not.toHaveBeenCalled();
    mocks.db.user.findFirst.mockResolvedValue(null);
    await expect(beginPartnerWalletTopUp({ ...owner, amountPaise: amount, idempotencyKey: "test" }))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("credits the original partner wallet and writes one invoice only after matching full provider capture", async () => {
    mocks.db.paymentOrder.findFirst.mockResolvedValue(order);
    mocks.db.paymentOrder.findUniqueOrThrow.mockResolvedValue(order);
    mocks.check.mockResolvedValueOnce({ ...paid, amountInPaisa: amount - 1 });
    await expect(handlePaidPartnerWalletTopUp(reference, providerId, credentialId)).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.credit).not.toHaveBeenCalled();
    expect(mocks.invoice).not.toHaveBeenCalled();

    mocks.check.mockResolvedValueOnce(paid);
    mocks.credit.mockResolvedValue({ transaction: { id: "fixture-credit" } });
    await handlePaidPartnerWalletTopUp(reference, providerId, credentialId);
    expect(mocks.credit).toHaveBeenCalledExactlyOnceWith(mocks.db, expect.objectContaining({
      walletType: "PARTNER_CREDIT", tenantId: owner.tenantId, walletId: wallet.id, amount, id: reference,
    }), providerId);
    expect(mocks.db.paymentOrder.update).toHaveBeenCalledWith({ where: { id: reference }, data: expect.objectContaining({
      status: "SUCCEEDED", ledgerTransactionId: "fixture-credit", swiftUpiCheckoutUrl: null,
    }) });
    expect(mocks.invoice).toHaveBeenCalledExactlyOnceWith(mocks.db, expect.objectContaining({ amount, paidAt: expect.any(Date) }));
    mocks.db.paymentOrder.findFirst.mockResolvedValue({ ...order, status: "SUCCEEDED", ledgerTransactionId: "fixture-credit" });
    await handlePaidPartnerWalletTopUp(reference, providerId, credentialId);
    expect(mocks.credit).toHaveBeenCalledTimes(1);
  });

  it("recovers a missing callback without making a new provider checkout", async () => {
    mocks.db.paymentOrder.findMany.mockResolvedValue([order]);
    mocks.db.paymentOrder.updateMany.mockResolvedValue({ count: 1 });
    mocks.db.paymentOrder.findUniqueOrThrow.mockResolvedValue(order);
    mocks.credit.mockResolvedValue({ transaction: { id: "fixture-credit" } });
    mocks.check.mockResolvedValue(paid);
    await reconcilePendingPartnerWalletTopUps();
    expect(mocks.check).toHaveBeenCalledExactlyOnceWith(merchant, providerId);
    expect(mocks.credit).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
