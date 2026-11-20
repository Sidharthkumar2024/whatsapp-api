import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { encryptToken } from "../lib/tokenCrypto";
import { merchantWholesaleAutopayAllowed, type MerchantCredentials } from "./partnerMerchantGateway.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";
import { applyWalletEntryInTransaction } from "./wallet.service";

const enabled = process.env.PARTNER_COMMERCE_DATABASE_TEST === "1";
const suite = enabled ? describe : describe.skip;
const tenantIds: string[] = [];
let safeDatabase = false;

suite("merchant wholesale authorization revocation on isolated PostgreSQL", () => {
  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== "55432" || !url.pathname.startsWith("/nexaflow_commerce_")) {
      throw new Error("Use the dedicated local commerce test database.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (!override) continue;
      const target = new URL(override);
      if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.port !== url.port || target.pathname !== url.pathname) {
        throw new Error("Database overrides must use the same isolated local commerce database.");
      }
    }
    safeDatabase = true;
    vi.stubEnv("TENANT_TOKEN_ENCRYPTION_KEY", "merchant-revocation-test-only-32-byte-key");
  });

  afterAll(async () => {
    if (safeDatabase && tenantIds.length) await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  async function fixture(enabled = true) {
    const tenant = await prisma.tenant.create({ data: { type: "WHITE_LABEL", name: `merchant-revoke-${randomUUID()}` } });
    tenantIds.push(tenant.id);
    const credentials: MerchantCredentials = {
      gateway: "SWIFTUPI", enabled, mode: "test", apiSecret: "sk_test_revocation-fixture",
      webhookSecret: "test-only-webhook-secret", baseUrl: "https://payments.example.test",
      issuerName: "Test merchant", taxBps: 0, autoChargeWholesale: true,
    };
    const policy = await prisma.secretVaultEntry.create({ data: {
      tenantId: tenant.id, scope: "PARTNER", provider: "CUSTOM", label: "Partner merchant checkout: SWIFTUPI",
      ciphertext: encryptToken(JSON.stringify(credentials)),
    } });
    const wallet = await prisma.wallet.create({ data: { tenantId: tenant.id, type: "PARTNER_CREDIT", balanceCredits: 1000 } });
    return { tenant, policy, wallet };
  }

  async function debitOnlyWhenAuthorized(tenantId: string) {
    return partnerCommerceTransaction(async tx => {
      const allowed = await merchantWholesaleAutopayAllowed(tenantId, "SWIFTUPI", tx);
      if (allowed) await applyWalletEntryInTransaction(tx, {
        tenantId, walletType: "PARTNER_CREDIT", type: "PARTNER_ACCOUNT_FEE", direction: "DEBIT",
        amountCredits: 100, reason: "Test wholesale authorization", referenceType: "test_merchant_authorization", referenceId: randomUUID(),
      });
      return allowed;
    });
  }

  it("does not debit a wallet when enabled is false even if the old autopay checkbox is true", async () => {
    const f = await fixture(false);
    expect(await debitOnlyWhenAuthorized(f.tenant.id)).toBe(false);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(1000);
    expect(await prisma.walletTransaction.count({ where: { tenantId: f.tenant.id } })).toBe(0);
  });

  it("retries an older Serializable snapshot after revocation commits while it waits for the merchant lock", async () => {
    const f = await fixture();
    let markLocked!: () => void;
    let releaseRevoker!: () => void;
    let markSnapshot!: () => void;
    const locked = new Promise<void>(resolve => { markLocked = resolve; });
    const release = new Promise<void>(resolve => { releaseRevoker = resolve; });
    const snapshot = new Promise<void>(resolve => { markSnapshot = resolve; });
    const revoker = prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`merchant-gateway:${f.tenant.id}:SWIFTUPI`}, 0))`;
      await tx.secretVaultEntry.update({ where: { id: f.policy.id }, data: { status: "DISABLED" } });
      markLocked();
      await release;
    });
    await locked;
    let attempts = 0;
    const consumer = partnerCommerceTransaction(async tx => {
      attempts += 1;
      // Establish the same earlier snapshot as the checkout/customer reads in
      // fulfilment, before attempting the lock held by the revoker.
      await tx.tenant.findUniqueOrThrow({ where: { id: f.tenant.id } });
      if (attempts === 1) markSnapshot();
      const allowed = await merchantWholesaleAutopayAllowed(f.tenant.id, "SWIFTUPI", tx);
      if (allowed) await applyWalletEntryInTransaction(tx, {
        tenantId: f.tenant.id, walletType: "PARTNER_CREDIT", type: "PARTNER_ACCOUNT_FEE", direction: "DEBIT",
        amountCredits: 100, reason: "Test concurrent merchant revocation", referenceType: "test_merchant_authorization", referenceId: randomUUID(),
      });
      return allowed;
    });
    try {
      await snapshot;
      releaseRevoker();
      await revoker;
      expect(await consumer).toBe(false);
      expect(attempts).toBeGreaterThanOrEqual(2);
      expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(1000);
      expect(await prisma.walletTransaction.count({ where: { tenantId: f.tenant.id } })).toBe(0);
    } finally {
      releaseRevoker();
      await Promise.allSettled([revoker, consumer]);
    }
  });
});
