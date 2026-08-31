import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { prisma, TemplateStatus } from "@nexaflow/db";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getPlatformSettingsView,
  getWhatsAppApiOverview,
  testMetaWhatsAppApp,
  updatePlatformSettings,
} from "../services/platformSettings.service";
import {
  getReviewTemplateVariableCount,
  testPlatformReviewConnection,
} from "../services/reviewRequest.service";
import {
  listAdminWhatsAppDisplayNameCases,
  syncAdminWhatsAppDisplayNameCase,
} from "../services/adminWhatsAppDisplayName.service";

// Platform settings (T-050). SuperAdmin-only: the platform domain + Meta
// app-level credentials, so a fresh install is configured from the panel.
// The Meta app secret is write-only (never returned).

const router = Router();
router.use(requireAuth, requireTenantScope, requireRole(UserRole.SUPER_ADMIN));

const updateSchema = z
  .object({
    webUrl: z.string().url().max(300).nullable().optional(),
    apiUrl: z.string().url().max(300).nullable().optional(),
    metaAppId: z.string().trim().max(120).nullable().optional(),
    metaConfigId: z.string().trim().max(120).nullable().optional(),
    metaWebhookVerifyToken: z.string().trim().max(200).nullable().optional(),
    metaAppSecret: z.string().trim().min(8).max(500).nullable().optional(),
    clearMetaAppSecret: z.boolean().optional(),
    reviewRequestEnabled: z.boolean().optional(),
    reviewWabaId: z.string().trim().max(120).nullable().optional(),
    reviewWabaPhoneNumberId: z.string().trim().max(120).nullable().optional(),
    reviewWabaAccessToken: z.string().trim().min(8).max(1000).nullable().optional(),
    clearReviewWabaAccessToken: z.boolean().optional(),
    reviewTemplateIds: z.array(z.string().cuid()).max(4).optional(),
    whatsappNotificationsEnabled: z.boolean().optional(),
    loginAlertTemplateId: z.string().cuid().nullable().optional(),
    inboundReplyTemplateId: z.string().cuid().nullable().optional(),
    reportReadyTemplateId: z.string().cuid().nullable().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, {
    message: "PUT body must include at least one field.",
  });

router.get("/", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getPlatformSettingsView() });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/whatsapp-overview",
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getWhatsAppApiOverview() });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/display-name-cases",
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({
        success: true,
        data: await listAdminWhatsAppDisplayNameCases(),
      });
    } catch (err) {
      next(err);
    }
  },
);

const tenantIdSchema = z.string().trim().min(1).max(80);

router.post(
  "/display-name-cases/:tenantId/sync",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const tenantId = tenantIdSchema.parse(req.params.tenantId);
      const result = await syncAdminWhatsAppDisplayNameCase(tenantId);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppDisplayNameStatus",
        resourceId: tenantId,
        newValues: {
          displayNameStatus: result.displayNameStatus,
          state: result.state,
          lastSyncError: result.lastSyncError,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/meta/test",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await testMetaWhatsAppApp();
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "MetaWhatsAppAppConnection",
        resourceId: result.appId,
        newValues: {
          connected: result.connected,
          appName: result.appName,
          graphApiBase: result.graphApiBase,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post("/review-request/test", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await testPlatformReviewConnection() });
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    if (body.reviewTemplateIds) {
      const templates = await prisma.whatsAppTemplate.findMany({
        where: {
          id: { in: body.reviewTemplateIds },
          tenantId: req.tenantId,
          status: TemplateStatus.APPROVED,
        },
        select: { id: true, bodyText: true },
      });
      if (templates.length !== new Set(body.reviewTemplateIds).size) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400,
          "Every review-request template must be APPROVED and owned by the SuperAdmin workspace.",
        );
      }
      if (templates.some((template) => getReviewTemplateVariableCount(template.bodyText) < 2)) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Each review template must use {{1}} for business name and {{2}} for the Google review link.",
        );
      }
    }
    const notificationTemplates = [
      [body.loginAlertTemplateId, 3, "login alert"],
      [body.inboundReplyTemplateId, 4, "inbound reply"],
      [body.reportReadyTemplateId, 4, "report ready"],
    ] as const;
    for (const [templateId, requiredVariables, label] of notificationTemplates) {
      if (!templateId) continue;
      const template = await prisma.whatsAppTemplate.findFirst({
        where: {
          id: templateId,
          tenantId: req.tenantId,
          status: TemplateStatus.APPROVED,
        },
        select: { bodyText: true, category: true },
      });
      if (!template || template.category !== "UTILITY") {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          `The ${label} template must be an APPROVED UTILITY template in the SuperAdmin workspace.`,
        );
      }
      if (getReviewTemplateVariableCount(template.bodyText) !== requiredVariables) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          `The ${label} template must use exactly ${requiredVariables} body variables in the documented order.`,
        );
      }
    }
    const data = await updatePlatformSettings(body);
    // AuditLog is tenant-scoped; attribute to the super-admin's tenant when
    // present (never log the secret value — only which fields changed).
    if (req.tenantId) {
      await logAudit({
        tenantId: req.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformSetting",
        resourceId: "platform",
        newValues: {
          fields: Object.keys(body).filter(
            (k) =>
              k !== "metaAppSecret" &&
              k !== "metaWebhookVerifyToken" &&
              k !== "reviewWabaAccessToken",
          ),
        },
        ...extractRequestMeta(req),
      });
    }
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
