import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  walletFindUnique: vi.fn(),
  transactionFindFirst: vi.fn(),
  dbTransaction: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      wallet: { findUnique: mocks.walletFindUnique },
      walletTransaction: { findFirst: mocks.transactionFindFirst },
      $transaction: mocks.dbTransaction,
    },
  };
});

import { Prisma } from "@nexaflow/db";
import {
  WalletTransactionDirection,
  WalletTransactionType,
} from "@nexaflow/shared";
import { adjustWalletIdempotent } from "./wallet.service";

const wallet = {
  id: "wallet_1",
  tenantId: "tenant_1",
  type: "WHATSAPP_USAGE",
  status: "ACTIVE",
  billingMode: "PREPAID",
  balanceCredits: 100,
  creditLimit: 0,
};
const entry = {
  tenantId: "tenant_1",
  type: WalletTransactionType.CREDIT_ALLOCATION,
  direction: WalletTransactionDirection.CREDIT,
  amountCredits: 100,
  reason: "Plan purchase",
  referenceType: "payment_order",
  referenceId: "order_1",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.walletFindUnique.mockResolvedValue(wallet);
});

describe("wallet credit idempotency", () => {
  it("returns the existing ledger row without applying a second balance mutation", async () => {
    const existing = { id: "tx_1", referenceId: "order_1", amountCredits: 100 };
    mocks.transactionFindFirst.mockResolvedValue(existing);

    const result = await adjustWalletIdempotent(entry);

    expect(result).toEqual({ wallet, transaction: existing, idempotent: true });
    expect(mocks.dbTransaction).not.toHaveBeenCalled();
  });

  it("treats a concurrent unique-key winner as success instead of double crediting", async () => {
    const existing = { id: "tx_winner", referenceId: "order_1", amountCredits: 100 };
    mocks.transactionFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);
    mocks.dbTransaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "test",
      }),
    );

    const result = await adjustWalletIdempotent(entry);

    expect(result).toEqual({ wallet, transaction: existing, idempotent: true });
    expect(mocks.dbTransaction).toHaveBeenCalledTimes(1);
  });
});
