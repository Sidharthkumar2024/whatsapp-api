import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { beginPartnerWalletTopUp, handlePaidPartnerWalletTopUp, verifyPartnerWalletTopUp } from "./partnerWalletTopUp.service";
import { applyWalletEntryInTransaction } from "./wallet.service";

const provider = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("./partnerMerchantClient", () => ({
  checkMerchantIntent: provider.check, createMerchantIntent: vi.fn(), findSwiftUpiIntent: vi.fn(),
}));
vi.mock("./platformSwiftUpiSettings.service", () => ({
  loadPlatformSwiftUpiCredentials: async () => ({
    credentialId: "fixture-credential", value: { gateway: "SWIFTUPI", mode: "live" },
  }),
}));

describe.skipIf(process.env.NEXAFLOW_PARTNER_FUNDING_DB_TEST !== "1")("Partner wallet top-up on isolated PostgreSQL", () => {
  let prefix = "";
  let tenantId = "";
  let userId = "";

  beforeEach(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_commerce_[a-z\d_]+$/.test(url.pathname)) {
      throw new Error("An isolated local commerce database is required.");
    }
    prefix = `wallet-funding-verification-${randomUUID()}`;
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "WHITE_LABEL", status: "ACTIVE", partnerModel: "RESELLER" } });
    tenantId = tenant.id;
    const user = await prisma.user.create({ data: {
      tenantId, name: "Fixture partner owner", email: `${prefix}@example.test`, password: "not-a-login-hash",
      role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE",
    } });
    userId = user.id;
  });

  afterEach(async () => {
    if (tenantId) await prisma.tenant.deleteMany({ where: { id: tenantId, name: prefix } });
    tenantId = "";
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(["ACTIVE", "SUSPENDED"] as const)("settles concurrent capture confirmations once when the wallet is %s", async (status) => {
    const wallet = await prisma.wallet.create({ data: { tenantId, type: "PARTNER_CREDIT", balanceCredits: 1000 } });
    const amount = 425_000;
    const order = await prisma.paymentOrder.create({
      data: {
        tenantId, walletId: wallet.id, gateway: "SWIFTUPI", walletType: "PARTNER_CREDIT", amount,
        walletCreditAmount: amount, currency: "INR", idempotencyKey: randomUUID(), createdByUserId: userId,
        status: "PENDING", gatewayOrderId: prefix, swiftUpiCredentialId: "fixture-credential",
        swiftUpiExpiresAt: new Date(Date.now() + 60_000), swiftUpiNextCheckAt: new Date(),
      },
    });
    if (status === "SUSPENDED") {
      await prisma.wallet.update({ where: { id: wallet.id }, data: { status } });
      await expect(beginPartnerWalletTopUp({ tenantId, userId, amountPaise: amount, idempotencyKey: randomUUID() }))
        .rejects.toMatchObject({ statusCode: 409 });
    }
    provider.check.mockResolvedValue({
      id: prefix, reference: order.id, amountInPaisa: amount,
      currency: "INR", paid: true, failed: false, paymentUrl: null, live: true,
    });
    await Promise.all([
      handlePaidPartnerWalletTopUp(order.id, prefix, "fixture-credential"),
      verifyPartnerWalletTopUp({ tenantId, userId }, order.id),
      handlePaidPartnerWalletTopUp(order.id, prefix, "fixture-credential"),
    ]);

    expect(await prisma.wallet.findUniqueOrThrow({ where: { id: wallet.id } })).toMatchObject({
      balanceCredits: 1000 + amount, status,
    });
    expect(await prisma.walletTransaction.findMany({ where: { walletId: wallet.id } })).toMatchObject([
      { amountCredits: amount, referenceType: "payment_order", referenceId: order.id, direction: "CREDIT" },
    ]);
    expect(await prisma.invoice.findMany({ where: { tenantId, paymentOrderId: order.id } })).toMatchObject([
      { amountInPaisa: amount, currency: "INR", status: "paid" },
    ]);
    if (status === "SUSPENDED") {
      for (const direction of [WalletTransactionDirection.CREDIT, WalletTransactionDirection.DEBIT]) {
        await expect(prisma.$transaction(tx => applyWalletEntryInTransaction(tx, {
          tenantId, walletType: WalletType.PARTNER_CREDIT, type: WalletTransactionType.CREDIT_ALLOCATION,
          direction, amountCredits: 1000, reason: "Regular ledger entry",
        }))).rejects.toMatchObject({ statusCode: 403 });
      }
    }
  });
});
