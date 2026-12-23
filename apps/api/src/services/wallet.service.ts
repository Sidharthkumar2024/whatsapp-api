import { Prisma, prisma, type PaymentOrder } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  TenantType,
  WalletBillingMode,
  WalletStatus,
  WalletTransactionDirection,
  WalletTransactionType,
  WalletType,
} from "@nexaflow/shared";

type Tx = Prisma.TransactionClient;
type WalletEntryPurpose = "standard" | "manual";
const DEFAULT_WALLET_TYPE = WalletType.WHATSAPP_USAGE;
const DEFAULT_CURRENCY = "INR";
const DEFAULT_RATE_MICROS = 1_000_000n;

export interface WalletEntryInput {
  tenantId: string;
  walletType?: WalletType;
  actorUserId?: string | null;
  type: WalletTransactionType;
  direction: WalletTransactionDirection;
  amountCredits: number;
  reason: string;
  referenceType?: string | null;
  referenceId?: string | null;
  counterpartyWalletId?: string | null;
  metadata?: Record<string, unknown> | null;
  currencySnapshot?: {
    ledgerCurrency?: string;
    displayCurrency?: string;
    displayRateMicros?: bigint | number | string;
    creditUnitMinor?: number;
    amountMinor?: number;
    displayAmountMinor?: number;
    sourceCurrency?: string | null;
    sourceAmountMinor?: number | null;
    sourceToLedgerRateMicros?: bigint | number | string | null;
    snapshotReason?: string | null;
  };
  /**
   * Bypass the negative-balance guards for this entry. Used only for
   * gateway refund reversals: when a customer is refunded credits they
   * already spent, the wallet must legitimately go negative to reflect
   * the real debt — blocking it would silently swallow the clawback.
   * Never set this for routine debits (message/AI/workflow usage).
   */
  allowNegativeBalance?: boolean;
}

function normalizeCurrencyCode(raw: unknown, fallback = DEFAULT_CURRENCY): string {
  const value = typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
  const normalized = value.toUpperCase().replace(/[^A-Z]/g, "");
  if (normalized.length < 3 || normalized.length > 8) return fallback;
  return normalized;
}

function positiveInt(raw: unknown, fallback: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) return fallback;
  return n;
}

function positiveBigInt(raw: unknown, fallback: bigint): bigint {
  if (raw === null || raw === undefined || raw === "") return fallback;
  try {
    const n = BigInt(raw as string | number | bigint);
    return n > 0n ? n : fallback;
  } catch {
    return fallback;
  }
}

function optionalBigInt(raw: unknown): bigint | null {
  if (raw === null || raw === undefined || raw === "") return null;
  try {
    const n = BigInt(raw as string | number | bigint);
    return n > 0n ? n : null;
  } catch {
    return null;
  }
}

function optionalInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function buildCurrencySnapshotData(args: {
  input: WalletEntryInput;
  walletId: string;
  walletType: WalletType;
  transactionId: string;
  balanceAfterCredits: number;
}) {
  const meta = args.input.metadata ?? {};
  const explicit = args.input.currencySnapshot;
  const ledgerCurrency = normalizeCurrencyCode(
    explicit?.ledgerCurrency ??
      meta.ledgerCurrency ??
      meta.walletCurrency ??
      meta.currency,
  );
  const displayCurrency = normalizeCurrencyCode(
    explicit?.displayCurrency ?? meta.displayCurrency,
    ledgerCurrency,
  );
  const creditUnitMinor = positiveInt(
    explicit?.creditUnitMinor ?? meta.creditUnitMinor,
    1,
  );
  const amountMinor = positiveInt(
    explicit?.amountMinor ?? meta.amountMinor,
    args.input.amountCredits * creditUnitMinor,
  );
  const displayRateMicros = positiveBigInt(
    explicit?.displayRateMicros ??
      meta.displayRateMicros ??
      meta.currencyRateMicros,
    DEFAULT_RATE_MICROS,
  );
  const displayAmountMinor = positiveInt(
    explicit?.displayAmountMinor ?? meta.displayAmountMinor,
    amountMinor,
  );
  const sourceCurrencyRaw = explicit?.sourceCurrency ?? meta.sourceCurrency;
  return {
    walletTransactionId: args.transactionId,
    tenantId: args.input.tenantId,
    walletId: args.walletId,
    walletType: args.walletType,
    ledgerCurrency,
    amountCredits: args.input.amountCredits,
    balanceAfterCredits: args.balanceAfterCredits,
    creditUnitMinor,
    amountMinor,
    displayCurrency,
    displayRateMicros,
    displayAmountMinor,
    sourceCurrency:
      sourceCurrencyRaw === null || sourceCurrencyRaw === undefined
        ? null
        : normalizeCurrencyCode(sourceCurrencyRaw, ledgerCurrency),
    sourceAmountMinor: optionalInt(
      explicit?.sourceAmountMinor ?? meta.sourceAmountMinor,
    ),
    sourceToLedgerRateMicros: optionalBigInt(
      explicit?.sourceToLedgerRateMicros ?? meta.sourceToLedgerRateMicros,
    ),
    snapshotReason:
      explicit?.snapshotReason ??
      (typeof meta.snapshotReason === "string" ? meta.snapshotReason : null),
  };
}

function assertPositiveCredits(amountCredits: number): void {
  if (!Number.isInteger(amountCredits) || amountCredits <= 0) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "amountCredits must be a positive integer.",
    );
  }
}

async function ensureWalletTx(
  tx: Tx,
  tenantId: string,
  walletType: WalletType = DEFAULT_WALLET_TYPE,
  purpose: WalletEntryPurpose = "standard",
) {
  const partnerOnly = purpose === "manual" && walletType === WalletType.PARTNER_CREDIT;
  const tenant = await tx.tenant.findUnique({
    where: {
      id: tenantId,
      ...(partnerOnly ? { type: TenantType.WHITE_LABEL, partnerModel: { not: null } } : {}),
    },
    select: { id: true },
  });
  if (!tenant) {
    throw new ApiError(
      ErrorCodes.NOT_FOUND,
      404,
      partnerOnly ? "Partner not found." : "Tenant not found.",
    );
  }

  const existing = await tx.wallet.findUnique({
    where: { tenantId_type: { tenantId, type: walletType } },
  });
  if (existing) return existing;

  // Two first visits can create the wallet at once. A failed insert would abort
  // the whole Postgres transaction, so the loser skips it and reads the winner's
  // row, locked like any other wallet a ledger entry works on.
  await tx.wallet.createMany({ data: [{ tenantId, type: walletType }], skipDuplicates: true });
  await tx.$queryRaw`SELECT "id" FROM "Wallet" WHERE "tenantId" = ${tenantId} AND "type"::text = ${walletType} FOR UPDATE`;
  return tx.wallet.findUniqueOrThrow({ where: { tenantId_type: { tenantId, type: walletType } } });
}

async function applyWalletEntryTx(tx: Tx, input: WalletEntryInput, purpose?: WalletEntryPurpose, capturedWalletId?: string) {
  assertPositiveCredits(input.amountCredits);
  const wallet = capturedWalletId
    ? await tx.wallet.findUnique({
      where: { id: capturedWalletId, tenantId: input.tenantId, type: WalletType.PARTNER_CREDIT },
    })
    : await ensureWalletTx(tx, input.tenantId, input.walletType ?? DEFAULT_WALLET_TYPE, purpose);
  if (!wallet) throw new ApiError(ErrorCodes.CONFLICT, 409, "The payment's partner wallet could not be found.");

  if (wallet.status !== WalletStatus.ACTIVE && !capturedWalletId) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Wallet is suspended.");
  }

  const signedAmount =
    input.direction === WalletTransactionDirection.CREDIT
      ? input.amountCredits
      : -input.amountCredits;
  const nextBalance = wallet.balanceCredits + signedAmount;

  // Refund reversals are allowed to drive the balance negative (the
  // customer genuinely owes back credits they were refunded); every
  // other debit is bounded by the prepaid floor / postpaid credit line.
  if (!input.allowNegativeBalance) {
    if (
      input.direction === WalletTransactionDirection.DEBIT &&
      wallet.billingMode === WalletBillingMode.PREPAID &&
      nextBalance < 0
    ) {
      throw new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, "Insufficient wallet credits.");
    }

    if (
      input.direction === WalletTransactionDirection.DEBIT &&
      wallet.billingMode === WalletBillingMode.POSTPAID &&
      nextBalance < -wallet.creditLimit
    ) {
      throw new ApiError(
        ErrorCodes.QUOTA_EXCEEDED,
        402,
        "Wallet credit line limit exceeded.",
      );
    }
  }

  const updated = await tx.wallet.update({
    where: { id: wallet.id },
    data: { balanceCredits: nextBalance },
  });

  const transaction = await tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      tenantId: input.tenantId,
      actorUserId: input.actorUserId ?? null,
      type: input.type,
      direction: input.direction,
      amountCredits: input.amountCredits,
      balanceAfterCredits: nextBalance,
      reason: input.reason,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      counterpartyWalletId: input.counterpartyWalletId ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
    },
  });

  await tx.walletCurrencyLedger.create({
    data: buildCurrencySnapshotData({
      input,
      walletId: wallet.id,
      walletType: input.walletType ?? DEFAULT_WALLET_TYPE,
      transactionId: transaction.id,
      balanceAfterCredits: nextBalance,
    }),
  });

  return { wallet: updated, transaction };
}

export async function ensureWallet(
  tenantId: string,
  walletType: WalletType = DEFAULT_WALLET_TYPE,
) {
  const existing = await prisma.wallet.findUnique({
    where: { tenantId_type: { tenantId, type: walletType } },
  });
  if (existing) return existing;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction((tx) =>
        ensureWalletTx(tx, tenantId, walletType),
      );
    } catch (err) {
      const retryable =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        (err.code === "P2002" || err.code === "P2034");
      if (!retryable || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }

  throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 500, "Wallet unavailable.");
}

const LEDGER_ATTEMPTS = 6;

/**
 * Runs ledger work with the wallets locked, so simultaneous entries on one
 * wallet queue up instead of failing. The previous Serializable transactions
 * aborted every loser of a race, and callers that charge after a send only
 * logged it: 20 parallel debits recorded 2. Each statement sees the balance
 * left by the previous lock holder (Read Committed). Conflicts with other
 * Serializable wallet work are retried.
 */
export async function walletLedgerTransaction<T>(
  tenantIds: string[],
  walletType: WalletType,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Wallet" WHERE "tenantId" IN (${Prisma.join(tenantIds)}) AND "type"::text = ${walletType} ORDER BY "id" FOR UPDATE`;
        return work(tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 15_000, timeout: 20_000 });
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2034" || (error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code))));
      if (!conflict || attempt >= LEDGER_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 40));
    }
  }
}

export async function adjustWallet(input: WalletEntryInput, purpose?: WalletEntryPurpose) {
  return walletLedgerTransaction([input.tenantId], input.walletType ?? DEFAULT_WALLET_TYPE,
    (tx) => applyWalletEntryTx(tx, input, purpose));
}

/**
 * Idempotent variant: if a transaction with the same
 * (walletId, referenceType, referenceId) already exists, returns the
 * existing record without re-applying the ledger entry.
 *
 * Use this for system-driven debits (message sends, AI calls) where Meta
 * or our own retry layer can replay the same event.
 *
 * Requires `referenceType` and `referenceId` to be set; otherwise the
 * unique index doesn't apply and we fall back to a normal `adjustWallet`.
 */
export async function adjustWalletIdempotent(input: WalletEntryInput) {
  if (!input.referenceType || !input.referenceId) {
    return adjustWallet(input);
  }
  const walletType = input.walletType ?? DEFAULT_WALLET_TYPE;
  const wallet = await ensureWallet(input.tenantId, walletType);

  // Look up first to avoid wasting a serializable transaction on a replay.
  const existing = await prisma.walletTransaction.findFirst({
    where: {
      walletId: wallet.id,
      tenantId: input.tenantId,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
    },
  });
  if (existing) {
    return { wallet, transaction: existing, idempotent: true as const };
  }

  try {
    const result = await walletLedgerTransaction([input.tenantId], walletType,
      (tx) => applyWalletEntryTx(tx, input));
    return { ...result, idempotent: false as const };
  } catch (err) {
    // P2002 = unique constraint violation. A concurrent debit beat us; treat as
    // idempotent success.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const existing2 = await prisma.walletTransaction.findFirst({
        where: {
          walletId: wallet.id,
          tenantId: input.tenantId,
          referenceType: input.referenceType!,
          referenceId: input.referenceId!,
        },
      });
      if (existing2) {
        return { wallet, transaction: existing2, idempotent: true as const };
      }
    }
    throw err;
  }
}

export async function transferWalletCredits(input: {
  fromTenantId: string;
  toTenantId: string;
  walletType?: WalletType;
  amountCredits: number;
  reason: string;
  actorUserId?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
}) {
  assertPositiveCredits(input.amountCredits);
  if (input.fromTenantId === input.toTenantId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Transfer source and destination must be different tenants.",
    );
  }

  const walletType = input.walletType ?? DEFAULT_WALLET_TYPE;
  return walletLedgerTransaction(
    [input.fromTenantId, input.toTenantId],
    walletType,
    async (tx) => {
      const fromWallet = await ensureWalletTx(tx, input.fromTenantId, walletType, "manual");
      const toWallet = await ensureWalletTx(tx, input.toTenantId, walletType, "manual");

      const out = await applyWalletEntryTx(tx, {
        tenantId: input.fromTenantId,
        walletType,
        actorUserId: input.actorUserId,
        type: WalletTransactionType.TRANSFER_OUT,
        direction: WalletTransactionDirection.DEBIT,
        amountCredits: input.amountCredits,
        reason: input.reason,
        referenceType: input.referenceType ?? "WalletTransfer",
        referenceId: input.referenceId ?? null,
        counterpartyWalletId: toWallet.id,
      });

      const incoming = await applyWalletEntryTx(tx, {
        tenantId: input.toTenantId,
        walletType,
        actorUserId: input.actorUserId,
        type: WalletTransactionType.TRANSFER_IN,
        direction: WalletTransactionDirection.CREDIT,
        amountCredits: input.amountCredits,
        reason: input.reason,
        referenceType: input.referenceType ?? "WalletTransfer",
        referenceId: input.referenceId ?? out.transaction.id,
        counterpartyWalletId: fromWallet.id,
      });

      return { from: out, to: incoming };
    },
  );
}

export interface WalletAlertStatus {
  balanceCredits: number;
  lowBalanceThreshold: number;
  billingMode: WalletBillingMode;
  isLow: boolean;
  isEmpty: boolean;
}

export async function getWalletAlertStatus(
  tenantId: string,
  walletType: WalletType = DEFAULT_WALLET_TYPE,
): Promise<WalletAlertStatus | null> {
  const wallet = await prisma.wallet.findUnique({
    where: { tenantId_type: { tenantId, type: walletType } },
  });
  if (!wallet) return null;
  const isLow = wallet.balanceCredits <= wallet.lowBalanceThreshold;
  return {
    balanceCredits: wallet.balanceCredits,
    lowBalanceThreshold: wallet.lowBalanceThreshold,
    billingMode: wallet.billingMode as unknown as WalletBillingMode,
    isLow,
    isEmpty: wallet.balanceCredits <= 0,
  };
}

export async function updateWalletSettings(input: {
  tenantId: string;
  walletType?: WalletType;
  status?: WalletStatus;
  billingMode?: WalletBillingMode;
  creditLimit?: number;
  lowBalanceThreshold?: number;
  autoRechargeEnabled?: boolean;
  // T-021: auto-recharge config. Pass null to clear a field; omit to leave unchanged.
  autoRechargeAmountCredits?: number;
  autoRechargePaymentProvider?: string | null;
  autoRechargePaymentMethodToken?: string | null;
  autoRechargeCustomerId?: string | null;
  autoRechargePaymentMethodBinding?: string | null;
  autoRechargeBillingEmail?: string | null;
  autoRechargeBillingContact?: string | null;
}) {
  return walletLedgerTransaction(
    [input.tenantId],
    input.walletType ?? DEFAULT_WALLET_TYPE,
    async (tx) => {
      const wallet = await ensureWalletTx(
        tx,
        input.tenantId,
        input.walletType ?? DEFAULT_WALLET_TYPE,
      );
      const changesPaymentIdentity = (input.autoRechargePaymentProvider !== undefined && input.autoRechargePaymentProvider !== wallet.autoRechargePaymentProvider) ||
        (input.autoRechargeCustomerId !== undefined && input.autoRechargeCustomerId !== wallet.autoRechargeCustomerId) ||
        (input.autoRechargePaymentMethodToken !== undefined && input.autoRechargePaymentMethodToken !== wallet.autoRechargePaymentMethodToken);
      return tx.wallet.update({
        where: { id: wallet.id },
        data: {
          status: input.status,
          billingMode: input.billingMode,
          creditLimit: input.creditLimit,
          lowBalanceThreshold: input.lowBalanceThreshold,
          autoRechargeEnabled: input.autoRechargeEnabled,
          autoRechargeAmountCredits: input.autoRechargeAmountCredits,
          autoRechargePaymentProvider: input.autoRechargePaymentProvider,
          autoRechargePaymentMethodToken: input.autoRechargePaymentMethodToken,
          autoRechargeCustomerId: input.autoRechargeCustomerId,
          autoRechargePaymentMethodBinding: input.autoRechargePaymentMethodBinding !== undefined
            ? input.autoRechargePaymentMethodBinding : (changesPaymentIdentity ? null : undefined),
          autoRechargeBillingEmail: input.autoRechargeBillingEmail,
          autoRechargeBillingContact: input.autoRechargeBillingContact,
        },
      });
    },
  );
}

/** Apply a wallet entry inside a caller-owned transaction (the caller pairs it with its own writes). */
export function applyWalletEntryInTransaction(tx: Tx, input: WalletEntryInput) {
  return applyWalletEntryTx(tx, input);
}

/** Record an already verified SwiftUPI capture against its original wallet, even if spending is suspended. */
export function creditCapturedSwiftUpiPartnerTopUpInTransaction(
  tx: Tx,
  order: Pick<PaymentOrder, "id" | "tenantId" | "walletId" | "gateway" | "walletType" | "currency" | "amount" | "walletCreditAmount">,
  gatewayOrderId: string,
) {
  if (order.gateway !== "SWIFTUPI" || order.walletType !== WalletType.PARTNER_CREDIT || order.currency !== "INR" ||
      order.walletCreditAmount !== order.amount || !order.walletId) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The verified payment does not match a partner wallet top-up.");
  }

  return applyWalletEntryTx(tx, {
    tenantId: order.tenantId,
    walletType: WalletType.PARTNER_CREDIT,
    type: WalletTransactionType.CREDIT_ALLOCATION,
    direction: WalletTransactionDirection.CREDIT,
    amountCredits: order.amount,
    reason: "SwiftUPI partner wallet top-up",
    referenceType: "payment_order",
    referenceId: order.id,
    metadata: { gatewayOrderId, currency: order.currency, paidAmount: order.amount },
  }, undefined, order.walletId);
}
