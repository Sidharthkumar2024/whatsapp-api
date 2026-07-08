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
import { prisma } from "@nexaflow/db";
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

const router = Router();
router.use(requireAuth);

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
  status: z.enum(["ACCRUED", "PAID"]).optional(),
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
