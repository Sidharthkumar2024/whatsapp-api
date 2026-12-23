import { prisma, Prisma } from "@nexaflow/db";
import { inspectCustomerAnnualReprice, applyCustomerAnnualReprice } from "../services/customerAnnualReprice.service";
import { verifyCustomerCatalogSelector } from "../services/customerCatalogCompatibility";
import { getApiUrl } from "../services/platformSettings.service";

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
      return inspectCustomerAnnualReprice(tx);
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
        return applyCustomerAnnualReprice(tx, owner.id, args[2]);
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
