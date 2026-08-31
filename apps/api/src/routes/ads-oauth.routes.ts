import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import {
  RequestWithAuth,
  requireAuth,
  requireTenantScope,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  adsOAuthRedirect,
  completeGoogleAdsOAuth,
  completeMetaAdsOAuth,
  getAdsOAuthReadiness,
  startGoogleAdsOAuth,
  startMetaAdsOAuth,
} from "../services/adsOAuth.service";

const router = Router();

async function callbackFailure(
  provider: "meta" | "google",
  res: Response,
) {
  return res.redirect(await adsOAuthRedirect(provider, "error"));
}

// Provider callbacks are public. The one-time, expiring, tenant-bound state is
// the authorization boundary; callbacks never trust a tenant/user query param.
router.get(
  "/meta/callback",
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      if (req.query.error) return callbackFailure("meta", res);
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      if (!code || !state) return callbackFailure("meta", res);
      const result = await completeMetaAdsOAuth({ code, state });
      await logAudit({
        tenantId: result.tenantId,
        userId: result.userId,
        action: "UPDATE",
        resource: "MetaAdsOAuthConnection",
        resourceId: result.connectionId,
        newValues: { authMethod: "OAUTH" },
        ...extractRequestMeta(req),
      });
      return res.redirect(await adsOAuthRedirect("meta", "success"));
    } catch {
      return callbackFailure("meta", res);
    }
  },
);

router.get(
  "/google/callback",
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      if (req.query.error) return callbackFailure("google", res);
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      if (!code || !state) return callbackFailure("google", res);
      const result = await completeGoogleAdsOAuth({ code, state });
      await logAudit({
        tenantId: result.tenantId,
        userId: result.userId,
        action: "UPDATE",
        resource: "GoogleAdsOAuthConnection",
        resourceId: result.connectionId,
        newValues: { authMethod: "OAUTH" },
        ...extractRequestMeta(req),
      });
      return res.redirect(await adsOAuthRedirect("google", "success"));
    } catch {
      return callbackFailure("google", res);
    }
  },
);

router.use(requireAuth, requireTenantScope);

router.get(
  "/readiness",
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getAdsOAuthReadiness() });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/meta/start",
  requirePermission(Permissions.META_ADS_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({ adAccountId: z.string().trim().min(1).max(64) })
        .parse(req.body);
      const result = await startMetaAdsOAuth({
        tenantId: req.tenantId!,
        userId: req.userId!,
        adAccountId: body.adAccountId,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/google/start",
  requirePermission(Permissions.GOOGLE_ADS_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({
          customerId: z.string().trim().min(1).max(20),
          loginCustomerId: z.string().trim().max(20).optional(),
        })
        .parse(req.body);
      const result = await startGoogleAdsOAuth({
        tenantId: req.tenantId!,
        userId: req.userId!,
        ...body,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
