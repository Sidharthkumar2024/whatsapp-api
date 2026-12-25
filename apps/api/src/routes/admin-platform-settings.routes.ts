import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { prisma, TemplateStatus } from "@nexaflow/db";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getPlatformSettingsView,
  getMetaCreditLineSetup,
  getWhatsAppApiOverview,
  saveMetaCreditLineSetup,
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
import { connectAppWebhooks, getAppWebhooks } from "../services/metaAppWebhooks.service";
import { isBusinessWhatsAppAlertTemplate } from "../services/whatsappNotification.service";

// Platform settings (T-050). SuperAdmin-only: the platform domain + Meta
// app-level credentials, so a fresh install is configured from the panel.
// The Meta app secret is write-only (never returned).

const router = Router();
const creditLineRouter = Router();
creditLineRouter.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
router.use("/meta-credit-line", creditLineRouter);
router.use(requireAuth, requireTenantScope, requireRole(UserRole.SUPER_ADMIN));

const metaId = z.string().trim().regex(/^\d{1,32}$/).nullable();
const metaCreditLineSchema = z.object({ businessPortfolioId: metaId, creditLineId: metaId })
  .strict()
  .refine(({ businessPortfolioId, creditLineId }) => (businessPortfolioId === null) === (creditLineId === null),
    { message: "Provide both Meta IDs or clear both." });

function requireMetaCreditLineOwner(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (req.impersonating || (req.platformRole ?? "OWNER") !== "OWNER") {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Only the platform owner can manage this Meta setup."));
  }
  next();
}

creditLineRouter.get("/", requireMetaCreditLineOwner, async (_req, res, next) => {
  try {
    res.json({ success: true, data: await getMetaCreditLineSetup() });
  } catch (err) {
    next(err);
  }
});

creditLineRouter.put("/", requireMetaCreditLineOwner, async (req: RequestWithAuth, res, next) => {
  try {
    const input = metaCreditLineSchema.parse(req.body);
    const data = await prisma.$transaction(async tx => {
      const saved = await saveMetaCreditLineSetup(input, tx);
      await logAudit({
        tenantId: null, userId: req.userId!, action: "UPDATE", resource: "MetaCreditLineSetup",
        resourceId: "platform", newValues: { configured: saved.creditLineId !== null },
        ...extractRequestMeta(req),
      }, tx);
      return saved;
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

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
    newCustomerTemplateId: z.string().cuid().nullable().optional(),
    appointmentBookedTemplateId: z.string().cuid().nullable().optional(),
    appointmentReminderTemplateId: z.string().cuid().nullable().optional(),
    shopifyOrderTemplateId: z.string().cuid().nullable().optional(),
    wooCommerceOrderTemplateId: z.string().cuid().nullable().optional(),
    shiprocketShipmentTemplateId: z.string().cuid().nullable().optional(),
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

router.get("/meta/webhooks", requireMetaCreditLineOwner, async (_req, res, next) => {
  try {
    res.json({ success: true, data: await getAppWebhooks() });
  } catch (err) {
    next(err);
  }
});

router.post("/meta/webhooks", requireMetaCreditLineOwner, async (req: RequestWithAuth, res, next) => {
  try {
    const data = await connectAppWebhooks();
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "MetaAppWebhooks", resourceId: "platform",
      newValues: Object.fromEntries(data.map((item) => [item.object, item.state])),
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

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
          "Every review-request template must be APPROVED and owned by the Super Admin account.",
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
      [body.newCustomerTemplateId, 3, "new customer", true],
      [body.appointmentBookedTemplateId, 3, "appointment booked", true],
      [body.appointmentReminderTemplateId, 3, "appointment reminder", true],
      [body.shopifyOrderTemplateId, 3, "Shopify order", true],
      [body.wooCommerceOrderTemplateId, 3, "WooCommerce order", true],
      [body.shiprocketShipmentTemplateId, 3, "Shiprocket shipment", true],
    ] as const;
    for (const [templateId, requiredVariables, label, businessEvent] of notificationTemplates) {
      if (!templateId) continue;
      const template = await prisma.whatsAppTemplate.findFirst({
        where: {
          id: templateId,
          tenantId: req.tenantId,
          status: TemplateStatus.APPROVED,
        },
        select: { bodyText: true, category: true, templateType: true, headerType: true, buttons: true, offer: true },
      });
      if (!template || template.category !== "UTILITY") {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          `The ${label} template must be an APPROVED UTILITY template in the Super Admin account.`,
        );
      }
      if (getReviewTemplateVariableCount(template.bodyText) !== requiredVariables) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          `The ${label} template must use exactly ${requiredVariables} body variables in the documented order.`,
        );
      }
      if (businessEvent && !isBusinessWhatsAppAlertTemplate(template)) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          `The ${label} template must use {{1}}, {{2}} and {{3}} in the body and omit the header, buttons and offer.`,
        );
      }
    }
    const data = await updatePlatformSettings(body);
    // Platform-level entry: a super admin may have no tenant. Never log the
    // secret value — only which fields changed.
    await logAudit({
      tenantId: req.tenantId ?? null,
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
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
