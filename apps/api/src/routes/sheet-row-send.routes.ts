// Google Sheets: send a template for each new row (ADR-084). Same guards as
// the other integrations: feature "integrations" + INTEGRATION_MANAGE.
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { prisma, IntegrationProvider } from "@nexaflow/db";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { acknowledgeUnconfirmedRow, disableRowSend, enableRowSend, getRowSend, runRowSend } from "../services/sheetRowSend.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE));

// The business's Google Sheets connections, to pick one.
router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const rows = await prisma.integration.findMany({
      where: { tenantId: req.tenantId!, provider: IntegrationProvider.GOOGLE_SHEETS },
      select: { id: true, label: true, authMethod: true, status: true, error: true, lastSyncedAt: true, config: true },
      orderBy: { createdAt: "desc" },
    });
    res.json({
      success: true,
      data: rows.map(({ config, ...r }) => ({ ...r, rowSend: (config as Record<string, unknown> | null)?.rowSend ?? null })),
    });
  } catch (err) { next(err); }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getRowSend(req.tenantId!, req.params.id) });
  } catch (err) { next(err); }
});

const enableSchema = z.object({
  templateId: z.string().min(1).max(64),
  phoneColumn: z.string().trim().min(1).max(80),
  nameColumn: z.string().trim().max(80).nullable().optional(),
  paramColumns: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  range: z.string().trim().max(120).nullable().optional(),
});
router.put("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = enableSchema.parse(req.body);
    const out = await enableRowSend(req.tenantId!, req.params.id, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "SheetRowSend", resourceId: req.params.id, newValues: { ...body, enabled: true, startsAfterRow: out.settings.lastRow }, ...extractRequestMeta(req) });
    res.json({ success: true, data: out });
  } catch (err) { next(err); }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await disableRowSend(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "SheetRowSend", resourceId: req.params.id, newValues: { enabled: false }, ...extractRequestMeta(req) });
    res.json({ success: true, data: { enabled: false } });
  } catch (err) { next(err); }
});

// Check now instead of waiting for the next 2-minute run.
router.post("/:id/run", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await getRowSend(req.tenantId!, req.params.id); // tenant check
    res.json({ success: true, data: await runRowSend(req.params.id) });
  } catch (err) { next(err); }
});

router.post("/:id/recent/:deliveryId/acknowledge", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { id, deliveryId } = z.object({ id: z.string().max(64), deliveryId: z.string().max(64) }).parse(req.params);
    await acknowledgeUnconfirmedRow(req.tenantId!, id, deliveryId);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "SheetRowSend", resourceId: deliveryId,
      newValues: { integrationId: id, outcome: "acknowledged" }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { outcome: "acknowledged" } });
  } catch (err) { next(err); }
});

export default router;
