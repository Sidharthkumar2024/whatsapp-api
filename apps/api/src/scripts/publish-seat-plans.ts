import { prisma, Prisma } from "@nexaflow/db";
import { SEAT_REVISION, CUSTOMER_ANNUAL_PRICE_REVISION, selectCurrentCustomerCatalogPlans } from "../services/customerCatalogRevision";
import { createHash } from "node:crypto";
import { lockCustomerPlanCatalog } from "../services/customerPlanLock.service";
import { verifyCustomerCatalogSelector } from "../services/customerCatalogCompatibility";
import { getApiUrl } from "../services/platformSettings.service";

async function publishSeats(tx: Prisma.TransactionClient, apply?: { userId: string; expected: string }) {
  if (apply) await lockCustomerPlanCatalog(tx);
  const plans = await tx.plan.findMany({ orderBy: { id: "asc" } });
  const current = selectCurrentCustomerCatalogPlans(plans);
  const source = plans.find(p => p.id === CUSTOMER_ANNUAL_PRICE_REVISION.PRO.id);
  if (!source || source.name !== "PRO" || source.displayName !== "Pro" || source.billingCycle !== "annual" ||
      source.agentLimit !== 8 || source.priceInPaisa !== 849_900 || source.connectedNumberLimit !== 10) {
    throw new Error("Original annual Pro terms differ. Review the catalog.");
  }
  const { id, createdAt, updatedAt, ...terms } = source;
  const rows = (["PRO", "PRO_PLUS"] as const).map(name => ({
    ...terms, id: SEAT_REVISION[name], name, description: null,
    displayName: name === "PRO" ? "Pro" : "Pro Plus",
    priceInPaisa: name === "PRO" ? 849_900 : 1_500_000,
    agentLimit: name === "PRO" ? 6 : 12,
  }));
  if (current.some(p => p.id === SEAT_REVISION.PRO)) {
    for (const row of rows) {
      const plan = current.find(p => p.id === row.id);
      if (!plan || Object.entries(row).some(([key, value]) => JSON.stringify(plan[key as keyof typeof plan]) !== JSON.stringify(value))) {
        throw new Error("Published seat terms differ.");
      }
    }
    return { status: "already published" };
  }
  if (plans.some(p => p.name === "PRO_PLUS")) throw new Error("Pro Plus already exists outside this publication.");
  selectCurrentCustomerCatalogPlans([...plans, ...rows]);
  const hash = createHash("sha256").update(JSON.stringify({ source, rows })).digest("hex");
  if (apply) {
    if (hash !== apply.expected) throw new Error("Seat proposal changed. Run a fresh dry run.");
    for (const row of rows) {
      await tx.plan.create({ data: { ...row, entitlements: row.entitlements === null ? Prisma.DbNull : row.entitlements as Prisma.InputJsonValue } });
      await tx.auditLog.create({ data: {
        userId: apply.userId, action: "CREATE", resource: "Plan", resourceId: row.id,
        newValues: JSON.stringify(row), userAgent: "customer-seat-publisher",
      } });
    }
  }
  return { sourceId: id, hash, rows: rows.map(({ name, priceInPaisa, billingCycle, agentLimit, connectedNumberLimit }) =>
    ({ name, priceInPaisa, billingCycle, agentLimit, connectedNumberLimit })) };
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.length === 0 || (args.length === 1 && args[0] === "--dry-run");
  const apply = args.length === 3 && args[0] === "--apply" && args[1] === "--expected-proposal-sha256" && /^[a-f0-9]{64}$/.test(args[2]);
  if (!dryRun && !apply) throw new Error("Use --dry-run, or --apply --expected-proposal-sha256 followed by the reviewed dry-run hash.");
  if (apply && (process.env.NODE_ENV !== "production" || process.env.NEXAFLOW_SCHEMA_MODE !== "external")) {
    throw new Error("Apply the reviewed catalog from the production deployment container after deploying the catalog-aware API.");
  }
  if (dryRun) {
    const proposal = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return publishSeats(tx);
    }, { isolationLevel: "RepeatableRead" });
    console.log(JSON.stringify({ mode: "read_only_dry_run", ...proposal }, null, 2));
    return;
  }
  await verifyCustomerCatalogSelector(await getApiUrl());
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
        return publishSeats(tx, { userId: owner.id, expected: args[2] });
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
