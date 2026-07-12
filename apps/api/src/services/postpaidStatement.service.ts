import { prisma } from "@nexaflow/db";
import {
  WalletBillingMode,
  WalletTransactionDirection,
  WalletTransactionType,
} from "@nexaflow/shared";

// Read-only postpaid cycle-usage statement (part of T-022).
//
// A POSTPAID wallet runs a negative balance as metered usage accrues against
// its credit line. Until now a tenant had no way to see "how much have I run
// up this billing cycle" — only the live balance. This service answers that,
// purely by SUMMING the existing WalletTransaction ledger. It is deliberately
// READ-ONLY: it generates no Invoice, mutates no wallet, and makes none of the
// money-path decisions (cycle anchor semantics, invoice-vs-payment reset,
// non-payment suspension) that cycle *invoicing* still needs product sign-off
// on. It's the reporting foundation those decisions will build on.
//
// Cycle = calendar month (UTC), matching the `billingCycle: "monthly"` default
// already carried on the billing models.

// The metered debit types a postpaid invoice would bill. Transfers, expiry,
// reversals, and manual adjustments are ledger movements, not "usage", so they
// are excluded from the usage total (but the raw ledger still reflects them in
// the balance).
const USAGE_DEBIT_TYPES: WalletTransactionType[] = [
  WalletTransactionType.MESSAGE_DEBIT,
  WalletTransactionType.AI_DEBIT,
  WalletTransactionType.WORKFLOW_DEBIT,
];

export interface CycleBounds {
  cycleStart: Date;
  cycleEnd: Date;
}

/**
 * Calendar-month bounds (UTC) for the cycle containing `now`. Pure — no I/O,
 * no clock read — so it's unit-testable and deterministic. `cycleEnd` is
 * exclusive (first instant of next month).
 */
export function computeCycleBounds(now: Date): CycleBounds {
  const cycleStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  );
  const cycleEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );
  return { cycleStart, cycleEnd };
}

export interface PostpaidWalletUsage {
  walletId: string;
  walletType: string;
  creditLimit: number;
  /** Current live balance (negative as usage accrues in postpaid). */
  balanceCredits: number;
  /** Sum of metered usage debits this cycle (positive credits). */
  usageThisCycleCredits: number;
  /** How much of the credit line is still available right now. */
  remainingCreditLine: number;
  byType: Array<{ type: string; credits: number; count: number }>;
}

export interface PostpaidStatement {
  isPostpaid: boolean;
  cycleStart: string; // ISO
  cycleEnd: string; // ISO (exclusive)
  asOf: string; // ISO
  wallets: PostpaidWalletUsage[];
  /** Total metered usage across all postpaid wallets this cycle. */
  totalUsageThisCycleCredits: number;
}

/**
 * Build the current-cycle usage statement for a tenant's POSTPAID wallet(s).
 * Prepaid-only tenants get `isPostpaid: false` and an empty wallet list — the
 * statement is meaningless for them (they pre-fund, they don't accrue a bill).
 *
 * `now` is injectable for tests; production passes nothing.
 */
export async function getPostpaidCycleStatement(
  tenantId: string,
  now: Date = new Date(),
): Promise<PostpaidStatement> {
  const { cycleStart, cycleEnd } = computeCycleBounds(now);

  const wallets = await prisma.wallet.findMany({
    where: { tenantId, billingMode: WalletBillingMode.POSTPAID },
    select: {
      id: true,
      type: true,
      creditLimit: true,
      balanceCredits: true,
    },
  });

  if (wallets.length === 0) {
    return {
      isPostpaid: false,
      cycleStart: cycleStart.toISOString(),
      cycleEnd: cycleEnd.toISOString(),
      asOf: now.toISOString(),
      wallets: [],
      totalUsageThisCycleCredits: 0,
    };
  }

  const walletUsages: PostpaidWalletUsage[] = [];
  let total = 0;

  for (const w of wallets) {
    const grouped = await prisma.walletTransaction.groupBy({
      by: ["type"],
      where: {
        walletId: w.id,
        direction: WalletTransactionDirection.DEBIT,
        type: { in: USAGE_DEBIT_TYPES },
        createdAt: { gte: cycleStart, lt: cycleEnd },
      },
      _sum: { amountCredits: true },
      _count: { _all: true },
    });

    const byType = grouped.map((g) => ({
      type: g.type,
      credits: g._sum.amountCredits ?? 0,
      count: g._count._all,
    }));
    const usageThisCycleCredits = byType.reduce((s, b) => s + b.credits, 0);
    total += usageThisCycleCredits;

    walletUsages.push({
      walletId: w.id,
      walletType: w.type,
      creditLimit: w.creditLimit,
      balanceCredits: w.balanceCredits,
      usageThisCycleCredits,
      // Postpaid balance is negative as usage accrues; remaining line is the
      // limit plus the (negative) balance. Never report below zero.
      remainingCreditLine: Math.max(0, w.creditLimit + w.balanceCredits),
      byType,
    });
  }

  return {
    isPostpaid: true,
    cycleStart: cycleStart.toISOString(),
    cycleEnd: cycleEnd.toISOString(),
    asOf: now.toISOString(),
    wallets: walletUsages,
    totalUsageThisCycleCredits: total,
  };
}
