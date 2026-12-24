import { prismaRead as prisma } from "@nexaflow/db";
import { RECENT_PLAN_REQUESTS, resolvePlanRequests } from "./adminPlanRequests.service";

// The super admin's "waiting for you" list (ADR-131). Read only: every item
// links to the page where the work is done and its own permission applies.

const DAY = 86_400_000;
const live = { status: { not: "DELETED" as const } };
const byName = { tenant: { select: { name: true } } };

export interface WorkItem { key: string; count: number; examples: string[]; href: string; urgent: boolean }

export async function getAdminWorkQueue(now = new Date()): Promise<{ generatedAt: string; items: WorkItem[] }> {
  const inDays = (days: number) => new Date(now.getTime() + days * DAY);
  const tickets = { status: { in: ["NEW" as const, "OPEN" as const] } };
  const recharges = { status: "PENDING" as const, tenant: live };
  const applications = { status: "PENDING" };
  const trials = { status: "ACTIVE" as const, isTrial: true, trialEndsAt: { lte: inDays(3) }, tenant: live };
  const renewals = { status: "ACTIVE" as const, isTrial: false, currentPeriodEnd: { lte: inDays(7) }, tenant: live };
  const migrations = { status: { in: ["ELIGIBLE" as const, "OTP_REQUESTED" as const, "OTP_VERIFIED" as const, "FAILED" as const] }, tenant: live };
  const domains = { status: "FAILED" as const, tenant: live };
  const tokens = { ...live, wabaTokenExpiresAt: { lte: inDays(7) } };

  const [planLogs, plans, ticketCount, ticketRows, urgentTickets, rechargeCount, rechargeRows, applicationCount, applicationRows, trialCount, trialRows,
    renewalCount, renewalRows, migrationCount, migrationRows, domainCount, domainRows, tokenCount, tokenRows] = await Promise.all([
    prisma.auditLog.findMany(RECENT_PLAN_REQUESTS), prisma.plan.findMany({ select: { id: true } }),
    prisma.supportTicket.count({ where: tickets }), prisma.supportTicket.findMany({ where: tickets, orderBy: { createdAt: "asc" }, take: 3, select: { subject: true } }), prisma.supportTicket.count({ where: { ...tickets, priority: "URGENT" } }),
    prisma.rechargeRequest.count({ where: recharges }), prisma.rechargeRequest.findMany({ where: recharges, orderBy: { createdAt: "asc" }, take: 3, select: byName }),
    prisma.partnerApplication.count({ where: applications }), prisma.partnerApplication.findMany({ where: applications, orderBy: { createdAt: "asc" }, take: 3, select: { company: true } }),
    prisma.subscription.count({ where: trials }), prisma.subscription.findMany({ where: trials, orderBy: { trialEndsAt: "asc" }, take: 3, select: byName }),
    prisma.subscription.count({ where: renewals }), prisma.subscription.findMany({ where: renewals, orderBy: { currentPeriodEnd: "asc" }, take: 3, select: byName }),
    prisma.numberMigration.count({ where: migrations }), prisma.numberMigration.findMany({ where: migrations, orderBy: { createdAt: "asc" }, take: 3, select: byName }),
    prisma.domain.count({ where: domains }), prisma.domain.findMany({ where: domains, orderBy: { updatedAt: "desc" }, take: 3, select: { domain: true } }),
    prisma.tenant.count({ where: tokens }), prisma.tenant.findMany({ where: tokens, orderBy: { wabaTokenExpiresAt: "asc" }, take: 3, select: { name: true } }),
  ]);
  const plansWaiting = (await resolvePlanRequests(planLogs, new Set(plans.map((plan) => plan.id)))).filter((request) => request.activationStatus === "REQUESTED");
  const names = (rows: Array<{ tenant: { name: string } }>) => rows.map((row) => row.tenant.name);

  const items: WorkItem[] = [
    { key: "tickets", count: ticketCount, examples: ticketRows.map((row) => row.subject), href: "/platform-support", urgent: urgentTickets > 0 },
    { key: "planRequests", count: plansWaiting.length, examples: plansWaiting.slice(0, 3).map((request) => request.tenant?.name ?? ""), href: "/billing", urgent: true },
    { key: "recharges", count: rechargeCount, examples: names(rechargeRows), href: "/recharge-requests", urgent: true },
    { key: "tokens", count: tokenCount, examples: tokenRows.map((row) => row.name), href: "/tenants", urgent: true },
    { key: "domains", count: domainCount, examples: domainRows.map((row) => row.domain), href: "/domains", urgent: true },
    { key: "applications", count: applicationCount, examples: applicationRows.map((row) => row.company), href: "/partner-applications", urgent: false },
    { key: "trials", count: trialCount, examples: names(trialRows), href: "/trials", urgent: false },
    { key: "renewals", count: renewalCount, examples: names(renewalRows), href: "/billing", urgent: false },
    { key: "migrations", count: migrationCount, examples: names(migrationRows), href: "/number-migrations", urgent: false },
  ];
  return { generatedAt: now.toISOString(), items: items.filter((item) => item.count > 0) };
}
