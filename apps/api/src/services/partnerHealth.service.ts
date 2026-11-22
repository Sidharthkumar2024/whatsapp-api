/**
 * Super Admin → Partner health: one row per partner with what needs watching
 * (tier fee, live paid customers, trials, domain sleep, SMTP, wallet) and the
 * reasons a partner needs attention. Counts come from a handful of grouped
 * queries, not one query per partner.
 */
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, WalletType } from "@nexaflow/shared";
import { tierFeeStatus } from "./partnerProgram.service";
import { sleepDecision, SLEEP_AFTER_DAYS } from "./partnerDomainSleep.service";

const DAY = 86_400_000;
export const SLEEP_SOON_DAYS = 14;

export interface HealthRow {
  id: string; name: string; status: string; createdAt: Date;
  tier: { id: string; name: string; feePaise: number; maxTrials: number; requiresLivePaidCustomer: boolean } | null;
  fee: { feePaise: number; paidUntil: Date | null; dueBy: Date | null; overdue: boolean };
  livePaidCustomers: number;
  openTrials: number;
  domain: { liveDomains: number; asleep: boolean; asleepSince: Date | null; sleepsAt: Date | null };
  smtp: { state: "none" | "off" | "on"; failing: boolean; lastError: string | null };
  walletBalancePaise: number | null;
  referredCustomers: number;
  attention: string[];
}

/** Pure: why a partner needs a look, most urgent first. */
export function attentionReasons(r: Omit<HealthRow, "attention">, now: Date): string[] {
  const out: string[] = [];
  if (r.status !== "ACTIVE") out.push(`Partner is ${r.status.toLowerCase()}`);
  if (r.domain.asleep) out.push("Custom domain is asleep");
  else if (r.domain.sleepsAt && r.domain.sleepsAt.getTime() - now.getTime() <= SLEEP_SOON_DAYS * DAY) {
    out.push(`Domain sleeps in ${Math.max(0, Math.ceil((r.domain.sleepsAt.getTime() - now.getTime()) / DAY))} days`);
  }
  if (r.fee.overdue) out.push("Tier fee overdue");
  if (r.smtp.failing) out.push("Their email server is failing");
  if (r.tier && r.tier.maxTrials > 0 && r.openTrials >= r.tier.maxTrials) out.push("All trial slots in use");
  if (r.walletBalancePaise !== null && r.walletBalancePaise <= 0 && r.tier && r.livePaidCustomers + r.openTrials > 0) {
    out.push("Partner wallet is empty");
  }
  return out;
}

export async function getPartnerHealth(now = new Date()): Promise<HealthRow[]> {
  const partners = await prisma.tenant.findMany({
    where: { type: "WHITE_LABEL" },
    orderBy: { name: "asc" },
    take: 2000,
    select: {
      id: true, name: true, status: true, createdAt: true, partnerTierSince: true, partnerTierPaidUntil: true, partnerFirstTermPaymentRequired: true,
      noLivePaidSince: true, domainSleepWarnedAt: true, domainAsleepSince: true,
      partnerTier: { select: { id: true, name: true, feePaise: true, termMonths: true, maxTrials: true, requiresLivePaidCustomer: true } },
    },
  });
  if (partners.length === 0) return [];
  const ids = partners.map((p) => p.id);

  const [subs, wallets, smtps, domains, referrals] = await Promise.all([
    prisma.$queryRaw<Array<{ pid: string; live: bigint; trials: bigint }>>(Prisma.sql`
      SELECT t."parentTenantId" AS pid,
        COUNT(*) FILTER (WHERE s."isTrial" = false AND s."currentPeriodEnd" > ${now}) AS live,
        COUNT(*) FILTER (WHERE s."isTrial" = true AND s."trialEndsAt" > ${now}) AS trials
      FROM "Subscription" s JOIN "Tenant" t ON t."id" = s."tenantId"
      WHERE t."type" = 'BUSINESS' AND t."parentTenantId" IN (${Prisma.join(ids)}) AND s."status" = 'ACTIVE'
      GROUP BY t."parentTenantId"`),
    prisma.wallet.findMany({ where: { tenantId: { in: ids }, type: WalletType.PARTNER_CREDIT }, select: { tenantId: true, balanceCredits: true } }),
    prisma.partnerSmtpConfig.findMany({
      where: { partnerTenantId: { in: ids } },
      select: { partnerTenantId: true, enabled: true, verifiedAt: true, lastError: true, lastFailedAt: true },
    }),
    prisma.domain.groupBy({ by: ["tenantId"], where: { tenantId: { in: ids }, status: "LIVE" }, _count: { _all: true } }),
    prisma.tenant.groupBy({ by: ["referredByPartnerId"], where: { referredByPartnerId: { in: ids } }, _count: { _all: true } }),
  ]);
  const subBy = new Map(subs.map((s) => [s.pid, { live: Number(s.live), trials: Number(s.trials) }]));
  const walletBy = new Map(wallets.map((w) => [w.tenantId, w.balanceCredits]));
  const smtpBy = new Map(smtps.map((s) => [s.partnerTenantId, s]));
  const domainBy = new Map(domains.map((d) => [d.tenantId, d._count._all]));
  const refBy = new Map(referrals.map((r) => [r.referredByPartnerId!, r._count._all]));

  return partners.map((p) => {
    const c = subBy.get(p.id) ?? { live: 0, trials: 0 };
    const fee = tierFeeStatus(p.partnerTier, p.partnerTierPaidUntil, now, p.partnerTierSince, p.partnerFirstTermPaymentRequired);
    const sleep = sleepDecision({
      requires: !!p.partnerTier?.requiresLivePaidCustomer, liveCount: c.live,
      noLivePaidSince: p.noLivePaidSince, warnedAt: p.domainSleepWarnedAt, asleepSince: p.domainAsleepSince,
    }, now);
    const smtp = smtpBy.get(p.id);
    // Failing = the latest event on their server is a failure.
    const failing = !!smtp?.lastFailedAt && (!smtp.verifiedAt || smtp.lastFailedAt > smtp.verifiedAt);
    const row: Omit<HealthRow, "attention"> = {
      id: p.id, name: p.name, status: p.status, createdAt: p.createdAt,
      tier: p.partnerTier ? {
        id: p.partnerTier.id, name: p.partnerTier.name, feePaise: p.partnerTier.feePaise,
        maxTrials: p.partnerTier.maxTrials, requiresLivePaidCustomer: p.partnerTier.requiresLivePaidCustomer,
      } : null,
      fee: { feePaise: fee.feePaise, paidUntil: fee.paidUntil, dueBy: fee.dueBy, overdue: fee.overdue },
      livePaidCustomers: c.live,
      openTrials: c.trials,
      domain: {
        liveDomains: domainBy.get(p.id) ?? 0,
        asleep: !!p.domainAsleepSince,
        asleepSince: p.domainAsleepSince,
        sleepsAt: p.domainAsleepSince ? null : sleep.sleepsAt,
      },
      smtp: { state: !smtp ? "none" : smtp.enabled ? "on" : "off", failing, lastError: failing ? smtp!.lastError : null },
      walletBalancePaise: walletBy.get(p.id) ?? null,
      referredCustomers: refBy.get(p.id) ?? 0,
    };
    return { ...row, attention: attentionReasons(row, now) };
  });
}

/**
 * Super Admin: wake a partner's domains and give them a fresh countdown
 * (SLEEP_AFTER_DAYS from now). The job puts them back to sleep only if they
 * still have no live paid customer when the new countdown ends.
 */
export async function restartDomainCountdown(partnerTenantId: string, now = new Date()) {
  const p = await prisma.tenant.findFirst({
    where: { id: partnerTenantId, type: "WHITE_LABEL" },
    select: { id: true, noLivePaidSince: true, domainAsleepSince: true },
  });
  if (!p) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner not found.");
  await prisma.tenant.update({
    where: { id: p.id },
    data: { noLivePaidSince: now, domainSleepWarnedAt: null, domainAsleepSince: null },
  });
  return {
    before: { noLivePaidSince: p.noLivePaidSince, domainAsleepSince: p.domainAsleepSince },
    sleepsAt: new Date(now.getTime() + SLEEP_AFTER_DAYS * DAY),
  };
}
