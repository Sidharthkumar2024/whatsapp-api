// Account security for the signed-in user (ADR-079): recent sign-ins and
// trusted devices. Every query is scoped to req.userId.
import { Router, Response, NextFunction } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { clearTrustedDevices, listLoginEvents, listTrustedDevices, removeTrustedDevice } from "../services/signInSecurity.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth);

// Support staff working inside an account may look, but not remove devices.
function refuseWhileImpersonating(req: RequestWithAuth) {
  if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only the account owner can remove trusted devices.");
}

router.get("/sign-ins", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listLoginEvents(req.userId!, Number(req.query.limit) || 30) });
  } catch (err) { next(err); }
});

router.get("/trusted-devices", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listTrustedDevices(req.userId!) });
  } catch (err) { next(err); }
});

router.delete("/trusted-devices/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    refuseWhileImpersonating(req);
    await removeTrustedDevice(req.userId!, req.params.id);
    if (req.tenantId) await logAudit({ tenantId: req.tenantId, userId: req.userId!, action: "DELETE", resource: "TrustedDevice", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: { removed: 1 } });
  } catch (err) { next(err); }
});

router.delete("/trusted-devices", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    refuseWhileImpersonating(req);
    const removed = await clearTrustedDevices(req.userId!);
    if (req.tenantId) await logAudit({ tenantId: req.tenantId, userId: req.userId!, action: "DELETE", resource: "TrustedDevice", resourceId: req.userId!, newValues: { removed }, ...extractRequestMeta(req) });
    res.json({ success: true, data: { removed } });
  } catch (err) { next(err); }
});

export default router;
