import { Router } from "express";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { z } from "zod";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getConnectorCatalog } from "../services/integrationCatalog";
import { PLAN_CHANNELS, planEntitlementsRevision, planEntitlementsSchema } from "../services/planEntitlements.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
const input = z.object({ entitlements: planEntitlementsSchema.nullable(), expectedRevision: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
function view(plan: { id: string; entitlements: unknown }) {
  const parsed = plan.entitlements == null ? null : planEntitlementsSchema.safeParse(plan.entitlements);
  return { planId: plan.id, entitlements: parsed?.success ? parsed.data : null, invalid: parsed?.success === false,
    revision: planEntitlementsRevision(plan.entitlements), channels: PLAN_CHANNELS,
    connectors: getConnectorCatalog().map(({ provider, name }) => ({ provider, name })) };
}
router.get("/:id/entitlements", async (req, res, next) => {
  try {
    const plan = await prisma.plan.findUnique({ where: { id: req.params.id }, select: { id: true, entitlements: true } });
    if (!plan) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");
    res.set("Cache-Control", "private, no-store").json({ success: true, data: view(plan) });
  } catch (error) { next(error); }
});
router.put("/:id/entitlements", async (req: RequestWithAuth, res, next) => {
  try {
    const body = input.parse(req.body);
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Plan" WHERE "id"=${req.params.id} FOR UPDATE`;
      const old = await tx.plan.findUnique({ where: { id: req.params.id }, select: { id: true, entitlements: true } });
      if (!old) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");
      if (planEntitlementsRevision(old.entitlements) !== body.expectedRevision) throw new ApiError(ErrorCodes.CONFLICT, 409, "The plan policy changed. Refresh before saving; your selection is kept.");
      const updated = await tx.plan.update({ where: { id: old.id }, data: { entitlements: body.entitlements === null ? Prisma.DbNull : body.entitlements }, select: { id: true, entitlements: true } });
      return { old, updated };
    });
    await logAudit({ tenantId: req.tenantId ?? null, userId: req.actorUserId ?? req.userId!, action: "UPDATE", resource: "PlanEntitlements", resourceId: result.updated.id,
      oldValues: { entitlements: result.old.entitlements }, newValues: { entitlements: result.updated.entitlements }, ...extractRequestMeta(req) });
    res.json({ success: true, data: view(result.updated) });
  } catch (error) { next(error); }
});
export default router;
