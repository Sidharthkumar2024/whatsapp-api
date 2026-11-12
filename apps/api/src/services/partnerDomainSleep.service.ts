/**
 * Partner domain sleep. Tiers with `requiresLivePaidCustomer` (Free
 * White-label, 2-Year White-label) need at least one live paid customer. After
 * SLEEP_AFTER_DAYS without one, the partner's custom domains sleep: they show a
 * "service paused" page with the partner's contacts, take no sign-ups, and
 * customers can't sign in there. Nothing else stops — numbers, chatbots,
 * campaigns and reminders keep running. The partner is warned WARN_DAYS before,
 * and the next paid customer wakes the domains at once.
 *
 * Domain rows are never touched: "asleep" is a partner-level flag, so DNS and
 * SSL verification state survive a sleep.
 */
import { prisma, Prisma, SubscriptionStatus } from "@nexaflow/db";
import { sendEmail } from "./email.service";

type Tx = Prisma.TransactionClient;
export const SLEEP_AFTER_DAYS = 60;
export const WARN_DAYS = 7;
const DAY = 86_400_000;

export interface SleepState {
  requires: boolean;
  liveCount: number;
  noLivePaidSince: Date | null;
  warnedAt: Date | null;
  asleepSince: Date | null;
}

export interface SleepDecision {
  noLivePaidSince: Date | null;
  warnedAt: Date | null;
  asleepSince: Date | null;
  /** Date the domain sleeps (or slept), for the warning and the partner UI. */
  sleepsAt: Date | null;
  event: "none" | "warn" | "sleep" | "wake";
}

/** Pure: what the partner's sleep fields should become now. */
export function sleepDecision(s: SleepState, now: Date): SleepDecision {
  if (!s.requires || s.liveCount > 0) {
    return { noLivePaidSince: null, warnedAt: null, asleepSince: null, sleepsAt: null, event: s.asleepSince ? "wake" : "none" };
  }
  const since = s.noLivePaidSince ?? now;
  const sleepsAt = new Date(since.getTime() + SLEEP_AFTER_DAYS * DAY);
  if (s.asleepSince) return { noLivePaidSince: since, warnedAt: s.warnedAt, asleepSince: s.asleepSince, sleepsAt, event: "none" };
  if (now >= sleepsAt) return { noLivePaidSince: since, warnedAt: s.warnedAt, asleepSince: now, sleepsAt, event: "sleep" };
  if (!s.warnedAt && now.getTime() >= sleepsAt.getTime() - WARN_DAYS * DAY) {
    return { noLivePaidSince: since, warnedAt: now, asleepSince: null, sleepsAt, event: "warn" };
  }
  return { noLivePaidSince: since, warnedAt: s.warnedAt, asleepSince: null, sleepsAt, event: "none" };
}

export function livePaidCustomerWhere(partnerTenantId: string, now: Date): Prisma.SubscriptionWhereInput {
  return {
    tenant: { parentTenantId: partnerTenantId, type: "BUSINESS" },
    status: SubscriptionStatus.ACTIVE,
    isTrial: false,
    currentPeriodEnd: { gt: now },
  };
}

export async function notifyPartnerOwners(partnerTenantId: string, subject: string, text: string) {
  const owners = await prisma.user.findMany({
    where: { tenantId: partnerTenantId, role: "WHITE_LABEL_ADMIN", status: "ACTIVE", OR: [{ partnerRole: "OWNER" }, { partnerRole: null }] },
    select: { email: true },
    take: 5,
  });
  for (const o of owners) {
    await sendEmail({ tenantId: partnerTenantId, to: o.email, subject, text }).catch(() => undefined);
  }
}

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Runs on the hourly partner job. Looks at partners whose tier needs a live
 * paid customer, plus any partner already counting down or asleep (so a tier
 * change wakes them too).
 */
export async function evaluatePartnerDomainSleep(now = new Date()) {
  const partners = await prisma.tenant.findMany({
    where: {
      type: "WHITE_LABEL",
      OR: [
        { partnerTier: { requiresLivePaidCustomer: true } },
        { noLivePaidSince: { not: null } },
        { domainAsleepSince: { not: null } },
      ],
    },
    select: {
      id: true, name: true, noLivePaidSince: true, domainSleepWarnedAt: true, domainAsleepSince: true,
      partnerTier: { select: { requiresLivePaidCustomer: true } },
    },
    take: 5000,
  });
  const counts = { checked: partners.length, warned: 0, slept: 0, woke: 0 };
  for (const p of partners) {
    const liveCount = await prisma.subscription.count({ where: livePaidCustomerWhere(p.id, now) });
    const d = sleepDecision({
      requires: !!p.partnerTier?.requiresLivePaidCustomer, liveCount,
      noLivePaidSince: p.noLivePaidSince, warnedAt: p.domainSleepWarnedAt, asleepSince: p.domainAsleepSince,
    }, now);
    const changed = d.noLivePaidSince?.getTime() !== p.noLivePaidSince?.getTime()
      || d.warnedAt?.getTime() !== p.domainSleepWarnedAt?.getTime()
      || d.asleepSince?.getTime() !== p.domainAsleepSince?.getTime();
    if (!changed) continue;
    // Guarded on the values we read, so a wake from a concurrent activation is never undone.
    const updated = await prisma.tenant.updateMany({
      where: { id: p.id, noLivePaidSince: p.noLivePaidSince, domainSleepWarnedAt: p.domainSleepWarnedAt, domainAsleepSince: p.domainAsleepSince },
      data: { noLivePaidSince: d.noLivePaidSince, domainSleepWarnedAt: d.warnedAt, domainAsleepSince: d.asleepSince },
    });
    if (updated.count === 0 || d.event === "none") continue;
    if (d.event === "warn") {
      counts.warned++;
      await notifyPartnerOwners(p.id, "Your custom domain will pause soon",
        `You have no live paid customer. On ${day(d.sleepsAt!)} your custom domain will show a "service paused" page and stop taking sign-ups.\n\n` +
        "Your customers' numbers, chatbots and campaigns keep running. Activate one paid customer before then to keep the domain open.");
    } else if (d.event === "sleep") {
      counts.slept++;
      await notifyPartnerOwners(p.id, "Your custom domain is paused",
        `After ${SLEEP_AFTER_DAYS} days with no live paid customer, your custom domain now shows a "service paused" page.\n\n` +
        "Your customers' numbers, chatbots and campaigns keep running. Activate a paid customer and the domain opens again at once.");
    } else {
      counts.woke++;
    }
    // Audit rows need a user; the job has none. The partner row keeps the
    // timestamps and the owners get the email, so the event stays traceable.
    console.info(`[partner-domain-sleep] ${p.id} ${d.event}`);
  }
  return counts;
}

/** Called in the same transaction that makes a customer paid: wake at once. */
export async function wakePartnerDomains(tx: Tx, partnerTenantId: string) {
  await tx.tenant.updateMany({
    where: { id: partnerTenantId, OR: [{ noLivePaidSince: { not: null } }, { domainAsleepSince: { not: null } }] },
    data: { noLivePaidSince: null, domainSleepWarnedAt: null, domainAsleepSince: null },
  });
}

// ---------------------------------------------------------------------------
// Host lookup for the sign-in / sign-up / paused pages
// ---------------------------------------------------------------------------

export function normalizeHost(raw: string | null | undefined): string | null {
  const host = raw?.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0].replace(/:\d+$/, "").replace(/\.$/, "");
  return host && /^[a-z0-9.-]{3,253}$/.test(host) ? host : null;
}

/** The partner that owns a verified custom domain, with its sleep flag and public brand. */
export async function partnerForHost(rawHost: string | null | undefined) {
  const host = normalizeHost(rawHost);
  if (!host) return null;
  const domain = await prisma.domain.findUnique({
    where: { domain: host },
    select: {
      status: true,
      tenant: { select: { id: true, type: true } },
      partnerTenantId: true,
    },
  });
  if (!domain || domain.status !== "LIVE") return null;
  const partnerId = domain.tenant.type === "WHITE_LABEL" ? domain.tenant.id : domain.partnerTenantId;
  if (!partnerId) return null;
  const partner = await prisma.tenant.findFirst({
    where: { id: partnerId, type: "WHITE_LABEL" },
    select: {
      id: true, name: true, status: true, domainAsleepSince: true,
      branding: {
        select: {
          brandName: true, logoUrl: true, logoDarkUrl: true, faviconUrl: true, primaryColor: true,
          loginTitle: true, loginSubtitle: true, supportEmail: true, supportPhone: true, supportWhatsapp: true,
          termsUrl: true, privacyUrl: true,
        },
      },
    },
  });
  return partner;
}

export async function portalStatusForHost(rawHost: string | null | undefined) {
  const partner = await partnerForHost(rawHost);
  if (!partner) return { found: false as const };
  const b = partner.branding;
  const asleep = !!partner.domainAsleepSince;
  return {
    found: true as const,
    asleep,
    // Lazy: partnerSignup imports this module.
    signupsOpen: await (await import("./partnerSignup.service")).partnerSignupsOpen(partner),
    brand: {
      name: b?.brandName || partner.name,
      logoUrl: b?.logoUrl ?? null, logoDarkUrl: b?.logoDarkUrl ?? null, faviconUrl: b?.faviconUrl ?? null,
      primaryColor: b?.primaryColor ?? null, loginTitle: b?.loginTitle ?? null, loginSubtitle: b?.loginSubtitle ?? null,
      supportEmail: b?.supportEmail ?? null, supportPhone: b?.supportPhone ?? null, supportWhatsapp: b?.supportWhatsapp ?? null,
      termsUrl: b?.termsUrl ?? null, privacyUrl: b?.privacyUrl ?? null,
    },
  };
}

/** The asleep partner behind the browser's Origin, if the request came from one of its custom domains. */
export async function asleepPartnerForOrigin(origin: string | null | undefined) {
  if (!origin) return null;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return null;
  }
  const partner = await partnerForHost(host);
  return partner?.domainAsleepSince ? partner : null;
}

export function pausedMessage(partner: { name: string; branding: { brandName: string | null; supportEmail: string | null; supportPhone: string | null } | null }) {
  const name = partner.branding?.brandName || partner.name;
  const contact = partner.branding?.supportEmail || partner.branding?.supportPhone;
  return `${name} has paused this service for now. Your WhatsApp numbers, chatbots and campaigns are still running.${contact ? ` Contact ${contact}.` : ""}`;
}

/** For the partner plan page: whether the rule applies and where the countdown is. */
export async function getPartnerDomainSleepStatus(partnerTenantId: string, now = new Date()) {
  const p = await prisma.tenant.findFirst({
    where: { id: partnerTenantId, type: "WHITE_LABEL" },
    select: { noLivePaidSince: true, domainSleepWarnedAt: true, domainAsleepSince: true, partnerTier: { select: { requiresLivePaidCustomer: true } } },
  });
  if (!p) return null;
  const requires = !!p.partnerTier?.requiresLivePaidCustomer;
  const liveCount = requires ? await prisma.subscription.count({ where: livePaidCustomerWhere(partnerTenantId, now) }) : 0;
  const d = sleepDecision({ requires, liveCount, noLivePaidSince: p.noLivePaidSince, warnedAt: p.domainSleepWarnedAt, asleepSince: p.domainAsleepSince }, now);
  return {
    requiresLivePaidCustomer: requires,
    livePaidCustomers: liveCount,
    asleep: !!p.domainAsleepSince,
    asleepSince: p.domainAsleepSince,
    sleepsAt: p.domainAsleepSince ? null : d.sleepsAt,
  };
}

/** The partner behind the browser's Origin when it is one of its LIVE custom domains. */
export async function partnerForOrigin(origin: string | null | undefined) {
  if (!origin) return null;
  try {
    return await partnerForHost(new URL(origin).host);
  } catch {
    return null;
  }
}
