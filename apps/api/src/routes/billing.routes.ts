import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, prismaRead } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  Permissions,
  PlanName,
  SubscriptionStatus,
  UserRole,
} from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { publicPlan, type PlanCatalogRecord } from "../services/planCatalog.service";
import { resolveCustomerPlanCatalog, resolvePartnerRetailOfferForCustomer } from "../services/partnerRetailPricing.service";
import { TEMPLATE_DELIVERY_FEE_IN_PAISA, templateDeliveryFeeEnabled } from "../services/templateDeliveryFee.service";
import { getWhatsAppNumberUsage } from "../services/whatsappNumberEntitlement.service";
import {
  availableCustomerPlanCheckoutGateways,
  availableCustomerPlanCheckouts,
  customerPlanCheckoutGateways,
  beginCustomerPlanCheckout,
  getCustomerPlanCheckout,
  getOpenCustomerPlanCheckout,
} from "../services/customerPlanCheckout.service";
import { getCustomerPlanCheckoutTax } from "../services/customerPlanCheckoutTax.service";
import customerBlueTickRouter from "./customer-blue-tick.routes";
import { cancelCustomerPlanDowngrade, getCustomerPlanDowngrade, scheduleCustomerPlanDowngrade } from "../services/customerPlanDowngrade.service";
import { readUpgradeFunding } from "../services/customerPlanUpgrade.service";
import { selectCurrentCustomerCatalogPlans } from "../services/customerCatalogRevision";

const router = Router();

const planRequestSchema = z
  .object({
    planId: z.string().cuid().optional(),
    planName: z.string().trim().min(1).max(80).optional(),
  })
  .refine((value) => value.planId || value.planName, {
    message: "planId or planName is required.",
  });

function normalizePlanName(value: string | undefined): PlanName | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase();
  return Object.values(PlanName).includes(normalized as PlanName)
    ? (normalized as PlanName)
    : null;
}

async function findRequestedPlan(input: { planId?: string; planName?: string }, directCatalog: boolean) {
  const requestedEnum = normalizePlanName(input.planName);
  if (directCatalog) {
    const plans = selectCurrentCustomerCatalogPlans(await prisma.plan.findMany({
      orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }, { id: "asc" }],
    }));
    if (input.planId) return plans.find(plan => plan.id === input.planId) ?? null;
    return plans.find(plan => plan.name === requestedEnum || plan.displayName.toLowerCase() === input.planName?.toLowerCase()) ?? null;
  }
  return prisma.plan.findFirst({
    where: {
      OR: [
        ...(input.planId ? [{ id: input.planId }] : []),
        ...(requestedEnum ? [{ name: requestedEnum }] : []),
        ...(input.planName
          ? [
              {
                displayName: {
                  equals: input.planName,
                  mode: "insensitive" as const,
                },
              },
            ]
          : []),
      ],
    },
  });
}

router.use(requireAuth, requireTenantScope, requirePermission(Permissions.BILLING_VIEW));

const checkoutRequest = z.object({
  planId: z.string().cuid(), expectedAmountInPaisa: z.number().int().positive().max(2_147_483_647),
  idempotencyKey: z.string().uuid(), gateway: z.enum(customerPlanCheckoutGateways).optional(),
}).strict();

function canCheckOut(req: RequestWithAuth) {
  return req.userRole === UserRole.BUSINESS_ADMIN && !req.impersonating;
}

function requirePlanCheckoutAccess(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (!canCheckOut(req)) return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "A business administrator must manage plan checkout."));
  next();
}

const downgradeRequest = z.object({ planId: z.string().cuid() }).strict();

router.route("/plan-downgrade").all(requirePlanCheckoutAccess, requirePermission(Permissions.BILLING_MANAGE))
  .get(async (req: RequestWithAuth, res, next) => {
    try {
      const data = await getCustomerPlanDowngrade(req.tenantId!);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  })
  .put(async (req: RequestWithAuth, res, next) => {
    try {
      const { planId } = downgradeRequest.parse(req.body);
      const data = await scheduleCustomerPlanDowngrade(req.tenantId!, planId, { userId: req.userId!, ...extractRequestMeta(req) });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  })
  .delete(async (req: RequestWithAuth, res, next) => {
    try {
      const data = await cancelCustomerPlanDowngrade(req.tenantId!, { userId: req.userId!, ...extractRequestMeta(req) });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  });

router.post("/plan-checkouts", requirePlanCheckoutAccess, async (req: RequestWithAuth, res, next) => {
  try {
    const data = await beginCustomerPlanCheckout({ ...checkoutRequest.parse(req.body), tenantId: req.tenantId!, userId: req.userId! });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.use("/blue-tick", requirePlanCheckoutAccess, customerBlueTickRouter);

router.post("/plan-checkouts/:id/check-status", requirePlanCheckoutAccess, async (req: RequestWithAuth, res, next) => {
  try {
    const data = await getCustomerPlanCheckout(req.tenantId!, z.string().cuid().parse(req.params.id));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

// GET /api/v1/billing
// Standard resellers use platform reference rates. White-label clients see their parent's published retail offers.
router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.tenantId!;
    const feeEnabled = templateDeliveryFeeEnabled();
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const [tenant, currentSubscription, plans, feeTotals, templatesDeliveredThisMonth, connectedNumbersUsed, contacts, agents, campaigns] = await Promise.all([
      prismaRead.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          name: true,
          messageQuotaPerMonth: true,
          contactLimit: true,
          agentLimit: true,
          aiCreditsPerMonth: true,
          campaignLimit: true,
          type: true,
          parentTenantId: true,
          status: true,
        },
      }),
      prismaRead.subscription.findFirst({
        where: { tenantId, status: SubscriptionStatus.ACTIVE },
        orderBy: { updatedAt: "desc" },
        include: { plan: true },
      }),
      prismaRead.plan.findMany({
        orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }],
      }),
      prismaRead.$transaction([
        prismaRead.templateDeliveryFee.aggregate({
          where: { tenantId, deliveredAt: { not: null } },
          _count: { _all: true },
          _sum: { amountInPaisa: true },
        }),
        prismaRead.templateDeliveryFee.aggregate({
          where: { tenantId, deliveredAt: { not: null }, settledAt: { not: null } },
          _sum: { amountInPaisa: true },
        }),
      ], { isolationLevel: "RepeatableRead" }),
      prismaRead.message.count({
        where: {
          conversation: { tenantId, channel: "WHATSAPP" },
          direction: "OUTBOUND",
          templateId: { not: null },
          deliveredAt: { gte: monthStart, lt: nextMonthStart },
        },
      }),
      getWhatsAppNumberUsage(prismaRead, tenantId),
      // Counted the same way the limits are enforced (quota + seat services).
      prismaRead.contact.count({ where: { tenantId } }),
      prismaRead.user.count({ where: { tenantId, role: "AGENT", status: { in: ["ACTIVE", "PENDING_EMAIL_VERIFICATION"] } } }),
      prismaRead.campaign.count({ where: { tenantId } }),
    ]);

    if (!tenant) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
    }
    const directPlans = tenant.parentTenantId ? [] : selectCurrentCustomerCatalogPlans(plans);
    const catalog = tenant.parentTenantId
      ? await resolveCustomerPlanCatalog(tenantId, prismaRead)
      : { source: "DIRECT" as const, plans: directPlans.map(publicPlan).filter(Boolean) };
    const previousSubscription = currentSubscription ? null : await prismaRead.subscription.findFirst({
      where: { tenantId, status: { not: SubscriptionStatus.ACTIVE } },
      orderBy: [{ currentPeriodEnd: "desc" }, { updatedAt: "desc" }],
      include: { plan: true },
    });
    const displayedSubscription = currentSubscription ?? previousSubscription;
    const resellerCatalog = "partnerCatalogMode" in catalog && catalog.partnerCatalogMode === "RESELLER";
    const paidOffer = displayedSubscription && tenant.parentTenantId && catalog.source === "PARTNER" && !resellerCatalog
      ? await prismaRead.partnerRetailCheckout.findFirst({
        where: {
          tenantId, partnerTenantId: tenant.parentTenantId, subscriptionId: displayedSubscription.id,
          planId: displayedSubscription.plan.id, status: "PAID", planDisplayName: { not: null },
        },
        orderBy: [{ paidAt: "desc" }, { id: "desc" }],
        select: { planDisplayName: true },
      })
      : null;
    const subscriptionPlan = (plan: PlanCatalogRecord) => {
      const base = publicPlan(plan);
      if (!base || catalog.source === "DIRECT") return base;
      const offer = catalog.plans.find(entry => entry?.id === plan.id);
      const name = paidOffer?.planDisplayName || offer?.displayName || base.displayName;
      const features = offer?.features ?? (paidOffer ? base.features.filter(feature => feature !== "Nexadly branding") : base.features);
      return { ...base, displayName: name, features };
    };
    const checkoutAccess = canCheckOut(req) && catalog.source === "DIRECT";
    const checkoutTaxBps = checkoutAccess ? (await getCustomerPlanCheckoutTax()).taxBps : null;
    const planCheckoutGateways = checkoutAccess ? await availableCustomerPlanCheckoutGateways(tenant, checkoutTaxBps) : [];
    const upgradeFunding = planCheckoutGateways.length
      ? await readUpgradeFunding(prismaRead, tenantId, currentSubscription, now)
      : null;

    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      success: true,
      data: {
        tenant,
        catalogSource: catalog.source,
        ...(resellerCatalog && { partnerCatalogMode: "RESELLER" }),
        templatesDeliveredThisMonth,
        connectedNumbersUsed,
        usage: { contacts, agents, campaigns },
        templateDeliveryFees: {
          enabled: feeEnabled,
          feeInPaisa: TEMPLATE_DELIVERY_FEE_IN_PAISA,
          deliveredCount: feeTotals[0]._count._all,
          assessedInPaisa: feeTotals[0]._sum.amountInPaisa ?? 0,
          settledInPaisa: feeTotals[1]._sum.amountInPaisa ?? 0,
        },
        currentSubscription: currentSubscription
          ? {
              id: currentSubscription.id,
              status: currentSubscription.status,
              currentPeriodStart: currentSubscription.currentPeriodStart,
              currentPeriodEnd: currentSubscription.currentPeriodEnd,
              plan: subscriptionPlan(currentSubscription.plan),
            }
          : null,
        previousSubscription: previousSubscription ? {
          id: previousSubscription.id,
          status: previousSubscription.status,
          currentPeriodEnd: previousSubscription.currentPeriodEnd,
          plan: subscriptionPlan(previousSubscription.plan),
        } : null,
        plans: catalog.plans,
        planCheckoutGateways,
        planCheckoutOffers: availableCustomerPlanCheckouts(tenant, directPlans, currentSubscription, checkoutTaxBps, now, planCheckoutGateways, upgradeFunding),
        pendingPlanCheckout: checkoutAccess ? await getOpenCustomerPlanCheckout(tenantId) : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/billing/plan-change-requests
// Captures an upgrade/change request for SuperAdmin review. It deliberately
// does not mutate subscriptions or wallet/payment state.
router.post(
  "/plan-change-requests",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = planRequestSchema.parse(req.body);
      const tenantId = req.tenantId!;
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { parentTenantId: true } });
      if (!tenant) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
      const requestedPlan = await findRequestedPlan(body, !tenant.parentTenantId);
      if (!requestedPlan) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Requested plan not found.");
      }
      const retailOffer = tenant.parentTenantId
        ? await resolvePartnerRetailOfferForCustomer(tenantId, requestedPlan.id)
        : null;
      const requestedDisplayName = retailOffer?.displayName ?? requestedPlan.displayName;

      const currentSubscription = await prisma.subscription.findFirst({
        where: { tenantId, status: SubscriptionStatus.ACTIVE },
        orderBy: { updatedAt: "desc" },
        include: { plan: true },
      });

      const alreadyActive = currentSubscription?.planId === requestedPlan.id;
      if (!alreadyActive) {
        await logAudit({
          tenantId,
          userId: req.userId!,
          action: "BILLING_PLAN_REQUEST",
          resource: "Subscription",
          resourceId: currentSubscription?.id ?? tenantId,
          oldValues: currentSubscription
            ? {
                planId: currentSubscription.planId,
                planName: currentSubscription.plan.name,
                displayName: currentSubscription.plan.displayName,
              }
            : null,
          newValues: {
            requestedPlanId: requestedPlan.id,
            requestedPlanName: requestedPlan.name,
            requestedDisplayName,
            priceInPaisa: retailOffer?.priceInPaisa ?? requestedPlan.priceInPaisa,
            billingCycle: requestedPlan.billingCycle,
            ...(retailOffer ? { catalogSource: "PARTNER", partnerTenantId: retailOffer.partnerTenantId, retailPriceId: retailOffer.retailPriceId, retailPriceUpdatedAt: retailOffer.retailPriceUpdatedAt } : {}),
          },
          ...extractRequestMeta(req),
        });
      }

      res.json({
        success: true,
        data: {
          status: alreadyActive ? "already_active" : "requested",
          requestedPlan: retailOffer ?? publicPlan(requestedPlan),
          currentSubscription: currentSubscription
            ? {
                id: currentSubscription.id,
                status: currentSubscription.status,
                currentPeriodEnd: currentSubscription.currentPeriodEnd,
                plan: publicPlan(currentSubscription.plan),
              }
            : null,
          message: alreadyActive
            ? `${requestedDisplayName} is already active for this tenant.`
            : retailOffer ? `Plan change requested for ${requestedDisplayName}. Contact your partner to review this change.`
            : `Plan change requested for ${requestedDisplayName}. The platform admin can activate it from Billing.`,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
