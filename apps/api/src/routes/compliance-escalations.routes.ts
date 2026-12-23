import { queryBoolean } from "../lib/queryBoolean";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { ComplianceEscalationStage } from "@nexaflow/db";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import {
  listEscalations,
  confirmSuspend,
  overrideStage,
  clearEscalation,
  runComplianceEscalationScan,
} from "../services/complianceEscalation.service";

// SuperAdmin compliance-escalation ladder console — cross-tenant, no tenant
// scope, mirrors the platform-monitor.routes.ts RBAC pattern.
const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

const listSchema = z.object({
  stage: z.nativeEnum(ComplianceEscalationStage).optional(),
  pendingSuspendConfirmation: queryBoolean().optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const filter = listSchema.parse(req.query);
    const rows = await listEscalations(filter);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:tenantId/confirm-suspend",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await confirmSuspend(req.params.tenantId, req.userId!);
      res.json({ success: true, data: { confirmed: true } });
    } catch (err) {
      next(err);
    }
  },
);

const overrideSchema = z.object({
  stage: z.nativeEnum(ComplianceEscalationStage),
  reason: z.string().trim().min(1).max(500),
});

router.post(
  "/:tenantId/override",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = overrideSchema.parse(req.body);
      await overrideStage(req.params.tenantId, body.stage, req.userId!, body.reason);
      res.json({ success: true, data: { stage: body.stage } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:tenantId/clear",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await clearEscalation(req.params.tenantId, req.userId!);
      res.json({ success: true, data: { cleared: true } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/refresh",
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await runComplianceEscalationScan();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
