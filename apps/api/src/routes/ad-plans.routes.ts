import { Router, type NextFunction } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta } from "../services/audit.service";
import { AD_PLAN_PLATFORMS, createAdPlan, deleteAdPlan, getAdPlan, listAdPlans, updateAdPlan } from "../services/adPlan.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("adsIntegration"));
router.use((req: RequestWithAuth, _res, next: NextFunction) => {
  if (req.method !== "GET" && (req.impersonating || req.actorUserId)) return next(new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Use your own workspace account to edit advertising plans."));
  next();
});
const id = z.string().cuid();
const actor = (req: RequestWithAuth) => ({ tenantId: req.tenantId!, userId: req.userId!, ...extractRequestMeta(req) });
router.get("/", async (req: RequestWithAuth, res, next) => {
  try {
    const { platform } = z.object({ platform: z.enum(AD_PLAN_PLATFORMS).optional() }).strict().parse(req.query);
    res.set("Cache-Control", "no-store").json({ success: true, data: await listAdPlans(actor(req), platform) });
  } catch (error) { next(error); }
});
router.get("/:id", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "no-store").json({ success: true, data: await getAdPlan(actor(req), id.parse(req.params.id)) }); }
  catch (error) { next(error); }
});
router.post("/", async (req: RequestWithAuth, res, next) => {
  try { res.status(201).set("Cache-Control", "no-store").json({ success: true, data: await createAdPlan(actor(req), req.body) }); }
  catch (error) { next(error); }
});
router.patch("/:id", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "no-store").json({ success: true, data: await updateAdPlan(actor(req), id.parse(req.params.id), req.body) }); }
  catch (error) { next(error); }
});
router.delete("/:id", async (req: RequestWithAuth, res, next) => {
  try {
    const { expectedRevision } = z.object({ expectedRevision: z.coerce.number().int().min(1).max(2_147_483_646) }).strict().parse(req.query);
    res.set("Cache-Control", "no-store").json({ success: true, data: await deleteAdPlan(actor(req), id.parse(req.params.id), expectedRevision) });
  } catch (error) { next(error); }
});
export default router;
