import { Router, type NextFunction, type Request, type Response } from "express";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  completeLinkedInOAuth, startLinkedInOAuth, linkedinOAuthEnabled, linkedinOAuthRedirect,
  LINKEDIN_OAUTH_NONCE, LINKEDIN_OAUTH_TTL_SECONDS,
} from "../services/socialLinkedInOAuth.service";

const router = Router();
const cookieName = (state: string, secure: boolean) => `${secure ? "__Host-" : ""}nx_linkedin_oauth_${state}`;

router.get("/callback", async (req: Request, res: Response, next: NextFunction) => {
  res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
  let outcome: "connected" | "error" = "error";
  try {
    const { code, state, error } = req.query;
    if (typeof state === "string" && LINKEDIN_OAUTH_NONCE.test(state)) {
      const names = [cookieName(state, true), cookieName(state, false)];
      const matches = (req.headers.cookie ?? "").split(";").map(part => part.trim().split("=")).filter(([name]) => names.includes(name));
      if (matches.length === 1) {
        const [name, browserNonce] = matches[0];
        res.clearCookie(name, { httpOnly: true, secure: name.startsWith("__Host-"), sameSite: "lax", path: "/" });
        if (!error && typeof code === "string" && LINKEDIN_OAUTH_NONCE.test(browserNonce ?? "")) {
          const result = await completeLinkedInOAuth({ state, browserNonce, code });
          await logAudit({
            tenantId: result.tenantId, userId: result.userId, action: "UPDATE", resource: "SocialAccount",
            resourceId: result.accountId, newValues: { platform: "LINKEDIN", authMethod: "OAUTH" }, ...extractRequestMeta(req),
          });
          outcome = "connected";
        }
      }
    }
  } catch {
    // Only a fixed outcome crosses back to the platform web origin.
  }
  try {
    res.redirect(await linkedinOAuthRedirect(outcome));
  } catch (error) {
    next(error);
  }
});

router.use(requireAuth, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE));

router.get("/enabled", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: { enabled: await linkedinOAuthEnabled() } });
  } catch (error) {
    next(error);
  }
});

router.post("/start", async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "End impersonation before connecting LinkedIn.");
    const started = await startLinkedInOAuth({
      tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion ?? 0,
      ...(req.platformSessionId && { platformSessionId: req.platformSessionId }),
    });
    res.cookie(cookieName(started.state, started.secure), started.browserNonce, {
      httpOnly: true, secure: started.secure, sameSite: "lax", path: "/", maxAge: LINKEDIN_OAUTH_TTL_SECONDS * 1000,
    });
    res.set("Cache-Control", "no-store").json({ success: true, data: { authorizationUrl: started.authorizationUrl } });
  } catch (error) {
    next(error);
  }
});

export default router;
