import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireExportAllowed, requirePermission, requireRole } from "../middleware/rbac";
import { getUserFeatures } from "../services/features.service";
import { getHomeAnalytics } from "../services/homeAnalytics.service";
import {
  analyticsSummaryToCsvRows,
  csvEscape,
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
const activityQuery = homeQuery.extend({ from: z.string().date(), to: z.string().date() });
const DAY_MS = 86_400_000;
const readActivity = [requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD), requirePermission(Permissions.CONVERSATION_READ)];

async function activityForRequest(req: RequestWithAuth, filters: z.infer<typeof homeQuery>, range?: { from: Date; to: Date }) {
  if (!req.tenantId || !req.userId || !req.userRole) {
    throw new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required for WhatsApp analytics.");
  }
  const { wabaNumberId } = filters;
  const permissions = RolePermissions[req.userRole].filter((permission) => !req.customRole || req.customRole.permissions.includes(permission));
  if (wabaNumberId && !permissions.includes(Permissions.WABA_CONFIGURE)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role cannot select a WhatsApp number for analytics.");
  }
  const canReadCampaigns = !req.customRole?.numberIds?.length && permissions.includes(Permissions.CAMPAIGN_CREATE) && permissions.includes(Permissions.CONTACT_READ) &&
    (await getUserFeatures(req.tenantId, req.userId)).campaigns;
  return getHomeAnalytics(req.tenantId, { wabaNumberId, canReadCampaigns, userId: req.userId, access: req.customRole, range, includeRecentCampaigns: !range });
}

router.get("/home", ...readActivity, async (req: RequestWithAuth, res, next) => {
  try {
    const data = await activityForRequest(req, homeQuery.parse(req.query));
    const demoTenantId = process.env.NEXAFLOW_LOCAL_DEMO_TENANT_ID?.trim();
    const localPreview = process.env.NODE_ENV === "development" && !!demoTenantId && req.tenantId === demoTenantId;
    res.set("Cache-Control", "private, no-store").json({ success: true, data: localPreview ? { ...data, localPreview: true } : data });
  } catch (err) {
    next(err);
  }
});

async function serveActivity(req: RequestWithAuth, res: Response, next: NextFunction) {
  try {
    const query = activityQuery.parse(req.query);
    const from = new Date(`${query.from}T00:00:00.000Z`);
    const to = new Date(`${query.to}T00:00:00.000Z`);
    const span = to.getTime() - from.getTime();
    if (span < 0 || span >= 90 * DAY_MS || query.to > new Date().toISOString().slice(0, 10)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose up to 90 calendar days ending today or earlier (UTC).");
    }
    const data = await activityForRequest(req, query, { from, to });
    res.set("Cache-Control", "private, no-store");
    if (req.path.endsWith(".csv")) {
      const csv = ["Date (UTC),Sent,Delivered,Read,Failed,Received", ...data.days.map((day) =>
        [day.day, day.sent, day.delivered, day.read, day.failed, day.received].map(csvEscape).join(","))].join("\r\n");
      res.type("text/csv").attachment(`whatsapp-activity-${query.from}-to-${query.to}.csv`).send(csv);
      return;
    }
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

router.get("/activity", ...readActivity, serveActivity);
router.get("/activity.csv", ...readActivity, requireExportAllowed, serveActivity);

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
  auditAfter("UPDATE", "ReportSchedule"),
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
