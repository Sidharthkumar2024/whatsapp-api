import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { logAudit } from "./audit.service";
import { assertPartnerFirstTermPaid, firstTermPaymentRequired, firstTermPaymentSelect } from "./partnerFirstTerm.service";
import { publicPlan, type PublicPlan } from "./planCatalog.service";
import { selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";

/** Retail prices are partner-owned offers; Plan still owns entitlements and direct prices. */
export const partnerRetailPriceInput = z.object({
  displayName: z.string()
    .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u.test(value), "Use a single-line customer plan name.")
    .transform((value) => value.trim().replace(/\p{Zs}+/gu, " "))
    .pipe(z.string().max(80))
    .transform((value) => value || null)
    .nullable()
    .optional(),
  priceInPaisa: z.number().int().min(0).max(1_000_000_000),
  currency: z.literal("INR"),
  isActive: z.boolean(),
  expectedUpdatedAt: z.string().datetime().nullable(),
}).strict();

type PricingDb = Pick<Prisma.TransactionClient, "tenant" | "plan" | "partnerRetailPrice">;
type RetailInput = z.infer<typeof partnerRetailPriceInput>;
export type EffectiveRetailPlan = PublicPlan & {
  catalogSource: "DIRECT" | "PARTNER";
  currency: "INR";
  retailPriceId: string | null;
  retailPriceUpdatedAt: Date | null;
};

const partnerSelect = {
  id: true, name: true, type: true, status: true, ...firstTermPaymentSelect,
  partnerTier: { select: { code: true, whiteLabel: true, isActive: true } },
} satisfies Prisma.TenantSelect;

function supportedCycle(cycle: string) {
  return ["monthly", "annual", "yearly"].includes(cycle.trim().toLowerCase());
}

async function requireRetailPartner(partnerTenantId: string, db: PricingDb) {
  const partner = await db.tenant.findUnique({ where: { id: partnerTenantId }, select: partnerSelect });
  if (!partner || partner.type !== "WHITE_LABEL" || partner.status !== "ACTIVE" ||
      !partner.partnerTier?.whiteLabel || !partner.partnerTier.isActive) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active white-label partner plan is required to configure customer prices.");
  }
  assertPartnerFirstTermPaid(partner);
  return partner;
}

export async function listPartnerRetailPrices(partnerTenantId: string, db: PricingDb = prisma) {
  const partner = await requireRetailPartner(partnerTenantId, db);
  const [plans, prices] = await Promise.all([
    db.plan.findMany({ orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }] }),
    db.partnerRetailPrice.findMany({ where: { partnerTenantId }, orderBy: { createdAt: "asc" } }),
  ]);
  const byPlan = new Map(prices.map((price) => [price.planId, price]));
  return {
    partnerName: partner.name,
    currency: "INR" as const,
    plans: plans.filter((plan) => supportedCycle(plan.billingCycle)).map((plan) => ({
      ...publicPlan(plan)!,
      retailPrice: byPlan.get(plan.id) ?? null,
    })),
  };
}

/** Config writes never mutate Plan, Subscription, Invoice or an already-created checkout. */
export async function savePartnerRetailPrice(input: RetailInput & {
  partnerTenantId: string; planId: string; updatedByUserId: string;
  ipAddress?: string; userAgent?: string;
}) {
  const parsed = partnerRetailPriceInput.parse({
    displayName: input.displayName,
    priceInPaisa: input.priceInPaisa, currency: input.currency, isActive: input.isActive,
    expectedUpdatedAt: input.expectedUpdatedAt,
  });
  try {
    return await prisma.$transaction(async (tx) => {
      await requireRetailPartner(input.partnerTenantId, tx);
      const plan = await tx.plan.findUnique({ where: { id: input.planId }, select: { id: true, billingCycle: true } });
      if (!plan) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");
      if (!supportedCycle(plan.billingCycle)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Retail prices support monthly and yearly customer plans.");
      const key = { partnerTenantId: input.partnerTenantId, planId: plan.id };
      const before = await tx.partnerRetailPrice.findUnique({ where: { partnerTenantId_planId: key } });
      if (before && before.priceInPaisa === parsed.priceInPaisa && before.currency === parsed.currency &&
          before.isActive === parsed.isActive && (parsed.displayName === undefined || before.displayName === parsed.displayName)) return before;
      if ((before?.updatedAt.toISOString() ?? null) !== parsed.expectedUpdatedAt) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "This customer price changed. Reload prices before saving again.");
      }
      const data = {
        priceInPaisa: parsed.priceInPaisa, currency: parsed.currency, isActive: parsed.isActive, updatedByUserId: input.updatedByUserId,
        ...(parsed.displayName !== undefined ? { displayName: parsed.displayName } : {}),
      };
      const saved = await tx.partnerRetailPrice.upsert({
        where: { partnerTenantId_planId: key }, create: { ...key, ...data }, update: data,
      });
      await logAudit({
        tenantId: input.partnerTenantId, userId: input.updatedByUserId,
        action: before ? "UPDATE" : "CREATE", resource: "PartnerRetailPrice", resourceId: saved.id,
        oldValues: before, newValues: saved, ipAddress: input.ipAddress, userAgent: input.userAgent,
      }, tx);
      return saved;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Customer prices changed concurrently. Reload and try again.");
    }
    throw error;
  }
}

export async function resolveCustomerPlanCatalog(tenantId: string, db: PricingDb = prisma): Promise<{
  source: "DIRECT" | "PARTNER"; partnerTenantId: string | null; plans: EffectiveRetailPlan[];
  partnerCatalogMode?: "RESELLER";
}> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId }, select: { id: true, type: true, status: true, parentTenantId: true },
  });
  if (!tenant) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer workspace not found.");
  if (!["DIRECT", "BUSINESS"].includes(tenant.type)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "A customer workspace is required.");
  if (!tenant.parentTenantId) {
    const plans = await db.plan.findMany({ orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }] });
    return { source: "DIRECT", partnerTenantId: null, plans: selectCurrentCustomerCatalogPlans(plans).map((plan) => ({
      ...publicPlan(plan)!, catalogSource: "DIRECT", currency: "INR", retailPriceId: null, retailPriceUpdatedAt: null,
    })) };
  }
  const partnerTenantId = tenant.parentTenantId;
  const partner = await db.tenant.findUnique({ where: { id: partnerTenantId }, select: partnerSelect });
  if (tenant.status !== "ACTIVE" || !partner || partner.type !== "WHITE_LABEL" || partner.status !== "ACTIVE" ||
      !partner.partnerTier?.isActive || firstTermPaymentRequired(partner)) {
    return { source: "PARTNER", partnerTenantId, plans: [] };
  }
  if (tenant.type === "BUSINESS" && partner.partnerTier.code === "RESELLER" && !partner.partnerTier.whiteLabel) {
    const plans = await db.plan.findMany({ orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }, { id: "asc" }] });
    return {
      source: "PARTNER", partnerTenantId, partnerCatalogMode: "RESELLER",
      plans: selectCurrentCustomerCatalogPlans(plans).filter((plan) => supportedCycle(plan.billingCycle)).map((plan) => ({
        ...publicPlan(plan)!, catalogSource: "PARTNER", currency: "INR", retailPriceId: null, retailPriceUpdatedAt: null,
      })),
    };
  }
  if (!partner.partnerTier.whiteLabel) return { source: "PARTNER", partnerTenantId, plans: [] };
  const prices = await db.partnerRetailPrice.findMany({
    where: { partnerTenantId, isActive: true, currency: "INR" },
    include: { plan: true }, orderBy: [{ priceInPaisa: "asc" }, { planId: "asc" }],
  });
  return { source: "PARTNER", partnerTenantId, plans: prices
    .filter((price) => supportedCycle(price.plan.billingCycle))
    .map((price) => {
      const plan = publicPlan(price.plan)!;
      return {
        ...plan, displayName: price.displayName ?? plan.displayName, catalogSource: "PARTNER", currency: "INR",
        features: plan.features.filter((feature) => feature !== "Nexa Flow branding"),
        priceInPaisa: price.priceInPaisa, retailPriceId: price.id, retailPriceUpdatedAt: price.updatedAt,
      };
    }) };
}

/** Checkout must call this with its transaction and snapshot the returned offer. */
export async function resolvePartnerRetailOfferForCustomer(tenantId: string, planId: string, db: PricingDb = prisma) {
  const catalog = await resolveCustomerPlanCatalog(tenantId, db);
  const plan = catalog.source === "PARTNER" ? catalog.plans.find((offer) => offer.id === planId) : null;
  if (!plan || !plan.retailPriceId) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This customer plan is not published by your partner.");
  return { partnerTenantId: catalog.partnerTenantId!, ...plan };
}
