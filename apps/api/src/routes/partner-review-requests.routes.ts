import { Router } from "express";
import { CampaignType, MessageStatus, TenantType, prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import {
  PartnerCapabilities,
  requirePartnerCapability,
  requireRole,
} from "../middleware/rbac";
import {
  getReviewStatusCountsByTenant,
  rollupReviewStatuses,
} from "../services/reviewRequest.service";

const router = Router();
router.use(
  requireAuth,
  requireTenantScope,
  requireRole(UserRole.WHITE_LABEL_ADMIN),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
);

router.get("/", async (req: RequestWithAuth, res, next) => {
  try {
    const children = await prisma.tenant.findMany({
      where: { parentTenantId: req.tenantId!, type: TenantType.BUSINESS },
      select: {
        id: true,
        name: true,
        _count: {
          select: {
            campaigns: { where: { type: CampaignType.REVIEW_REQUEST } },
          },
        },
      },
      orderBy: { name: "asc" },
    });
    const childIds = children.map((item) => item.id);
    const grouped = await getReviewStatusCountsByTenant(childIds);
    const statuses = Object.fromEntries(
      Object.values(MessageStatus).map((status) => [
        status,
        grouped
          .filter((r) => r.status === status)
          .reduce((n, r) => n + r.count, 0),
      ]),
    );
    const totalsRollup = rollupReviewStatuses(statuses);
    const customers = children.map((child) => {
      const byStatus = Object.fromEntries(
        grouped
          .filter((r) => r.tenantId === child.id)
          .map((r) => [r.status, r.count]),
      );
      const rollup = rollupReviewStatuses(byStatus);
      return {
        tenantId: child.id,
        tenantName: child.name,
        batches: child._count.campaigns,
        ...rollup,
      };
    });
    res.json({
      success: true,
      data: {
        totals: {
          customers: children.length,
          batches: customers.reduce((n, c) => n + c.batches, 0),
          ...totalsRollup,
        },
        customers,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
