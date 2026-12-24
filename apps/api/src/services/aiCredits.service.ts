import { prisma } from "@nexaflow/db";
import { UserRole, WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { notifyTenantRoles } from "./notification.service";
import { adjustWalletIdempotent } from "./wallet.service";

// AI credits (ADR-133). WhatsApp messages are paid to Meta by the customer, so
// the wallet pays for AI only. Separate from WALLET_BILLING_ENABLED, which
// also charges messages and stays off.

const SETTING_ID = "platform";
const TTL_MS = 15_000;
let cache: { at: number; enabled: boolean } | null = null;

/** Super Admin's switch. A failed read keeps the last known answer, or off. */
export async function aiCreditsEnabled(now = Date.now()): Promise<boolean> {
  if (cache && now - cache.at < TTL_MS) return cache.enabled;
  try {
    const row = await prisma.platformSetting.findUnique({ where: { id: SETTING_ID }, select: { aiCreditsEnabled: true } });
    cache = { at: now, enabled: row?.aiCreditsEnabled === true };
  } catch {
    return cache?.enabled ?? false;
  }
  return cache.enabled;
}

export async function setAiCreditsEnabled(enabled: boolean): Promise<void> {
  await prisma.platformSetting.upsert({
    where: { id: SETTING_ID }, create: { id: SETTING_ID, aiCreditsEnabled: enabled }, update: { aiCreditsEnabled: enabled },
  });
  cache = { at: Date.now(), enabled };
}

/**
 * Adds the plan's monthly AI credits once per calendar month (UTC), the first
 * time the wallet is used or opened that month. Unused credits stay.
 */
export async function ensureMonthlyAiCredits(tenantId: string, now = new Date()): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { aiCreditsPerMonth: true, status: true } });
  if (tenant?.status !== "ACTIVE" || !(tenant.aiCreditsPerMonth > 0)) return;
  await adjustWalletIdempotent({
    tenantId,
    walletType: WalletType.AI_CREDIT,
    type: WalletTransactionType.CREDIT_ALLOCATION,
    direction: WalletTransactionDirection.CREDIT,
    amountCredits: tenant.aiCreditsPerMonth,
    reason: "AI credits included in your plan this month",
    referenceType: "PlanAiCredits",
    referenceId: now.toISOString().slice(0, 7),
  });
}

/** Tells business admins once, when a charge takes the balance below their alert level. */
export function alertLowAiCredits(tenantId: string, balanceAfter: number, charged: number, threshold: number): void {
  const before = balanceAfter + charged;
  const empty = balanceAfter <= 0 && before > 0;
  if (!empty && !(balanceAfter < threshold && before >= threshold)) return;
  void notifyTenantRoles({
    tenantId, roles: [UserRole.BUSINESS_ADMIN], type: "AI_LIMIT",
    title: empty ? "AI credits are finished" : "AI credits are running low",
    body: empty ? "Vani and other AI tools are paused until you add credits. Chats go to your team." : `${balanceAfter.toLocaleString("en-IN")} AI credits are left.`,
    linkUrl: "/dashboard/wallet",
  }).catch((error) => console.warn("[ai-credits] alert failed", error));
}
