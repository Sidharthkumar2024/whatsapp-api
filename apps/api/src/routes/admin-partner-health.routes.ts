// ============================================================================
// Super Admin → Partner health: every partner's fee, customers, trials,
// domain countdown, email server and wallet in one table, plus the one action
// that has no other home: wake a domain and restart its countdown.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { getPartnerHealth, restartDomainCountdown } from "../services/partnerHealth.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

router.get("/", requirePlatformCapability(PlatformCapabilities.READ), async (_req, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getPartnerHealth() });
  } catch (err) {
    next(err);
  }
});

router.post("/:partnerId/domain-countdown", requirePlatformCapability(PlatformCapabilities.TENANT_MUTATE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const result = await restartDomainCountdown(req.params.partnerId);
    await logAudit({
      tenantId: req.params.partnerId, userId: req.userId!, action: "UPDATE", resource: "PartnerDomainSleep", resourceId: req.params.partnerId,
      oldValues: result.before, newValues: { action: "wake_and_restart_countdown", sleepsAt: result.sleepsAt }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { sleepsAt: result.sleepsAt } });
  } catch (err) {
    next(err);
  }
});

export default router;
