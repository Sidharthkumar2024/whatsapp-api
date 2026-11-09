import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getOnboardingStatus,
  saveOnboardingProfile,
} from "../services/onboarding.service";

// Tenant members can read the checklist. Only business administrators can
// change the shared workspace profile.

const router = Router();
router.use(requireAuth, requireTenantScope);

router.get(
  "/status",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const status = await getOnboardingStatus(req.tenantId!);
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  },
);

// POST /profile — the first-login intake wizard (business name / website /
// country / referral / industry). Persists to the Tenant and marks the
// profile complete.
const profileSchema = z.object({
  businessName: z.string().trim().min(1).max(120).optional(),
  website: z.string().trim().max(300).optional(),
  country: z.string().trim().max(80).optional(),
  referralSource: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(80).optional(),
});

router.post(
  "/profile",
  requireRole(UserRole.BUSINESS_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = profileSchema.parse(req.body);
      const status = await saveOnboardingProfile(req.tenantId!, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.actorUserId ?? req.userId!,
        action: "UPDATE",
        resource: "Tenant",
        resourceId: req.tenantId!,
        newValues: { onboardingProfile: status.profile },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
