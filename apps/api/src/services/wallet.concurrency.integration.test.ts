import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { adjustWallet, adjustWalletIdempotent, ensureWallet, transferWalletCredits } from "./wallet.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { approveRechargeRequest, rejectRechargeRequest } from "./rechargeRequest.service";

// Needs a local Postgres with the current schema: LEAD_SOURCE_TEST_DATABASE_URL = DATABASE_URL.
const configured = process.env.LEAD_SOURCE_TEST_DATABASE_URL;
const enabled = Boolean(configured) && configured === process.env.DATABASE_URL && ["127.0.0.1", "localhost"].includes(new URL(configured!).hostname);
const tenants: string[] = [];
const workspace = async (credits: number) => {
  const tenant = await prisma.tenant.create({ data: { name: "Ledger race", type: "BUSINESS" } });
  tenants.push(tenant.id);
  if (credits) await adjustWallet({ tenantId: tenant.id, type: WalletTransactionType.CREDIT_ALLOCATION, direction: WalletTransactionDirection.CREDIT, amountCredits: credits, reason: "start" });
  return tenant.id;
};
const debit = (tenantId: string, ref: string) => adjustWalletIdempotent({
  tenantId, type: WalletTransactionType.MESSAGE_DEBIT, direction: WalletTransactionDirection.DEBIT,
  amountCredits: 1, reason: "message", referenceType: "Message", referenceId: ref,
});
const wallet = (tenantId: string) => prisma.wallet.findUniqueOrThrow({
  where: { tenantId_type: { tenantId, type: WalletType.WHATSAPP_USAGE } }, include: { transactions: true },
});

describe.skipIf(!enabled)("wallet entries that arrive together", () => {
  afterAll(async () => { await prisma.tenant.deleteMany({ where: { id: { in: tenants } } }); await prisma.$disconnect(); });

  afterEach(() => { vi.unstubAllEnvs(); });

  it("records every one of 40 simultaneous debits", async () => {
    const id = await workspace(100);
    await Promise.all(Array.from({ length: 40 }, (_, i) => debit(id, `${id}-${i}`)));
    const after = await wallet(id);
    expect(after.balanceCredits).toBe(60);
    expect(after.transactions).toHaveLength(41);
  }, 30_000);

  it("creates one wallet when a new workspace is opened many times at once", async () => {
    const id = await workspace(0);
    const wallets = await Promise.all(Array.from({ length: 10 }, () => ensureWallet(id)));
    expect(new Set(wallets.map((w) => w.id)).size).toBe(1);
    const fresh = await workspace(0);
    await Promise.all(Array.from({ length: 10 }, () => adjustWallet({ tenantId: fresh, type: WalletTransactionType.CREDIT_ALLOCATION, direction: WalletTransactionDirection.CREDIT, amountCredits: 1, reason: "first" })));
    expect((await wallet(fresh)).balanceCredits).toBe(10);
  }, 30_000);

  it("charges a repeated message once and never overdraws a prepaid wallet", async () => {
    const id = await workspace(5);
    await Promise.all(Array.from({ length: 8 }, () => debit(id, `${id}-same`)));
    expect((await wallet(id)).balanceCredits).toBe(4);
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => debit(id, `${id}-${i}`)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4);
    expect((await wallet(id)).balanceCredits).toBe(0);
  }, 30_000);

  it("charges every sent message even when the balance runs out, then stops the next send", async () => {
    vi.stubEnv("WALLET_BILLING_ENABLED", "true");
    const id = await workspace(5);
    await Promise.all(Array.from({ length: 8 }, (_, i) => debitMessage(id, `${id}-sent-${i}`)));
    await debitMessage(id, `${id}-sent-0`); // a repeat is not charged again
    const after = await wallet(id);
    const charged = after.transactions.filter((t) => t.type === WalletTransactionType.MESSAGE_DEBIT);
    const cost = charged[0].amountCredits;
    expect(charged).toHaveLength(8);
    expect(after.balanceCredits).toBe(5 - 8 * cost);
    expect(after.balanceCredits).toBeLessThan(0);
    expect(Math.min(...charged.map((t) => t.balanceAfterCredits))).toBe(after.balanceCredits);
    await expect(assertCanAffordMessage(id)).rejects.toMatchObject({ statusCode: 402 });
    await adjustWallet({ tenantId: id, type: WalletTransactionType.CREDIT_ALLOCATION, direction: WalletTransactionDirection.CREDIT, amountCredits: 8 * cost, reason: "top up" });
    expect((await wallet(id)).balanceCredits).toBe(5);
    await expect(assertCanAffordMessage(id)).resolves.toBeUndefined();
  }, 30_000);

  it("keeps the total when two workspaces transfer to each other", async () => {
    const [a, b] = [await workspace(50), await workspace(50)];
    await Promise.all(Array.from({ length: 10 }, (_, i) => transferWalletCredits({
      fromTenantId: i % 2 ? a : b, toTenantId: i % 2 ? b : a, amountCredits: 1, reason: "swap",
    })));
    expect([(await wallet(a)).balanceCredits, (await wallet(b)).balanceCredits]).toEqual([50, 50]);
  }, 30_000);

  it("credits a recharge request at most once and only when it ends approved", async () => {
    const id = await workspace(10);
    for (let round = 0; round < 5; round += 1) {
      const before = (await wallet(id)).balanceCredits;
      const request = await prisma.rechargeRequest.create({ data: { tenantId: id, amount: 7, currency: "INR", walletType: "WHATSAPP_USAGE" } });
      const args = { id: request.id, approverUserId: "admin" };
      await Promise.allSettled([approveRechargeRequest(args), rejectRechargeRequest(args), approveRechargeRequest(args)]);
      const final = await prisma.rechargeRequest.findUniqueOrThrow({ where: { id: request.id } });
      expect((await wallet(id)).balanceCredits - before).toBe(final.status === "APPROVED" ? 7 : 0);
      expect(Boolean(final.ledgerTransactionId)).toBe(final.status === "APPROVED");
    }
  }, 30_000);
});
