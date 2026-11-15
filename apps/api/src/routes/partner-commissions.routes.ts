// ============================================================================
// Partner commissions (T-031).
//
//   GET   /api/v1/partner-commissions              — partner's own ledger +
//         summary (WHITE_LABEL_ADMIN); SuperAdmin passes ?partnerId=
//   PATCH /api/v1/partner-commissions/:partnerId/rate       (SuperAdmin)
//   POST  /api/v1/partner-commissions/:partnerId/mark-paid  (SuperAdmin)
//
// Money notes: rows are append-only accruals; mark-paid stamps a payout
// reference and never mutates amounts. Both mutations audit-log.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { PartnerSettlementStatus, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole, requirePartnerRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getPartnerCommissionSummary,
  listPartnerCommissions,
  listPartnersWithCommissions,
  markPartnerCommissionsPaid,
} from "../services/partnerCommission.service";
import {
  approvePartnerSettlement,
  cancelPartnerSettlement,
  createPartnerSettlement,
  dispatchPartnerSettlement,
  getPartnerTaxProfile,
  getSettlementTaxDocument,
  listPartnerSettlements,
  reconcilePartnerSettlement,
  recordPartnerSettlementPaid,
  reviewPartnerTaxProfile,
  upsertPartnerTaxIdentity,
} from "../services/partnerSettlement.service";

const router = Router();
router.use(requireAuth);

function scopedPartnerId(req: RequestWithAuth, requested?: string): string {
  const partnerId =
    req.userRole === UserRole.SUPER_ADMIN ? requested : req.tenantId;
  if (!partnerId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Partner tenant scope is required.",
    );
  }
  return partnerId;
}

const partnerQuerySchema = z.object({ partnerId: z.string().cuid().optional() });
const taxIdentitySchema = z.object({
  partnerId: z.string().cuid().optional(),
  legalName: z.string().trim().min(2).max(200),
  country: z.string().trim().length(2).default("IN"),
  taxId: z.string().trim().max(80).nullable().optional(),
  gstin: z.string().trim().max(30).nullable().optional(),
  pan: z.string().trim().max(20).nullable().optional(),
  billingAddress: z.record(z.string(), z.unknown()).nullable().optional(),
});
const taxReviewSchema = z.object({
  status: z.enum(["VERIFIED", "REJECTED"]),
  withholdingRate: z.number().min(0).max(100),
  rejectionReason: z.string().trim().min(3).max(500).nullable().optional(),
});

router.get(
  "/tax-profile",
  requireRole(UserRole.WHITE_LABEL_ADMIN, UserRole.SUPER_ADMIN),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = partnerQuerySchema.parse(req.query);
      const partnerId = scopedPartnerId(req, query.partnerId);
      res.json({ success: true, data: await getPartnerTaxProfile(partnerId) });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/tax-profile",
  requireRole(UserRole.WHITE_LABEL_ADMIN, UserRole.SUPER_ADMIN),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = taxIdentitySchema.parse(req.body);
      const partnerId = scopedPartnerId(req, body.partnerId);
      const profile = await upsertPartnerTaxIdentity({
        partnerTenantId: partnerId,
        legalName: body.legalName,
        country: body.country,
        taxId: body.taxId,
        gstin: body.gstin,
        pan: body.pan,
        billingAddress: body.billingAddress,
      });
      await logAudit({
        tenantId: partnerId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerTaxProfile",
        resourceId: profile.id,
        newValues: {
          legalName: profile.legalName,
          country: profile.country,
          hasTaxId: Boolean(profile.taxId),
          hasGstin: Boolean(profile.gstin),
          hasPan: Boolean(profile.pan),
          status: profile.status,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: profile });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/tax-profile/:partnerId/review",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = taxReviewSchema.parse(req.body);
      const profile = await reviewPartnerTaxProfile({
        partnerTenantId: req.params.partnerId,
        actorUserId: req.userId!,
        ...body,
      });
      await logAudit({
        tenantId: req.params.partnerId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerTaxProfileReview",
        resourceId: profile.id,
        newValues: {
          status: profile.status,
          withholdingRate: profile.withholdingRate,
          rejectionReason: profile.rejectionReason,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: profile });
    } catch (err) {
      next(err);
    }
  },
);

const settlementListSchema = z.object({
  partnerId: z.string().cuid().optional(),
  status: z.nativeEnum(PartnerSettlementStatus).optional(),
  limit: z.coerce.number().int().min(1).max(250).default(100),
});
const settlementGenerateSchema = z.object({
  partnerId: z.string().cuid(),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  currency: z.string().trim().length(3).default("INR"),
  idempotencyKey: z.string().trim().min(8).max(160).optional(),
});
const noteSchema = z.object({ note: z.string().trim().min(3).max(1000) });

router.get(
  "/settlements",
  requireRole(UserRole.WHITE_LABEL_ADMIN, UserRole.SUPER_ADMIN),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = settlementListSchema.parse(req.query);
      const settlements = await listPartnerSettlements({
        partnerTenantId:
          req.userRole === UserRole.SUPER_ADMIN
            ? query.partnerId
            : scopedPartnerId(req),
        status: query.status,
        limit: query.limit,
      });
      res.json({ success: true, data: settlements });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/settlements/generate",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = settlementGenerateSchema.parse(req.body);
      const periodStart = new Date(body.periodStart);
      const periodEnd = new Date(body.periodEnd);
      const idempotencyKey =
        body.idempotencyKey ??
        `${body.partnerId}:${body.currency.toUpperCase()}:${body.periodStart}:${body.periodEnd}`;
      const settlement = await createPartnerSettlement({
        partnerTenantId: body.partnerId,
        periodStart,
        periodEnd,
        currency: body.currency,
        idempotencyKey,
        actorUserId: req.userId!,
      });
      await logAudit({
        tenantId: body.partnerId,
        userId: req.userId!,
        action: "CREATE",
        resource: "PartnerSettlement",
        resourceId: settlement.id,
        newValues: settlement,
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: settlement });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/settlements/:id/approve",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const settlement = await approvePartnerSettlement({ id: req.params.id, actorUserId: req.userId! });
      await logAudit({ tenantId: settlement.partnerTenantId, userId: req.userId!, action: "UPDATE", resource: "PartnerSettlementApproval", resourceId: settlement.id, newValues: { status: settlement.status }, ...extractRequestMeta(req) });
      res.json({ success: true, data: settlement });
    } catch (err) { next(err); }
  },
);

router.post(
  "/settlements/:id/dispatch",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z.object({ payoutProvider: z.string().trim().min(2).max(60).default("MANUAL") }).parse(req.body ?? {});
      const settlement = await dispatchPartnerSettlement({ id: req.params.id, payoutProvider: body.payoutProvider });
      await logAudit({ tenantId: settlement.partnerTenantId, userId: req.userId!, action: "UPDATE", resource: "PartnerSettlementDispatch", resourceId: settlement.id, newValues: { status: settlement.status, payoutProvider: settlement.payoutProvider }, ...extractRequestMeta(req) });
      res.json({ success: true, data: settlement });
    } catch (err) { next(err); }
  },
);

router.post(
  "/settlements/:id/paid",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z.object({ payoutRef: z.string().trim().min(3).max(120), paidAmount: z.number().int().min(0) }).parse(req.body);
      const settlement = await recordPartnerSettlementPaid({ id: req.params.id, ...body });
      await logAudit({ tenantId: settlement.partnerTenantId, userId: req.userId!, action: "UPDATE", resource: "PartnerSettlementPayment", resourceId: settlement.id, newValues: { status: settlement.status, payoutRef: settlement.payoutRef, paidAmount: settlement.paidAmount, discrepancyAmount: settlement.discrepancyAmount }, ...extractRequestMeta(req) });
      res.json({ success: true, data: settlement });
    } catch (err) { next(err); }
  },
);

router.post(
  "/settlements/:id/reconcile",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z.object({ note: z.string().trim().max(1000).nullable().optional() }).parse(req.body ?? {});
      const settlement = await reconcilePartnerSettlement({ id: req.params.id, actorUserId: req.userId!, note: body.note });
      await logAudit({ tenantId: settlement.partnerTenantId, userId: req.userId!, action: "UPDATE", resource: "PartnerSettlementReconciliation", resourceId: settlement.id, newValues: { status: settlement.status, discrepancyAmount: settlement.discrepancyAmount, note: settlement.reconciliationNote }, ...extractRequestMeta(req) });
      res.json({ success: true, data: settlement });
    } catch (err) { next(err); }
  },
);

router.post(
  "/settlements/:id/cancel",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = noteSchema.extend({ failed: z.boolean().default(false) }).parse(req.body);
      const settlement = await cancelPartnerSettlement({ id: req.params.id, reason: body.note, failed: body.failed });
      await logAudit({ tenantId: settlement.partnerTenantId, userId: req.userId!, action: "UPDATE", resource: "PartnerSettlementCancellation", resourceId: settlement.id, newValues: { status: settlement.status, reason: body.note }, ...extractRequestMeta(req) });
      res.json({ success: true, data: settlement });
    } catch (err) { next(err); }
  },
);

router.get(
  "/settlements/:id/tax-document",
  requireRole(UserRole.WHITE_LABEL_ADMIN, UserRole.SUPER_ADMIN),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const document = await getSettlementTaxDocument(
        req.params.id,
        req.userRole === UserRole.SUPER_ADMIN ? undefined : req.tenantId,
      );
      res.json({ success: true, data: document });
    } catch (err) { next(err); }
  },
);

// SuperAdmin payout console: all partners with rate + accrued/paid totals.
router.get(
  "/partners",
  requireRole(UserRole.SUPER_ADMIN),
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listPartnersWithCommissions() });
    } catch (err) {
      next(err);
    }
  },
);

const listSchema = z.object({
  partnerId: z.string().cuid().optional(),
  status: z.enum(["ACCRUED", "RESERVED", "PAID"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.get(
  "/",
  requireRole(UserRole.WHITE_LABEL_ADMIN, UserRole.SUPER_ADMIN),
  // Commissions are Owner-only within a partner (T-030b). SUPER_ADMIN passes
  // through requirePartnerRole and keeps full access.
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = listSchema.parse(req.query);
      // Partners always see their own ledger; only SuperAdmin may pick.
      const partnerTenantId =
        req.userRole === UserRole.SUPER_ADMIN && q.partnerId
          ? q.partnerId
          : req.tenantId;
      if (!partnerTenantId) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Partner tenant scope required (SuperAdmin: pass ?partnerId=).",
        );
      }
      const [summary, list, partner] = await Promise.all([
        getPartnerCommissionSummary(partnerTenantId),
        listPartnerCommissions({
          partnerTenantId,
          status: q.status,
          page: q.page,
          limit: q.limit,
        }),
        prisma.tenant.findUnique({
          where: { id: partnerTenantId },
          select: { partnerCommissionPercent: true, name: true },
        }),
      ]);
      res.json({
        success: true,
        data: {
          partner: {
            id: partnerTenantId,
            name: partner?.name ?? null,
            commissionPercent: partner?.partnerCommissionPercent ?? 0,
          },
          summary,
          ...list,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const rateSchema = z.object({
  percent: z.number().min(0).max(100),
});

router.patch(
  "/:partnerId/rate",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { percent } = rateSchema.parse(req.body);
      const partner = await prisma.tenant.findFirst({
        where: { id: req.params.partnerId, type: "WHITE_LABEL" },
        select: { id: true, partnerCommissionPercent: true },
      });
      if (!partner) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "Partner (WHITE_LABEL tenant) not found.",
        );
      }
      await prisma.tenant.update({
        where: { id: partner.id },
        data: { partnerCommissionPercent: percent },
      });
      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "partner_commission_rate",
        resourceId: partner.id,
        oldValues: { percent: partner.partnerCommissionPercent },
        newValues: { percent },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { partnerId: partner.id, percent } });
    } catch (err) {
      next(err);
    }
  },
);

const markPaidSchema = z.object({
  payoutRef: z.string().trim().min(3).max(120),
  // A payout settles ONE currency — required so amounts of different
  // currencies are never summed into a single (meaningless) total.
  currency: z.string().trim().length(3),
  until: z.string().datetime().optional(),
});

router.post(
  "/:partnerId/mark-paid",
  requireRole(UserRole.SUPER_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = markPaidSchema.parse(req.body);
      const result = await markPartnerCommissionsPaid({
        partnerTenantId: req.params.partnerId,
        payoutRef: body.payoutRef,
        currency: body.currency,
        until: body.until ? new Date(body.until) : undefined,
      });
      await logAudit({
        tenantId: req.params.partnerId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "partner_commission_payout",
        resourceId: req.params.partnerId,
        newValues: {
          payoutRef: body.payoutRef,
          count: result.count,
          totalAmount: result.totalAmount,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
