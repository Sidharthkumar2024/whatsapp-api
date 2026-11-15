// ============================================================================
// Reports — tenant inbox analytics (Omnibox-style). Slice 1: Overview tiles
// (open / unassigned / unattended conversations). Auth'd + tenant-scoped.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireExportAllowed, requirePermission, requireRole } from "../middleware/rbac";
import { getConversationOverview } from "../services/reportsOverview.service";
import { getSlaReport } from "../services/reportsSla.service";
import { getConversationsReport } from "../services/reportsConversations.service";
import { getTeamReport } from "../services/reportsTeams.service";
import { getLabelsReport } from "../services/reportsLabels.service";
import { getInboxReport, inboxReportToCsv } from "../services/reportsInbox.service";
import { getCsatReport } from "../services/csat.service";
import { getBotReport } from "../services/reportsBot.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD));

const daysSchema = z.coerce.number().int().min(1).max(365).default(7);
const inboxReportQuery = z.object({
  days: daysSchema,
  wabaNumberId: z.string().trim().min(1).max(40).optional(),
});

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

router.get("/sla", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    const days = daysSchema.parse(req.query.days ?? 7);
    const since = new Date(Date.now() - days * 86_400_000);
    res.json({ success: true, data: { ...(await getSlaReport(req.tenantId, since)), days } });
  } catch (err) {
    next(err);
  }
});

router.get("/conversations", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    const days = daysSchema.parse(req.query.days ?? 7);
    const since = new Date(Date.now() - days * 86_400_000);
    res.json({
      success: true,
      data: { ...(await getConversationsReport(req.tenantId, since)), days },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/team", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    const days = daysSchema.parse(req.query.days ?? 7);
    const since = new Date(Date.now() - days * 86_400_000);
    res.json({
      success: true,
      data: { rows: await getTeamReport(req.tenantId, since), days },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/labels", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    const days = daysSchema.parse(req.query.days ?? 7);
    const since = new Date(Date.now() - days * 86_400_000);
    res.json({
      success: true,
      data: { labels: await getLabelsReport(req.tenantId, since), days },
    });
  } catch (err) {
    next(err);
  }
});

async function loadInboxReport(req: RequestWithAuth, includeActivity: boolean) {
  if (!req.tenantId) {
    throw new ApiError(
      ErrorCodes.MULTI_TENANT_VIOLATION,
      400,
      "Tenant context required for reports.",
    );
  }
  const { days, wabaNumberId } = inboxReportQuery.parse(req.query);
  const through = new Date();
  const since = new Date(through.getTime() - days * 86_400_000);
  const report = await getInboxReport(req.tenantId, since, wabaNumberId, {
    userId: req.userId,
    access: req.customRole,
    through,
    includeActivity,
  });
  return { ...report, days };
}

const requireInboxRead = requirePermission(Permissions.CONVERSATION_READ);

router.get("/inbox", requireInboxRead, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "private, no-store").json({ success: true, data: await loadInboxReport(req, true) });
  } catch (err) {
    next(err);
  }
});

router.get("/inbox/export.csv", requireInboxRead, requireExportAllowed, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { rows, days } = await loadInboxReport(req, false);
    res.attachment(`inbox-report-${days}-days.csv`)
      .set("Cache-Control", "private, no-store")
      .send(inboxReportToCsv(rows));
  } catch (err) {
    next(err);
  }
});

router.get("/csat", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    const days = daysSchema.parse(req.query.days ?? 7);
    const since = new Date(Date.now() - days * 86_400_000);
    res.json({
      success: true,
      data: { ...(await getCsatReport(req.tenantId, since)), days },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/bot", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!req.tenantId) {
      throw new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for reports.",
      );
    }
    const days = daysSchema.parse(req.query.days ?? 7);
    const since = new Date(Date.now() - days * 86_400_000);
    res.json({
      success: true,
      data: { ...(await getBotReport(req.tenantId, since)), days },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
