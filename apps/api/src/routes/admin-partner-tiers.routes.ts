// ============================================================================
// Super Admin → Partner tiers: edit the partner programme catalogue, assign a
// tier to a partner, and set each plan's partner level (BASIC or FULL).
// Changes affect what partners are charged, so they need finance permission
// and are audited.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { assignPartnerTier, listPartnerTiers, setTierFeePaidUntil, updatePartnerTier } from "../services/partnerProgram.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
const finance = requirePlatformCapability(PlatformCapabilities.FINANCE_MUTATE);

const paise = z.number().int().min(0).max(1_000_000_000);
const tierSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  feePaise: paise.optional(),
  termMonths: z.number().int().min(1).max(60).optional(),
  whiteLabel: z.boolean().optional(),
  basicPricePaise: paise.optional(),
  fullPricePaise: paise.optional(),
  freeAccounts: z.number().int().min(0).max(1000).optional(),
  includedFullAccounts: z.number().int().min(0).max(1000).optional(),
  accountBundlesEnabled: z.boolean().optional(),
  unpaidActivationEnabled: z.boolean().optional(),
  activationGraceDays: z.number().int().min(1).max(60).optional(),
  maxTrials: z.number().int().min(0).max(1000).optional(),
  trialDays: z.number().int().min(1).max(60).optional(),
  referralPercent: z.number().int().min(0).max(90).optional(),
  referralMonths: z.number().int().min(1).max(60).optional(),
  volumeDiscounts: z.array(z.object({ minPaidCustomers: z.number().int().min(1), percent: z.number().int().min(1).max(90) })).max(10).optional(),
  conditions: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
}).strict();

router.get("/", async (_req, res: Response, next: NextFunction) => {
  try {
    const [tiers, partners, plans] = await Promise.all([
      listPartnerTiers(),
      prisma.tenant.findMany({
        where: { type: "WHITE_LABEL" }, orderBy: { name: "asc" }, take: 500,
        select: { id: true, name: true, status: true, partnerTierId: true, partnerTierSince: true, partnerTierPaidUntil: true },
      }),
      prisma.plan.findMany({ orderBy: { priceInPaisa: "asc" }, select: { id: true, name: true, displayName: true, billingCycle: true, partnerLevel: true, partnerYearlyPricePaise: true } }),
    ]);
    res.json({ success: true, data: { tiers, partners, plans } });
  } catch (err) {
    next(err);
  }
});

router.patch("/tiers/:id", finance, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = tierSchema.parse(req.body);
    const tier = await prisma.$transaction(async tx => {
      const before = await tx.partnerTier.findUnique({ where: { id: req.params.id } });
      const updated = await updatePartnerTier(req.params.id, body, tx);
      await logAudit({ tenantId: null, userId: req.userId!, action: "UPDATE", resource: "PartnerTier", resourceId: updated.id, oldValues: before, newValues: updated, ...extractRequestMeta(req) }, tx);
      return updated;
    });
    res.json({ success: true, data: tier });
  } catch (err) {
    next(err);
  }
});

const bundleSchema = z.object({
  name: z.string().trim().min(1).max(80), level: z.enum(["BASIC", "FULL"]),
  quantity: z.number().int().min(1).max(1_000_000), pricePaise: paise.min(1), isActive: z.boolean().optional(),
}).strict();

router.post("/tiers/:tierId/bundles", finance, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = bundleSchema.parse(req.body);
    const bundle = await prisma.$transaction(async tx => {
      if (!await tx.partnerTier.findUnique({ where: { id: req.params.tierId }, select: { id: true } })) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tier not found.");
      const created = await tx.partnerAccountBundle.create({ data: { ...body, isActive: body.isActive ?? false, tierId: req.params.tierId } });
      await logAudit({ tenantId: null, userId: req.userId!, action: "CREATE", resource: "PartnerAccountBundle", resourceId: created.id, newValues: created, ...extractRequestMeta(req) }, tx);
      return created;
    });
    res.status(201).json({ success: true, data: bundle });
  } catch (error) { next(error); }
});

router.patch("/tiers/:tierId/bundles/:bundleId", finance, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = bundleSchema.partial().parse(req.body);
    const bundle = await prisma.$transaction(async tx => {
      const before = await tx.partnerAccountBundle.findFirst({ where: { id: req.params.bundleId, tierId: req.params.tierId } });
      if (!before) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Bundle not found.");
      const updated = await tx.partnerAccountBundle.update({ where: { id: before.id }, data: body });
      await logAudit({ tenantId: null, userId: req.userId!, action: "UPDATE", resource: "PartnerAccountBundle", resourceId: updated.id, oldValues: before, newValues: updated, ...extractRequestMeta(req) }, tx);
      return updated;
    });
    res.json({ success: true, data: bundle });
  } catch (error) { next(error); }
});

router.put("/partners/:partnerId/tier", finance, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { tierId } = z.object({ tierId: z.string().min(1).max(40).nullable() }).parse(req.body);
    const updated = await assignPartnerTier(req.params.partnerId, tierId);
    await logAudit({ tenantId: updated.id, userId: req.userId!, action: "UPDATE", resource: "PartnerTierAssignment", resourceId: updated.id, newValues: updated, ...extractRequestMeta(req) });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// Record a tier fee paid outside the wallet (bank transfer) or waived. The
// date means the end of that day in India, where partners are billed.
router.put("/partners/:partnerId/tier-fee", finance, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { paidUntil } = z.object({ paidUntil: z.string().date().nullable() }).strict().parse(req.body);
    const result = await setTierFeePaidUntil(req.params.partnerId, paidUntil ? new Date(`${paidUntil}T23:59:59.999+05:30`) : null);
    await logAudit({
      tenantId: req.params.partnerId, userId: req.userId!, action: "UPDATE", resource: "PartnerTierFee", resourceId: req.params.partnerId,
      oldValues: { paidUntil: result.before }, newValues: { paidUntil: result.paidUntil, source: "super_admin" }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { paidUntil: result.paidUntil } });
  } catch (err) {
    next(err);
  }
});

router.put("/plans/:planId/partner-level", finance, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = z.object({
      partnerLevel: z.enum(["BASIC", "FULL"]).optional(),
      partnerYearlyPricePaise: paise.min(100).nullable().optional(),
    }).strict().refine(value => Object.keys(value).length > 0, "Choose what to change.").parse(req.body);
    const select = { id: true, partnerLevel: true, partnerYearlyPricePaise: true } as const;
    const plan = await prisma.plan.findUnique({ where: { id: req.params.planId }, select });
    if (!plan) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");
    const updated = await prisma.plan.update({ where: { id: plan.id }, data, select });
    await logAudit({ tenantId: null, userId: req.userId!, action: "UPDATE", resource: "PlanPartnerLevel", resourceId: plan.id, oldValues: plan, newValues: updated, ...extractRequestMeta(req) });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
