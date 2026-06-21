// ============================================================================
// Recent sign-in activity (self-service). Returns the authenticated user's own
// auth audit events for the Security page. Read-only and user-scoped.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { listLoginActivity } from "../services/loginActivity.service";

const router = Router();
router.use(requireAuth);

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listLoginActivity(req.userId!) });
  } catch (err) {
    next(err);
  }
});

export default router;
