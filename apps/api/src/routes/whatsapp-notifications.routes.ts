import { Router, Response, NextFunction } from "express";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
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

const businessAlertsSchema = z.object({
  newCustomer: z.boolean().optional(),
  appointmentBooked: z.boolean().optional(),
  appointmentReminder: z.boolean().optional(),
  shopifyOrder: z.boolean().optional(),
  wooCommerceOrder: z.boolean().optional(),
  shiprocketShipment: z.boolean().optional(),
});

const settingsSchema = z.object({
  phoneNumber: z.string().trim().max(30),
  loginAlerts: z.boolean(),
  inboundReplies: z.boolean(),
  reportReady: z.boolean(),
}).merge(businessAlertsSchema);

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const [settings, deliveries] = await Promise.all([
      getWhatsAppNotificationSettings(req.userId!, req.tenantId!),
      listWhatsAppNotificationDeliveries(req.userId!, req.tenantId!),
    ]);
    res.set("Cache-Control", "no-store");
    res.json({ success: true, data: { ...settings, deliveries } });
  } catch (error) {
    next(error);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (req.impersonating) {
      throw new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "WhatsApp notifications cannot be changed during impersonation.");
    }
    const { phoneNumber, ...preferences } = settingsSchema.parse(req.body);
    if (req.userRole !== UserRole.BUSINESS_ADMIN &&
      Object.values(businessAlertsSchema.parse(preferences)).some((value) => value !== undefined)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only Business Admins can configure business event alerts.");
    }
    const preference = await saveWhatsAppNotificationSettings({
      userId: req.userId!,
      tenantId: req.tenantId!,
      phoneNumber,
      ...preferences,
    });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "WhatsAppNotificationPreference",
      resourceId: preference.id,
      newValues: {
        ...preferences,
        phoneNumber: preference.phoneNumber ? "configured" : "not configured",
      },
      ...extractRequestMeta(req),
    });
    res.set("Cache-Control", "no-store");
    res.json({ success: true, data: preference });
  } catch (error) {
    next(error);
  }
});

export default router;
