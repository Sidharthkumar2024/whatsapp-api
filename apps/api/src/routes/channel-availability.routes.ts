import { Router } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getEffectiveChannelAvailability, getGlobalChannelAvailability } from "../services/channelAvailability.service";

const router = Router();
export const adminChannelAvailabilityRouter = Router();
router.use(requireAuth);
adminChannelAvailabilityRouter.use(requireAuth);
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
adminChannelAvailabilityRouter.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });

router.get("/", async (req: RequestWithAuth, res, next) => {
  try {
    if (!req.tenantId && req.userRole !== "SUPER_ADMIN") throw new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required for this resource.");
    res.json({ success: true, data: await getEffectiveChannelAvailability(req.tenantId) });
  } catch (error) { next(error); }
});

adminChannelAvailabilityRouter.get("/", requirePlatformCapability(PlatformCapabilities.READ), async (_req, res, next) => {
  try { res.json({ success: true, data: await getGlobalChannelAvailability() }); } catch (error) { next(error); }
});

const patchSchema = z.object({
  channels: z.object({ WHATSAPP: z.boolean().optional(), INSTAGRAM: z.boolean().optional(), FACEBOOK: z.boolean().optional(), WEBCHAT: z.boolean().optional(), TELEGRAM: z.boolean().optional() })
    .strict().refine(value => Object.keys(value).length > 0, "Choose at least one channel."),
  expectedUpdatedAt: z.string().datetime().nullable(),
}).strict();

adminChannelAvailabilityRouter.patch("/", requirePlatformCapability(PlatformCapabilities.OPERATIONS_MUTATE), async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Return to your platform session to change channel availability.");
    const input = patchSchema.parse(req.body);
    const data = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('platform-channel-availability', 0))`;
      const current = await getGlobalChannelAvailability(tx);
      if (current.updatedAt !== input.expectedUpdatedAt) throw new ApiError(ErrorCodes.CONFLICT, 409, "Channel availability changed. Refresh before saving.");
      const supported = current.channels;
      await tx.platformSetting.upsert({ where: { id: "platform" }, create: { id: "platform", channelAvailability: JSON.stringify({ ...supported, ...input.channels }) }, update: { channelAvailability: JSON.stringify({ ...supported, ...input.channels }) }, select: { id: true } });
      const updated = await getGlobalChannelAvailability(tx);
      await logAudit({ tenantId: null, userId: req.userId!, action: "UPDATE", resource: "ChannelAvailability", resourceId: "platform", oldValues: current.channels, newValues: updated.channels, ...extractRequestMeta(req) }, tx);
      return updated;
    });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

export default router;
