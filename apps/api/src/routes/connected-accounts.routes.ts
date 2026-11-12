// ============================================================================
// Connected (OAuth/SSO) accounts — self-service. A signed-in user can list
// the providers they've linked (e.g. Google) and unlink any of them. Tokens
// are never returned. Google-created accounts need a local password before
// disconnecting the provider they use to sign in.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import {
  listConnectedAccounts,
  unlinkConnectedAccount,
} from "../services/connectedAccounts.service";

const router = Router();
router.use(requireAuth);

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listConnectedAccounts(req.userId!) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (req.impersonating) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Disconnect Google from your own account.");
    }
    const removed = await unlinkConnectedAccount(req.userId!, req.params.id);
    if (!removed) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Connected account not found.");
    }
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "OAuthAccount",
      resourceId: req.params.id,
      newValues: { unlinked: true },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { removed: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
