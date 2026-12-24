import { assertAiSpendAllowed } from "./aiLimits.service";
import { prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  WalletBillingMode,
  WalletStatus,
  WalletTransactionDirection,
  WalletTransactionType,
  WalletType,
} from "@nexaflow/shared";
import { aiCreditsEnabled, alertLowAiCredits, ensureMonthlyAiCredits } from "./aiCredits.service";
import { adjustWalletIdempotent, ensureWallet } from "./wallet.service";
import { resolveCost } from "./creditRule.service";
import type { WhatsAppMessageBilling } from "./whatsapp/metaBilling";

/**
 * Per-message + per-AI-call billing hooks.
 *
 * Behind a single feature flag: `WALLET_BILLING_ENABLED`.
 * When `false` (default): every helper is a no-op so existing tenants keep
 *   working without funded wallets.
 * When `true`: pre-checks reject sends that can't be afforded; debits write
 *   idempotent ledger entries via `adjustWalletIdempotent`.
 *
 * Costs are in **credits** (integers). Defaults:
 *   - WhatsApp message: 1 credit per send
 *   - AI call: 1 credit per call
 *     - Global override: `AI_CALL_COST_CREDITS`
 *     - Per-feature override: `AI_CALL_COST_CREDITS_CAMPAIGN_AUTOPILOT`
 *
 * Idempotency: every debit carries `referenceType` + `referenceId`. A replay
 * (Meta retry, our own webhook re-delivery) writes no second debit thanks to
 * the unique index on `WalletTransaction(walletId, referenceType, referenceId)`.
 */

function billingEnabled(): boolean {
  return (process.env.WALLET_BILLING_ENABLED ?? "false").toLowerCase() === "true";
}

export function isWalletBillingEnabled(): boolean {
  return billingEnabled();
}

export function getMessageCostCredits(): number {
  const raw = Number(process.env.WHATSAPP_MESSAGE_COST_CREDITS ?? "1");
  return Number.isFinite(raw) && raw > 0 ? Math.ceil(raw) : 1;
}

/**
 * DB-aware WhatsApp send cost: the SuperAdmin's `whatsapp.send` Credit Engine
 * rule wins, then the env override, then the default — so per-send pricing is
 * admin-controlled like AI costs. Falls back safely on any lookup error.
 * (activeCreditRules + resolveCost are defined below with the AI resolver.)
 */
export async function resolveMessageCostCredits(): Promise<number> {
  try {
    const cost = resolveCost(await activeCreditRules(), "whatsapp.send");
    if (cost != null && Number.isFinite(cost) && cost >= 0) return Math.ceil(cost);
  } catch (err) {
    console.warn("[billing] credit-rule lookup failed; using env/default message cost:", (err as Error).message);
  }
  return getMessageCostCredits();
}

/** Paid operational notifications are never free, even if normal sends are promotional. */
export async function resolvePaidNotificationCostCredits(): Promise<number> {
  return Math.max(1, await resolveMessageCostCredits());
}

function aiFeatureCostEnvKey(feature?: string): string | null {
  const suffix = feature
    ?.trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return suffix ? `AI_CALL_COST_CREDITS_${suffix}` : null;
}

export function getAiCostCredits(feature?: string): number {
  const featureEnvKey = aiFeatureCostEnvKey(feature);
  const configured =
    featureEnvKey && process.env[featureEnvKey]
      ? process.env[featureEnvKey]
      : process.env.AI_CALL_COST_CREDITS;
  const raw = Number(configured ?? "1");
  return Number.isFinite(raw) && raw > 0 ? Math.ceil(raw) : 1;
}

// Maps internal AI feature keys → SuperAdmin Credit Engine catalog actions, so
// the per-action costs configured at /credit-rules actually apply to charging.
// Unmapped features fall through to the env/default cost (getAiCostCredits).
export const AI_FEATURE_ACTION: Record<string, string> = {
  workspace_assistant: "ai.assistant",
  ai_agent: "ai.chat_reply", aiAgents: "ai.chat_reply", hub_chat: "ai.chat_reply", reply_suggestions: "ai.chat_reply",
  copywriting: "ai.writing", campaign_autopilot: "ai.writing", ai_command_broadcast: "ai.writing", ai_command_quick_reply: "ai.writing", ai_command_template: "ai.writing", ad_creative_variants: "ai.writing",
  template_translation: "ai.writing", chatbot_translation: "ai.writing", proposal_generator: "ai.writing", retention_winback_copy: "ai.writing",
};
/** Price of any AI action without a rule of its own. */
const AI_DEFAULT_ACTION = "ai.other";

// Short-lived cache of active credit rules so per-call cost lookups don't hit
// the DB every time. The afford-check and the debit happen seconds apart in one
// request, so a 60s TTL keeps them consistent without staleness risk.
let creditRuleCache: { at: number; rules: { action: string; cost: number; isActive: boolean }[] } | null = null;
const CREDIT_RULE_TTL_MS = 60_000;

async function activeCreditRules(): Promise<{ action: string; cost: number; isActive: boolean }[]> {
  const now = Date.now();
  if (creditRuleCache && now - creditRuleCache.at < CREDIT_RULE_TTL_MS) {
    return creditRuleCache.rules;
  }
  const rules = await prisma.creditRule.findMany({
    where: { isActive: true },
    select: { action: true, cost: true, isActive: true },
  });
  creditRuleCache = { at: now, rules };
  return rules;
}

/**
 * DB-aware AI cost resolution: the SuperAdmin's Credit Engine rule for the
 * feature's mapped action wins, then the per-feature env override, then the
 * flat default. This is what makes the admin Credit Engine actually control
 * spend instead of being cosmetic.
 */
export async function resolveAiCostCredits(feature?: string): Promise<number> {
  const action = feature ? AI_FEATURE_ACTION[feature] : undefined;
  {
    try {
      const rules = await activeCreditRules();
      const cost = (action ? resolveCost(rules, action) : null) ?? resolveCost(rules, AI_DEFAULT_ACTION);
      if (cost != null && Number.isFinite(cost) && cost >= 0) return Math.ceil(cost);
    } catch (err) {
      console.warn("[billing] credit-rule lookup failed; using env/default cost:", (err as Error).message);
    }
  }
  return getAiCostCredits(feature);
}

/** What each kind of AI action costs, for the customer's wallet page. */
export async function aiCreditPrices(): Promise<Array<{ label: string; credits: number }>> {
  return Promise.all([
    ["Question to Vani", "workspace_assistant"], ["AI chat reply", "ai_agent"], ["AI writing", "copywriting"], ["Any other AI action", undefined],
  ].map(async ([label, feature]) => ({ label: label!, credits: await resolveAiCostCredits(feature) })));
}

/**
 * Pre-check before a WhatsApp send. Throws 402 if the wallet can't afford it.
 * Always wallet-aware in postpaid mode: succeeds as long as creditLimit allows.
 */
export async function assertCanAffordMessage(
  tenantId: string,
  billing?: WhatsAppMessageBilling,
): Promise<void> {
  if (billing?.metaBillingDirect || !billingEnabled()) return;

  const cost = await resolveMessageCostCredits();
  const wallet = await prisma.wallet.findUnique({
    where: {
      tenantId_type: {
        tenantId,
        type: WalletType.WHATSAPP_USAGE,
      },
    },
  });

  // A tenant with no wallet row is treated as PREPAID with balance 0.
  // Default behavior after billing-enable: refuse sends until funded.
  if (!wallet) {
    throw new ApiError(
      ErrorCodes.QUOTA_EXCEEDED,
      402,
      "No wallet allocated for this tenant. Top up before sending.",
    );
  }
  if (wallet.status !== WalletStatus.ACTIVE) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Wallet is suspended.");
  }
  const projected = wallet.balanceCredits - cost;
  if (wallet.billingMode === WalletBillingMode.PREPAID && projected < 0) {
    throw new ApiError(
      ErrorCodes.QUOTA_EXCEEDED,
      402,
      "Insufficient wallet credits. Top up before sending.",
    );
  }
  if (
    wallet.billingMode === WalletBillingMode.POSTPAID &&
    projected < -wallet.creditLimit
  ) {
    throw new ApiError(
      ErrorCodes.QUOTA_EXCEEDED,
      402,
      "Wallet credit line limit reached.",
    );
  }
}

/**
 * Post-send debit. Idempotent on the provider message id.
 * Never throws if billing is disabled. When enabled, a debit failure rolls
 * forward — we don't undo the send because Meta already accepted it. The
 * ledger captures the negative balance for reconciliation.
 */
export async function debitMessage(
  tenantId: string,
  metaMessageId: string,
  opts: WhatsAppMessageBilling & { reason?: string; actorUserId?: string | null } = {},
): Promise<void> {
  if (opts.metaBillingDirect || !billingEnabled()) return;
  if (!metaMessageId) return; // can't be idempotent without an id

  try {
    await adjustWalletIdempotent({
      tenantId,
      actorUserId: opts.actorUserId ?? null,
      type: WalletTransactionType.MESSAGE_DEBIT,
      walletType: WalletType.WHATSAPP_USAGE,
      direction: WalletTransactionDirection.DEBIT,
      amountCredits: await resolveMessageCostCredits(),
      reason: opts.reason ?? "WhatsApp message sent",
      referenceType: "Message",
      referenceId: metaMessageId,
      // Already sent, so it is always charged, even if other sends emptied the
      // wallet after the check. assertCanAffordMessage stops the next send.
      allowNegativeBalance: true,
    });
  } catch (err) {
    // The message is already on the wire. Log and continue; reconciliation
    // will catch any drift.
    console.error("[billing] debitMessage failed (send already done):", err);
  }
}

/**
 * Atomically reserves one paid-notification charge before the provider call.
 * Unlike the legacy afford-check-then-send path, this serializable wallet
 * mutation prevents concurrent sends from all passing the same stale balance.
 * The deterministic delivery id makes retries idempotent. Call
 * releasePaidNotification when Meta rejects the provider call or later reports
 * a terminal delivery failure.
 */
export async function reservePaidNotification(
  tenantId: string,
  deliveryId: string,
  opts: { actorUserId?: string | null; reason?: string } = {},
) {
  if (!billingEnabled()) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      503,
      "Wallet billing must be enabled for paid WhatsApp notifications.",
    );
  }
  if (!deliveryId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Notification delivery id is required.");
  }
  return adjustWalletIdempotent({
    tenantId,
    actorUserId: opts.actorUserId ?? null,
    type: WalletTransactionType.MESSAGE_DEBIT,
    walletType: WalletType.WHATSAPP_USAGE,
    direction: WalletTransactionDirection.DEBIT,
    amountCredits: await resolvePaidNotificationCostCredits(),
    reason: opts.reason ?? "Paid WhatsApp notification credit reservation",
    referenceType: "NotificationReservation",
    referenceId: deliveryId,
  });
}

/** Exact, idempotent release of a notification reservation. */
export async function releasePaidNotification(
  tenantId: string,
  deliveryId: string,
  reason = "Paid WhatsApp notification credit returned",
): Promise<void> {
  if (!billingEnabled() || !deliveryId) return;
  try {
    const originalDebit = await prisma.walletTransaction.findFirst({
      where: {
        tenantId,
        referenceType: "NotificationReservation",
        referenceId: deliveryId,
      },
      select: { amountCredits: true },
    });
    if (!originalDebit) return;
    await adjustWalletIdempotent({
      tenantId,
      actorUserId: null,
      type: WalletTransactionType.CREDIT_REVERSAL,
      walletType: WalletType.WHATSAPP_USAGE,
      direction: WalletTransactionDirection.CREDIT,
      amountCredits: originalDebit.amountCredits,
      reason,
      referenceType: "NotificationCompensation",
      referenceId: deliveryId,
    });
  } catch (err) {
    console.error("[billing] releasePaidNotification failed:", err);
  }
}

/**
 * Compensating credit for a message that was accepted (and debited) but
 * later hard-fails delivery per Meta's own status webhook — the tenant
 * paid for a send that never reached the recipient. Idempotent per
 * message via a distinct referenceType so it can never double-fire, and
 * can never collide with the original MESSAGE_DEBIT's unique key.
 *
 * Credits back the EXACT amount the original debit charged (read from
 * that WalletTransaction), not a freshly recomputed cost — pricing could
 * have changed between send and this failure callback, and crediting a
 * different amount than was actually charged would itself be a drift.
 * No-op if no original debit is found (billing was disabled at send
 * time, or the debit itself failed) — there's nothing to reverse.
 */
export async function compensateFailedMessage(
  tenantId: string,
  metaMessageId: string,
  opts: { reason?: string; referenceType?: string } = {},
): Promise<void> {
  if (!billingEnabled()) return;
  if (!metaMessageId) return;

  try {
    const originalDebit = await prisma.walletTransaction.findFirst({
      where: { tenantId, referenceType: "Message", referenceId: metaMessageId },
      select: { amountCredits: true },
    });
    if (!originalDebit) return;

    await adjustWalletIdempotent({
      tenantId,
      actorUserId: null,
      type: WalletTransactionType.CREDIT_REVERSAL,
      walletType: WalletType.WHATSAPP_USAGE,
      direction: WalletTransactionDirection.CREDIT,
      amountCredits: originalDebit.amountCredits,
      reason: opts.reason ?? "Compensating credit: message failed delivery after acceptance",
      referenceType: opts.referenceType ?? "MessageCompensation",
      referenceId: metaMessageId,
    });
  } catch (err) {
    console.error("[billing] compensateFailedMessage failed:", err);
  }
}

/**
 * Pre-check for an AI call. Throws 402 if the wallet can't afford it.
 */
export async function assertCanAffordAi(
  tenantId: string,
  feature?: string,
): Promise<void> {
  // Monthly AI spending limit applies whether or not wallet billing is on (ADR-077).
  await assertAiSpendAllowed(tenantId);
  const credits = await aiCreditsEnabled();
  if (!billingEnabled() && !credits) return;
  if (credits) await ensureMonthlyAiCredits(tenantId);

  const cost = await resolveAiCostCredits(feature);
  if (cost === 0) return;
  const wallet = await prisma.wallet.findUnique({
    where: {
      tenantId_type: {
        tenantId,
        type: WalletType.AI_CREDIT,
      },
    },
  });
  if (!wallet) {
    // Create a separate AI wallet row on first AI use, then fail with a
    // clear "top up AI credits" message. This keeps WhatsApp credits
    // isolated instead of silently spending them on model calls.
    await ensureWallet(tenantId, WalletType.AI_CREDIT);
    throw new ApiError(
      ErrorCodes.QUOTA_EXCEEDED,
      402,
      "No AI credits left. A business admin can add credits in Wallet.",
    );
  }
  if (wallet.status !== WalletStatus.ACTIVE) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Wallet is suspended.");
  }
  const projected = wallet.balanceCredits - cost;
  if (wallet.billingMode === WalletBillingMode.PREPAID && projected < 0) {
    throw new ApiError(
      ErrorCodes.QUOTA_EXCEEDED,
      402,
      "Not enough AI credits. A business admin can add credits in Wallet.",
    );
  }
  if (
    wallet.billingMode === WalletBillingMode.POSTPAID &&
    projected < -wallet.creditLimit
  ) {
    throw new ApiError(
      ErrorCodes.QUOTA_EXCEEDED,
      402,
      "Wallet credit line limit reached.",
    );
  }
}

/**
 * Post-call debit for AI usage. Idempotent on the AiUsage row id when supplied.
 */
export async function debitAi(
  tenantId: string,
  args: {
    aiUsageId?: string | null;
    feature?: string;
    reason?: string;
  } = {},
): Promise<void> {
  if (!billingEnabled() && !(await aiCreditsEnabled())) return;

  try {
    const amountCredits = await resolveAiCostCredits(args.feature);
    if (amountCredits === 0) return;
    const { wallet, transaction, ...replay } = await adjustWalletIdempotent({
      tenantId,
      type: WalletTransactionType.AI_DEBIT,
      walletType: WalletType.AI_CREDIT,
      direction: WalletTransactionDirection.DEBIT,
      amountCredits,
      reason: args.reason ?? `AI call (${args.feature ?? "generic"})`,
      referenceType: "AiUsage",
      referenceId: args.aiUsageId ?? null,
      // The AI answer was already produced, so it is always charged (as ADR-109).
      allowNegativeBalance: true,
    });
    if (!("idempotent" in replay)) alertLowAiCredits(tenantId, transaction.balanceAfterCredits, amountCredits, wallet.lowBalanceThreshold);
  } catch (err) {
    console.error("[billing] debitAi failed:", err);
  }
}
