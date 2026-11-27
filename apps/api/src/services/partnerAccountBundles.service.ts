import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { applyWalletEntryInTransaction } from "./wallet.service";
import { logAudit } from "./audit.service";
import type { PartnerLevel } from "./partnerPricing";

type Tx = Prisma.TransactionClient;
export interface AccountBundleInput {
  name: string; level: PartnerLevel; quantity: number; pricePaise: number; isActive: boolean;
}
export interface AccountBundlePurchaseInput {
  bundleId: string; idempotencyKey: string; expectedPricePaise: number; expectedQuantity: number;
}

export async function lockPartnerAccountEntitlements(tx: Tx, partnerTenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`partner-account-entitlements:${partnerTenantId}`}, 0))`;
}

export async function findBundlePurchaseReplay(tx: Tx, partnerTenantId: string, input: AccountBundlePurchaseInput) {
  const purchase = await tx.partnerAccountBundlePurchase.findUnique({
    where: { partnerTenantId_idempotencyKey: { partnerTenantId, idempotencyKey: input.idempotencyKey } },
  });
  if (purchase && (purchase.bundleId !== input.bundleId || purchase.pricePaise !== input.expectedPricePaise || purchase.quantity !== input.expectedQuantity)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This purchase key was already used for different bundle terms.");
  }
  return purchase;
}

export async function purchaseAccountBundleInTransaction(tx: Tx, args: {
  partnerTenantId: string; tierId: string; actorUserId: string; input: AccountBundlePurchaseInput;
}) {
  const { input } = args;
  const offer = await tx.partnerAccountBundle.findFirst({
    where: { id: input.bundleId, tierId: args.tierId, isActive: true, currency: "INR" },
  });
  if (!offer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This account bundle is not available for your tier.");
  if (offer.pricePaise !== input.expectedPricePaise || offer.quantity !== input.expectedQuantity) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The bundle terms changed. Refresh before purchasing.");
  }
  if (!Number.isSafeInteger(offer.pricePaise) || offer.pricePaise <= 0 || !Number.isSafeInteger(offer.quantity) || offer.quantity <= 0 || !["BASIC", "FULL"].includes(offer.level)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This account bundle needs a valid configured quantity and price.");
  }
  const purchase = await tx.partnerAccountBundlePurchase.create({ data: {
    partnerTenantId: args.partnerTenantId, bundleId: offer.id, bundleName: offer.name,
    level: offer.level, quantity: offer.quantity, pricePaise: offer.pricePaise, currency: offer.currency,
    idempotencyKey: input.idempotencyKey, actorUserId: args.actorUserId,
  } });
  const { transaction } = await applyWalletEntryInTransaction(tx, {
    tenantId: args.partnerTenantId, walletType: WalletType.PARTNER_CREDIT, actorUserId: args.actorUserId,
    type: WalletTransactionType.PARTNER_ACCOUNT_FEE, direction: WalletTransactionDirection.DEBIT,
    amountCredits: offer.pricePaise, reason: `Prepaid account bundle: ${offer.name}`,
    referenceType: "partner_account_bundle", referenceId: purchase.id,
    metadata: { bundleId: offer.id, quantity: offer.quantity, level: offer.level, pricePaise: offer.pricePaise },
  });
  const recorded = await tx.partnerAccountBundlePurchase.update({ where: { id: purchase.id }, data: { walletTransactionId: transaction.id } });
  await logAudit({ tenantId: args.partnerTenantId, userId: args.actorUserId, action: "CREATE", resource: "PartnerAccountBundlePurchase", resourceId: purchase.id,
    newValues: { bundleId: offer.id, quantity: offer.quantity, level: offer.level, pricePaise: offer.pricePaise, walletTransactionId: transaction.id } }, tx);
  return recorded;
}

/** A paid entitlement remains usable even if its original offer is later disabled. */
export function findPrepaidAccount(tx: Tx, partnerTenantId: string, level: PartnerLevel) {
  return tx.partnerAccountBundlePurchase.findFirst({
    where: { partnerTenantId, level, walletTransactionId: { not: null }, usedQuantity: { lt: tx.partnerAccountBundlePurchase.fields.quantity } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, usedQuantity: true },
  });
}

export async function consumePrepaidAccount(tx: Tx, partnerTenantId: string, purchase: { id: string; usedQuantity: number }) {
  const claimed = await tx.partnerAccountBundlePurchase.updateMany({
    where: { id: purchase.id, partnerTenantId, usedQuantity: purchase.usedQuantity },
    data: { usedQuantity: { increment: 1 } },
  });
  if (claimed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Account capacity changed. Try activation again.");
}

export async function getAccountBundleStatus(partnerTenantId: string, tier: { id: string; accountBundlesEnabled: boolean }) {
  const [totals, purchases, offers] = await Promise.all([
    prisma.partnerAccountBundlePurchase.groupBy({ by: ["level"], where: { partnerTenantId, walletTransactionId: { not: null } }, _sum: { quantity: true, usedQuantity: true } }),
    prisma.partnerAccountBundlePurchase.findMany({ where: { partnerTenantId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 }),
    tier.accountBundlesEnabled ? prisma.partnerAccountBundle.findMany({ where: { tierId: tier.id, isActive: true, currency: "INR" }, orderBy: [{ level: "asc" }, { quantity: "asc" }] }) : [],
  ]);
  const remaining = { BASIC: 0, FULL: 0 };
  for (const row of totals) if (row.level === "BASIC" || row.level === "FULL") remaining[row.level] = Math.max(0, (row._sum.quantity ?? 0) - (row._sum.usedQuantity ?? 0));
  return { enabled: tier.accountBundlesEnabled, remaining, offers, purchases };
}
