import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { DevicePlatform } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { splitOriginsEnabled } from "../lib/webOrigins";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { conversationReaderRoles } from "../services/conversationAccess";
import {
  getWebPushConfig,
  isWebPushDeviceRegistered,
  listUserDevices,
  registerDevice,
  unregisterDevice,
  unregisterWebPushDevice,
} from "../services/pushNotification.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const tokenSchema = z.object({
  fcmToken: z.string().trim().min(20).max(4096),
});

const registerSchema = tokenSchema.extend({
  platform: z
    .enum([DevicePlatform.ANDROID, DevicePlatform.IOS, DevicePlatform.WEB])
    .optional(),
  label: z.string().trim().max(120).optional(),
});

function canUseWebPush(req: RequestWithAuth) {
  return !req.impersonating && req.userRole !== undefined && conversationReaderRoles.includes(req.userRole) &&
    (!splitOriginsEnabled() || Boolean(req.platformSessionId));
}

function browserDeviceScope(req: RequestWithAuth, fcmToken: string) {
  return { userId: req.userId!, tenantId: req.tenantId!, fcmToken, platformSessionId: req.platformSessionId };
}

router.get("/web-push/config", (req: RequestWithAuth, res: Response) => {
  const data = canUseWebPush(req) ? getWebPushConfig() : { enabled: false };
  res.set("Cache-Control", "no-store").json({ success: true, data });
});

router.post("/web-push/status", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!canUseWebPush(req)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Browser notifications are unavailable.");
    const { fcmToken } = tokenSchema.parse(req.body);
    const registered = await isWebPushDeviceRegistered(browserDeviceScope(req, fcmToken));
    res.set("Cache-Control", "no-store").json({ success: true, data: { registered } });
  } catch (err) {
    next(err);
  }
});

router.delete("/web-push", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (req.impersonating) throw new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Browser notifications cannot be changed during impersonation.");
    const { fcmToken } = tokenSchema.parse(req.body);
    const scope = browserDeviceScope(req, fcmToken);
    const deleted = await unregisterWebPushDevice(scope);
    if (deleted > 0) {
      await logAudit({ userId: scope.userId, tenantId: scope.tenantId, action: "DELETE", resource: "BrowserPushDevice", ...extractRequestMeta(req) });
    }
    res.json({ success: true, data: { revoked: true } });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = registerSchema.parse(req.body);
      const scope = browserDeviceScope(req, body.fcmToken);
      if (body.platform === DevicePlatform.WEB && (!canUseWebPush(req) || !getWebPushConfig().enabled)) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Browser notifications are unavailable.");
      }
      const device = await registerDevice({
        userId: req.userId!,
        tenantId: req.tenantId ?? null,
        fcmToken: body.fcmToken,
        platform: body.platform,
        label: body.label,
        platformSessionId: scope.platformSessionId,
      });
      if (body.platform === DevicePlatform.WEB) {
        await logAudit({
          userId: req.userId!,
          tenantId: req.tenantId!,
          action: "UPDATE",
          resource: "BrowserPushDevice",
          resourceId: device.id,
          ...extractRequestMeta(req),
        });
      }
      res.status(201).json({
        success: true,
        data: {
          id: device.id,
          platform: device.platform,
          label: device.label,
          lastSeenAt: device.lastSeenAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const devices = await listUserDevices(req.userId!);
      res.json({ success: true, data: devices });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = tokenSchema.parse(req.body);
      await unregisterDevice({
        userId: req.userId!,
        fcmToken: body.fcmToken,
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
