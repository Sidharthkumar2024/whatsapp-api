// A customer's own feature switches (ADR-131). They only narrow what the
// platform, partner and plan already allow.

import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { CUSTOMER_SWITCHABLE_FEATURES, getCustomerFeatureSwitches, setCustomerFeatureSwitch } from "../services/features.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireRole(UserRole.BUSINESS_ADMIN));

const switchSchema = z.object({ feature: z.enum(CUSTOMER_SWITCHABLE_FEATURES), enabled: z.boolean() }).strict();

// GET /api/v1/feature-settings
router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getCustomerFeatureSwitches(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/feature-settings
router.patch("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { feature, enabled } = switchSchema.parse(req.body);
    if (!(await setCustomerFeatureSwitch(req.tenantId!, feature, enabled))) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This feature is not part of your plan.");
    }
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "CustomerFeatureSwitch", resourceId: feature,
      newValues: { feature, enabled }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: await getCustomerFeatureSwitches(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

export default router;
