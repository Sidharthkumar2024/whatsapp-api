import { createHash } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { CYCLE_PRICES, CYCLE_TERMS, LIFETIME_OFFER, cyclePlanId } from "../services/customerCycleCatalog";
import { selectCurrentCustomerCatalogPlans } from "../services/customerCatalogRevision";
import { lockCustomerPlanCatalog } from "../services/customerPlanLock.service";
import { verifyCustomerCatalogSelector } from "../services/customerCatalogCompatibility";
import { getApiUrl } from "../services/platformSettings.service";
import { PARTNER_TIER_TERMS } from "../services/partnerTierCatalog";

type PlanName = keyof typeof CYCLE_TERMS;
type TierChange = { code: string; id: string | null; before: Record<string, unknown> | null; data: Record<string, unknown> };

/** New plan rows for every size and billing period. Published rows are never edited, so current customers keep their terms. */
function planRows(plans: Prisma.PlanGetPayload<object>[]) {
  const current = selectCurrentCustomerCatalogPlans(plans);
  return (Object.keys(CYCLE_TERMS) as PlanName[]).flatMap(name => {
    // Channel and connector rules set by Super Admin carry over from the plan on sale today.
    const source = current.find(p => p.name === name);
    const periods = Object.entries(CYCLE_PRICES[name]).map(([billingCycle, priceInPaisa]) => ({
      id: cyclePlanId(name, billingCycle), billingCycle: billingCycle as string, priceInPaisa: priceInPaisa as number, displayName: CYCLE_TERMS[name].displayName as string,
    }));
    if (name === LIFETIME_OFFER.name) {
      const { id, billingCycle, priceInPaisa, displayName } = LIFETIME_OFFER;
      periods.push({ id, billingCycle, priceInPaisa, displayName });
    }
    return periods.map(period => ({
      ...CYCLE_TERMS[name],
      ...period, name, description: null,
      messageQuota: source?.messageQuota ?? 1_000_000,
      aiCreditsPerMonth: source?.aiCreditsPerMonth ?? 0,
      entitlements: source?.entitlements ?? null,
      chatbotEnabled: true, adsIntegrationEnabled: true, creativeStudioEnabled: true, apiAccessEnabled: true,
    }));
  });
}

async function publish(tx: Prisma.TransactionClient, apply?: { userId: string; expected: string }) {
  if (apply) await lockCustomerPlanCatalog(tx);
  const plans = await tx.plan.findMany({ orderBy: { id: "asc" } });
  const existing = (id: string) => plans.find(p => p.id === id);
  let rows = planRows(plans);
  for (const row of rows) {
    const p = existing(row.id);
    if (p && (p.name !== row.name || p.billingCycle !== row.billingCycle || p.priceInPaisa !== row.priceInPaisa))
      throw new Error("Published cycle prices differ.");
  }
  rows = rows.filter(row => !existing(row.id));
  selectCurrentCustomerCatalogPlans([...plans, ...rows]);

  const tiers = await tx.partnerTier.findMany({ orderBy: { code: "asc" } });
  const tierChanges = PARTNER_TIER_TERMS.flatMap<TierChange>(({ code, create, previous, next }) => {
    const tier = tiers.find(t => t.code === code);
    if (!tier) return [{ code, id: null, before: null, data: { ...create, ...next } }];
    const now = Object.fromEntries(Object.keys(next).map(key => [key, tier[key as keyof typeof tier]]));
    if (JSON.stringify(now) === JSON.stringify(next)) return [];
    // Terms edited by Super Admin are left alone.
    if (JSON.stringify(now) !== JSON.stringify(previous)) throw new Error(`${tier.name} has customized terms. Review it in Partner tiers first.`);
    return [{ code, id: tier.id, before: now, data: next }];
  });
  if (!rows.length && !tierChanges.length) return { status: "already published" };

  const hash = createHash("sha256").update(JSON.stringify({ rows, tierChanges })).digest("hex");
  if (apply) {
    if (hash !== apply.expected) throw new Error("The proposal changed. Run a fresh dry run.");
    const audit = (action: "CREATE" | "UPDATE", resource: string, resourceId: string, newValues: unknown, oldValues?: unknown) =>
      tx.auditLog.create({ data: {
        userId: apply.userId, action, resource, resourceId, newValues: JSON.stringify(newValues),
        ...(oldValues ? { oldValues: JSON.stringify(oldValues) } : {}), userAgent: "customer-cycle-publisher",
      } });
    for (const row of rows) {
      await tx.plan.create({ data: { ...row, entitlements: row.entitlements === null ? Prisma.DbNull : row.entitlements as Prisma.InputJsonValue } });
      await audit("CREATE", "Plan", row.id, row);
    }
    for (const { code, id, before, data } of tierChanges) {
      const tier = id
        ? await tx.partnerTier.update({ where: { id }, data })
        : await tx.partnerTier.create({ data: { ...data, code } as unknown as Prisma.PartnerTierCreateInput });
      await audit(id ? "UPDATE" : "CREATE", "PartnerTier", tier.id, data, before);
    }
  }
  return {
    hash,
    plans: rows.map(({ name, priceInPaisa, billingCycle, agentLimit, connectedNumberLimit, contactLimit }) =>
      ({ name, billingCycle, priceInPaisa, connectedNumberLimit, agentLimit, contactLimit })),
    partnerTiers: tierChanges.map(({ code, before, data }) => ({ code, before, data })),
  };
}

/** A developer's own database may be published to without the production guards. */
function localDatabase() {
  try { return ["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL ?? "").hostname); } catch { return false; }
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.length === 0 || (args.length === 1 && args[0] === "--dry-run");
  const apply = args.length === 3 && args[0] === "--apply" && args[1] === "--expected-proposal-sha256" && /^[a-f0-9]{64}$/.test(args[2]);
  if (!dryRun && !apply) throw new Error("Use --dry-run, or --apply --expected-proposal-sha256 followed by the reviewed dry-run hash.");
  const local = process.env.NODE_ENV !== "production" && localDatabase();
  if (apply && !local && (process.env.NODE_ENV !== "production" || process.env.NEXAFLOW_SCHEMA_MODE !== "external")) {
    throw new Error("Apply the reviewed catalog from the production deployment container after deploying the catalog-aware API.");
  }
  if (dryRun) {
    const proposal = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return publish(tx);
    }, { isolationLevel: "RepeatableRead" });
    console.log(JSON.stringify({ mode: "read_only_dry_run", ...proposal }, null, 2));
    return;
  }
  if (!local) await verifyCustomerCatalogSelector(await getApiUrl());
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await prisma.$transaction(async tx => {
        const owner = await tx.user.findFirst({ where: {
          role: "SUPER_ADMIN", status: "ACTIVE", emailVerified: { not: null },
          AND: [
            { OR: [{ platformRole: "OWNER" }, { platformRole: null }] },
            { OR: [{ tenantId: null }, { tenant: { status: "ACTIVE" } }] },
          ],
        }, orderBy: { id: "asc" }, select: { id: true } });
        if (!owner) throw new Error("An active verified platform owner is required to audit catalog publication.");
        return publish(tx, { userId: owner.id, expected: args[2] });
      }, { isolationLevel: "Serializable" });
      console.log(JSON.stringify({ mode: "apply", ...result }, null, 2));
      return;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
      throw error;
    }
  }
}

void run().catch(error => {
  // Never print a raw database/provider error or connection string.
  console.error(error instanceof Prisma.PrismaClientKnownRequestError
    ? "Customer catalog publication stopped because the database changed or rejected the transaction. Review a fresh dry run."
    : error instanceof Error ? error.message : "Customer catalog publication stopped.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
