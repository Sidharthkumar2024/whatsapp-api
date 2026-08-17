import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getWhatsAppNotificationSettings,
  listWhatsAppNotificationDeliveries,
  saveWhatsAppNotificationSettings,
} from "../services/whatsappNotification.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const settingsSchema = z.object({
  phoneNumber: z.string().trim().max(30),
  loginAlerts: z.boolean(),
  inboundReplies: z.boolean(),
  reportReady: z.boolean(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const [settings, deliveries] = await Promise.all([
      getWhatsAppNotificationSettings(req.userId!, req.tenantId!),
      listWhatsAppNotificationDeliveries(req.userId!, req.tenantId!),
    ]);
    res.json({ success: true, data: { ...settings, deliveries } });
  } catch (error) {
    next(error);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = settingsSchema.parse(req.body);
    const preference = await saveWhatsAppNotificationSettings({
      userId: req.userId!,
      tenantId: req.tenantId!,
      ...body,
    });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "WhatsAppNotificationPreference",
      resourceId: preference.id,
      newValues: {
        phoneNumber: preference.phoneNumber ? "configured" : "not configured",
        loginAlerts: preference.loginAlerts,
        inboundReplies: preference.inboundReplies,
        reportReady: preference.reportReady,
      },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: preference });
  } catch (error) {
    next(error);
  }
});

export default router;
