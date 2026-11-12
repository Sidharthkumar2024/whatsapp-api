import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireExportAllowed, requireRole } from "../middleware/rbac";
import { getUserFeatures } from "../services/features.service";
import { getHomeAnalytics } from "../services/homeAnalytics.service";
import {
  analyticsSummaryToCsvRows,
  csvRowsToString,
} from "../services/analyticsExport.service";
import { analyticsSummaryToPdf } from "../services/analyticsPdf.service";
import {
  getPlatformSummary,
  getTenantSummary,
} from "../services/analyticsSummary.service";
import {
  getReportScheduleForContext,
  runReportScheduleNow,
  saveReportScheduleForContext,
} from "../services/analyticsReportSchedule.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN, UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD));

const reportScheduleSchema = z.object({
  enabled: z.boolean(),
  recipientEmail: z.string().email().max(320),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  format: z.enum(["CSV", "PDF"]),
});

async function getSummaryForRequest(req: RequestWithAuth) {
  if (req.userRole === UserRole.SUPER_ADMIN) return getPlatformSummary();
  if (!req.tenantId) {
    throw new ApiError(
      ErrorCodes.MULTI_TENANT_VIOLATION,
      400,
      "Tenant context required for analytics.",
    );
  }
  return getTenantSummary(req.tenantId);
}

router.get(
  "/summary",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const summary = await getSummaryForRequest(req);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

const homeQuery = z.object({ wabaNumberId: z.string().trim().min(1).max(40).optional() });
router.get("/home", requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD), async (req: RequestWithAuth, res, next) => {
  try {
    if (!req.tenantId || !req.userId || !req.userRole) {
      throw new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required for Home analytics.");
    }
    const { wabaNumberId } = homeQuery.parse(req.query);
    const permissions = RolePermissions[req.userRole];
    if (wabaNumberId && !permissions.includes(Permissions.WABA_CONFIGURE)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role cannot select a WhatsApp number for Home analytics.");
    }
    const canReadCampaigns = permissions.includes(Permissions.CAMPAIGN_CREATE) && permissions.includes(Permissions.CONTACT_READ) &&
      (await getUserFeatures(req.tenantId, req.userId)).campaigns;
    const data = await getHomeAnalytics(req.tenantId, { wabaNumberId, canReadCampaigns });
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/report-schedule",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const schedule = await getReportScheduleForContext({
        userRole: req.userRole,
        tenantId: req.tenantId,
      });
      res.json({ success: true, data: schedule });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/report-schedule",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = reportScheduleSchema.parse(req.body);
      const schedule = await saveReportScheduleForContext({
        userRole: req.userRole,
        tenantId: req.tenantId,
        userId: req.userId,
        ...body,
      });
      res.json({ success: true, data: schedule });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/report-schedule/run-now",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const schedule = await runReportScheduleNow({
        userRole: req.userRole,
        tenantId: req.tenantId,
      });
      res.json({ success: true, data: schedule });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/export.csv",
  requireExportAllowed,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const summary = await getSummaryForRequest(req);
      const csv = csvRowsToString(
        analyticsSummaryToCsvRows(summary as unknown as Record<string, unknown>),
      );
      const stamp = new Date().toISOString().slice(0, 10);
      res
        .status(200)
        .setHeader("Content-Type", "text/csv; charset=utf-8")
        .setHeader(
          "Content-Disposition",
          `attachment; filename="nexaflow-analytics-${summary.scope}-${stamp}.csv"`,
        )
        .send(csv);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/export.pdf",
  requireExportAllowed,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const summary = await getSummaryForRequest(req);
      const pdf = analyticsSummaryToPdf(summary as unknown as Record<string, unknown>);
      const stamp = new Date().toISOString().slice(0, 10);
      res
        .status(200)
        .setHeader("Content-Type", "application/pdf")
        .setHeader(
          "Content-Disposition",
          `attachment; filename="nexaflow-analytics-${summary.scope}-${stamp}.pdf"`,
        )
        .send(pdf);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
