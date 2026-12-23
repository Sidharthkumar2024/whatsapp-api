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
import { getApiUrl } from "../services/platformSettings.service";
import {
  adsOAuthCookieName,
  adsOAuthRedirect,
  chooseMetaAdAccount,
  getMetaAdAccountChoices,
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

const COOKIE = { httpOnly: true, sameSite: "lax", path: "/" } as const;
/** Hands the browser its half of the sign-in; the page only gets the link. */
function sendStart(res: Response, started: Awaited<ReturnType<typeof startMetaAdsOAuth>>) {
  res.cookie(adsOAuthCookieName(started.state, started.secure), started.browserNonce, { ...COOKIE, secure: started.secure, maxAge: started.expiresInSeconds * 1000 });
  res.set("Cache-Control", "no-store").json({ success: true, data: { authorizationUrl: started.authorizationUrl, expiresInSeconds: started.expiresInSeconds } });
}
async function takeBrowserNonce(req: Request, res: Response, state: string): Promise<string> {
  const secure = (await getApiUrl()).startsWith("https:");
  const name = adsOAuthCookieName(state, secure);
  const found = (req.headers.cookie ?? "").split(";").map((part) => part.trim().split("=")).filter(([key]) => key === name);
  res.clearCookie(name, { ...COOKIE, secure });
  return found.length === 1 ? found[0][1] ?? "" : "";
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
      const result = await completeMetaAdsOAuth({ code, state, browserNonce: await takeBrowserNonce(req, res, state) });
      if (!result.connectionId) return res.redirect(await adsOAuthRedirect("meta", result.outcome));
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
      const result = await completeGoogleAdsOAuth({ code, state, browserNonce: await takeBrowserNonce(req, res, state) });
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
        .object({ adAccountId: z.string().trim().min(1).max(64).optional() })
        .parse(req.body);
      const result = await startMetaAdsOAuth({
        tenantId: req.tenantId!,
        userId: req.userId!,
        adAccountId: body.adAccountId,
      });
      sendStart(res, result);
    } catch (error) {
      next(error);
    }
  },
);

// The list is kept for the person who signed in, for ten minutes.
router.get("/meta/accounts", requirePermission(Permissions.META_ADS_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await getMetaAdAccountChoices(req.tenantId!, req.userId!) });
  } catch (error) { next(error); }
});

router.post("/meta/accounts", requirePermission(Permissions.META_ADS_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { adAccountId } = z.object({ adAccountId: z.string().regex(/^\d{1,30}$/) }).strict().parse(req.body);
    const connection = await chooseMetaAdAccount(req.tenantId!, req.userId!, adAccountId);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "MetaAdsOAuthConnection", resourceId: connection.id,
      newValues: { authMethod: "OAUTH", adAccountId }, ...extractRequestMeta(req) });
    res.json({ success: true, data: { adAccountId: connection.adAccountId } });
  } catch (error) { next(error); }
});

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
      sendStart(res, result);
    } catch (error) {
      next(error);
    }
  },
);

export default router;
