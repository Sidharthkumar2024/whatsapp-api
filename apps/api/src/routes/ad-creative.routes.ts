import express, { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { AD_CREATIVE_MAX_BYTES, generateAdCreativeVariants, getAdCreativeCapabilities } from "../services/adCreative.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.META_ADS_MANAGE), requireFeature("aiStudio"), requireFeature("adsIntegration"));
router.use((req: RequestWithAuth, _res: Response, next: NextFunction) => {
  if (req.actorUserId || req.impersonating) return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "AI image creative is unavailable during a support session."));
  next();
});
router.get("/capabilities", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await getAdCreativeCapabilities(req.tenantId!) }); } catch (error) { next(error); }
});
const limiter = redisRateLimit({ name: "ad-creative-variants", windowMs: 60_000, max: 3, key: req => (req as RequestWithAuth).tenantId! });
const query = z.object({ format: z.enum(["FEED", "STORY", "SQUARE"]) }).strict();
const briefSchema = z.string().trim().min(5).max(1200);
router.post("/variants", limiter, express.raw({ type: ["image/jpeg", "image/png"], limit: AD_CREATIVE_MAX_BYTES }), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { format } = query.parse(req.query);
    const encodedBrief = req.header("X-Nexa-Creative-Brief");
    if (!encodedBrief || encodedBrief.length > 10800) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a creative brief between 5 and 1200 characters.");
    let decodedBrief: string;
    try { decodedBrief = decodeURIComponent(encodedBrief); } catch { throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The creative brief could not be read. Enter it again."); }
    const brief = briefSchema.parse(decodedBrief);
    const mimeType = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (!Buffer.isBuffer(req.body) || !["image/jpeg", "image/png"].includes(mimeType)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Upload raw JPEG or PNG image bytes.");
    const result = await generateAdCreativeVariants({ tenantId: req.tenantId!, userId: req.userId!, image: req.body, mimeType, format, brief });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "AdCreativeVariants", newValues: { model: result.model, format, variantIds: result.variants.map(item => item.id), count: result.variants.length }, ...extractRequestMeta(req) });
    res.status(201).set("Cache-Control", "private, no-store").json({ success: true, data: result });
  } catch (error) { next(error); }
});
export default router;
