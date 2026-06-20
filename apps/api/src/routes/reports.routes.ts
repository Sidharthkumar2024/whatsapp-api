// ============================================================================
// Reports — tenant inbox analytics (Omnibox-style). Slice 1: Overview tiles
// (open / unassigned / unattended conversations). Auth'd + tenant-scoped.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { getConversationOverview } from "../services/reportsOverview.service";

const router = Router();
router.use(requireAuth);

router.get("/overview", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    res.json({ success: true, data: await getConversationOverview(req.tenantId) });
  } catch (err) {
    next(err);
  }
});

export default router;
