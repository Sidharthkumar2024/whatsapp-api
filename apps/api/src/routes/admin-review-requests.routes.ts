import { Router } from "express";
import { CampaignType, prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { getReviewRefundTotalsByTenant, getReviewRequestSummary, getReviewStatusCountsByTenant, rollupReviewStatuses } from "../services/reviewRequest.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireRole(UserRole.SUPER_ADMIN));

router.get("/", async (_req: RequestWithAuth, res, next) => {
  try {
    const [summary, tenants, counts, refunds] = await Promise.all([
      getReviewRequestSummary(null),
      prisma.tenant.findMany({
        where: { campaigns: { some: { type: CampaignType.REVIEW_REQUEST } } },
        select: {
          id: true,
          name: true,
          providerOwnership: true,
          _count: { select: { campaigns: { where: { type: CampaignType.REVIEW_REQUEST } } } },
        },
        orderBy: { name: "asc" },
      }),
      getReviewStatusCountsByTenant(),
      getReviewRefundTotalsByTenant(),
    ]);
    const rows = tenants.map((tenant) => {
      const statuses = Object.fromEntries(counts.filter((r) => r.tenantId === tenant.id).map((r) => [r.status, r.count]));
      const rollup = rollupReviewStatuses(statuses);
      return {
        tenantId: tenant.id,
        tenantName: tenant.name,
        ownership: tenant.providerOwnership,
        batches: tenant._count.campaigns,
        refundedCredits: refunds.find((row) => row.tenantId === tenant.id)?.amountCredits ?? 0,
        ...rollup,
      };
    });
    res.json({ success: true, data: { ...summary, tenants: rows } });
  } catch (err) { next(err); }
});

export default router;
