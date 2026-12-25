import { createHash } from "node:crypto";
import { Prisma, type Plan } from "@nexaflow/db";
import {
  CUSTOMER_ANNUAL_CATALOG_REVISION, SEAT_REVISION,
  CUSTOMER_ANNUAL_PRICE_REVISION,
  type AnnualCustomerPlanName,
} from "./customerCatalogRevision";
import { lockCustomerPlanCatalog } from "./customerPlanLock.service";

const names = Object.keys(CUSTOMER_ANNUAL_PRICE_REVISION) as AnnualCustomerPlanName[];
const reservedIds = new Set<string>(names.map(name => CUSTOMER_ANNUAL_PRICE_REVISION[name].id));
const numberLimits = { SOLO: 1, GROWTH: 5, PRO: 10 } as const;
const displayNames = { SOLO: "Solo", GROWTH: "Growth", PRO: "Pro" } as const;

const referenceCounts = {
  subscriptions: true, planCheckouts: true, partnerRetailPrices: true, partnerRetailCheckouts: true,
} as const;
type CatalogRow = Plan & { _count: { subscriptions: number; planCheckouts: number; partnerRetailPrices: number; partnerRetailCheckouts: number } };

function commercialTerms(plan: Plan) {
  return {
    name: plan.name, displayName: plan.displayName, description: plan.description,
    priceInPaisa: plan.priceInPaisa, billingCycle: plan.billingCycle,
    messageQuota: plan.messageQuota, contactLimit: plan.contactLimit, agentLimit: plan.agentLimit,
    aiCreditsPerMonth: plan.aiCreditsPerMonth, campaignLimit: plan.campaignLimit,
    connectedNumberLimit: plan.connectedNumberLimit, entitlements: plan.entitlements,
    chatbotEnabled: plan.chatbotEnabled, adsIntegrationEnabled: plan.adsIntegrationEnabled,
    creativeStudioEnabled: plan.creativeStudioEnabled, apiAccessEnabled: plan.apiAccessEnabled,
    partnerLevel: plan.partnerLevel, partnerYearlyPricePaise: plan.partnerYearlyPricePaise,
  };
}

function snapshot(plan: Plan) {
  return { id: plan.id, ...commercialTerms(plan), updatedAt: plan.updatedAt.toISOString() };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}

function json(value: unknown) { return JSON.stringify(canonical(value)); }

function validateSource(source: CatalogRow, name: AnnualCustomerPlanName) {
  const revision = CUSTOMER_ANNUAL_PRICE_REVISION[name];
  if (source.name !== name || source.displayName !== displayNames[name] || source.billingCycle !== "annual" ||
      source.connectedNumberLimit !== numberLimits[name] ||
      (source.priceInPaisa !== revision.previousPriceInPaisa && source.priceInPaisa !== revision.priceInPaisa)) {
    throw new Error(`${displayNames[name]} has unrecognized catalog terms. Review the exact row before repricing.`);
  }
}

/** Read-only proposal. Reference counts are observations, not permission to rewrite old rows. */
export async function inspectCustomerAnnualReprice(tx: Pick<Prisma.TransactionClient, "plan">) {
  const rows = await tx.plan.findMany({
    where: { OR: [{ name: { in: ["STARTER", ...names] } }, { id: { in: [...reservedIds] } }] },
    include: { _count: { select: referenceCounts } }, orderBy: { id: "asc" },
  });
  if (rows.some(row => row.id === SEAT_REVISION.PRO)) throw new Error("Seat catalog already published. No legacy repricing allowed.");
  const freeRows = rows.filter(row => row.name === "STARTER" && row.priceInPaisa === 0);
  if (freeRows.length !== 1) throw new Error("Review the exact Free Forever catalog row before repricing.");
  const free = freeRows[0];
  const targets = rows.filter(row => reservedIds.has(row.id));
  if (targets.length && targets.length !== names.length) throw new Error("The reserved customer catalog revision is incomplete. Review it before continuing.");
  const changes = names.map(name => {
    const sources = rows.filter(row => row.name === name && row.billingCycle === "annual" && !reservedIds.has(row.id));
    if (sources.length !== 1) throw new Error(`${displayNames[name]} has missing or ambiguous source rows. Review them before repricing.`);
    const source = sources[0];
    validateSource(source, name);
    const revision = CUSTOMER_ANNUAL_PRICE_REVISION[name];
    const proposed = { id: revision.id, ...commercialTerms(source), priceInPaisa: revision.priceInPaisa };
    const target = rows.find(row => row.id === revision.id);
    if (target && json({ id: target.id, ...commercialTerms(target) }) !== json(proposed)) {
      throw new Error(`${displayNames[name]} reserved revision has different terms. Review it before continuing.`);
    }
    return { source: snapshot(source), sourceReferences: source._count, proposed };
  });
  const alreadyCurrent = !targets.length && changes.every(change => change.source.priceInPaisa === change.proposed.priceInPaisa);
  const status = targets.length ? "already_published" as const : alreadyCurrent ? "already_current" as const : "ready" as const;
  const guardedInput = { revision: CUSTOMER_ANNUAL_CATALOG_REVISION, status, free: snapshot(free), changes: changes.map(({ source, proposed }) => ({ source, proposed })) };
  return {
    ...guardedInput,
    changes,
    proposalSha256: createHash("sha256").update(json(guardedInput)).digest("hex"),
    preserved: ["Free plan", "source Plan rows", "subscriptions and current paid terms", "invoices", "existing checkout snapshots", "partner-owned retail offers"],
  };
}

/** Caller must use a Serializable transaction. Writes only three new Plan rows and their audit entries. */
export async function applyCustomerAnnualReprice(tx: Prisma.TransactionClient, userId: string, expectedProposalSha256: string) {
  await lockCustomerPlanCatalog(tx);
  // Existing commercial rows cannot change between the guarded read and publication.
  await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Plan" WHERE "name" IN ('STARTER', 'SOLO', 'GROWTH', 'PRO') ORDER BY "id" FOR SHARE`;
  const proposal = await inspectCustomerAnnualReprice(tx);
  if (proposal.status !== "ready") return { status: proposal.status, proposalSha256: proposal.proposalSha256, createdPlanIds: [] as string[] };
  if (proposal.proposalSha256 !== expectedProposalSha256) {
    throw new Error("The exact customer catalog proposal changed. Generate and review a fresh dry run before applying.");
  }
  const createdPlanIds: string[] = [];
  for (const change of proposal.changes) {
    const data = {
      ...change.proposed,
      entitlements: change.proposed.entitlements === null ? Prisma.DbNull : change.proposed.entitlements as Prisma.InputJsonValue,
    } satisfies Prisma.PlanCreateInput;
    const created = await tx.plan.create({ data, select: { id: true } });
    createdPlanIds.push(created.id);
    await tx.auditLog.create({ data: {
      userId, action: "CREATE", resource: "Plan", resourceId: created.id,
      oldValues: JSON.stringify({ preservedSource: change.source }),
      newValues: JSON.stringify({ revision: proposal.revision, proposalSha256: proposal.proposalSha256, plan: change.proposed }),
      userAgent: "customer-annual-catalog-publisher",
    } });
  }
  return { status: "published" as const, proposalSha256: proposal.proposalSha256, createdPlanIds };
}
