/**
 * Super Admin → Trials: every partner-sold trial in a period, where it came
 * from, how long it has left, and whether it turned into a paid account.
 * A handful of batched queries, never one per customer.
 */
import { prisma } from "@nexaflow/db";

const DAY = 86_400_000;
export const ENDING_SOON_DAYS = 2;

export type TrialState = "in_trial" | "ending_soon" | "activated" | "lapsed";

/** Pure: a customer's trial state from its latest subscription and whether it was ever activated. */
export function trialState(
  sub: { status: string; isTrial: boolean; trialEndsAt: Date | null } | null,
  activated: boolean,
  now: Date,
): TrialState | null {
  if (activated && sub && !sub.isTrial) return "activated";
  if (!sub?.isTrial) return activated ? "activated" : null;
  if (sub.status === "ACTIVE" && sub.trialEndsAt && sub.trialEndsAt > now) {
    return sub.trialEndsAt.getTime() - now.getTime() <= ENDING_SOON_DAYS * DAY ? "ending_soon" : "in_trial";
  }
  return "lapsed";
}

export interface TrialRow {
  customerId: string; customerName: string;
  partnerId: string; partnerName: string;
  source: "domain_signup" | "added_by_partner";
  planName: string | null;
  startedAt: Date; trialEndsAt: Date | null; daysLeft: number | null;
  state: TrialState;
  ownerEmail: string | null; ownerVerified: boolean;
  activatedAt: Date | null;
}

export interface TrialsSummary {
  inTrial: number; endingSoon: number; activated: number; lapsed: number;
  /** activated ÷ (activated + lapsed), as a whole percent; null with no finished trials. */
  conversionPercent: number | null;
}

export function summarize(rows: Pick<TrialRow, "state">[]): TrialsSummary {
  const n = (s: TrialState) => rows.filter((r) => r.state === s).length;
  const activated = n("activated");
  const lapsed = n("lapsed");
  return {
    inTrial: n("in_trial"), endingSoon: n("ending_soon"), activated, lapsed,
    conversionPercent: activated + lapsed > 0 ? Math.round((activated / (activated + lapsed)) * 100) : null,
  };
}

export async function getTrialsBoard(opts: { days: number; partnerId?: string }, now = new Date()) {
  const since = new Date(now.getTime() - opts.days * DAY);
  const customers = await prisma.tenant.findMany({
    where: {
      type: "BUSINESS",
      parentTenantId: opts.partnerId ? opts.partnerId : { not: null },
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
    select: {
      id: true, name: true, createdAt: true,
      parentTenant: { select: { id: true, name: true } },
      subscriptions: {
        orderBy: { createdAt: "desc" }, take: 1,
        select: { status: true, isTrial: true, trialEndsAt: true, plan: { select: { displayName: true } } },
      },
      users: {
        where: { role: "BUSINESS_ADMIN" }, orderBy: { createdAt: "asc" }, take: 1,
        select: { email: true, status: true },
      },
    },
  });
  const ids = customers.map((c) => c.id);
  const [activations, signups] = ids.length ? await Promise.all([
    prisma.partnerAccountCharge.findMany({
      where: { customerTenantId: { in: ids }, kind: "ACTIVATION" },
      orderBy: { createdAt: "asc" },
      select: { customerTenantId: true, createdAt: true },
    }),
    prisma.auditLog.findMany({
      where: { tenantId: { in: ids }, action: "SIGNUP" },
      select: { tenantId: true },
    }),
  ]) : [[], []];
  const activatedAt = new Map<string, Date>();
  for (const a of activations) if (!activatedAt.has(a.customerTenantId)) activatedAt.set(a.customerTenantId, a.createdAt);
  const signedUp = new Set(signups.map((s) => s.tenantId));

  const rows: TrialRow[] = [];
  for (const c of customers) {
    const sub = c.subscriptions[0] ?? null;
    const state = trialState(sub, activatedAt.has(c.id), now);
    if (!state || !c.parentTenant) continue;
    const owner = c.users[0];
    const trialEndsAt = sub?.isTrial ? sub.trialEndsAt : null;
    rows.push({
      customerId: c.id, customerName: c.name,
      partnerId: c.parentTenant.id, partnerName: c.parentTenant.name,
      source: signedUp.has(c.id) ? "domain_signup" : "added_by_partner",
      planName: sub?.plan?.displayName ?? null,
      startedAt: c.createdAt, trialEndsAt,
      daysLeft: trialEndsAt && (state === "in_trial" || state === "ending_soon") ? Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / DAY)) : null,
      state,
      ownerEmail: owner?.email ?? null,
      ownerVerified: owner?.status === "ACTIVE",
      activatedAt: activatedAt.get(c.id) ?? null,
    });
  }
  return { since, rows, summary: summarize(rows) };
}
