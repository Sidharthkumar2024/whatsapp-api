// Super Admin → Trials: partner-sold trials across the platform, read-only.
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { requireAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { getTrialsBoard } from "../services/trialsBoard.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN), requirePlatformCapability(PlatformCapabilities.READ));

router.get("/", async (req, res: Response, next: NextFunction) => {
  try {
    const q = z.object({
      days: z.coerce.number().int().refine((d) => [7, 30, 90, 365].includes(d)).default(30),
      partnerId: z.string().min(1).max(40).optional(),
    }).parse(req.query);
    res.json({ success: true, data: await getTrialsBoard(q) });
  } catch (err) {
    next(err);
  }
});

export default router;
