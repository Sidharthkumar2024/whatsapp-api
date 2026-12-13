import { Router, type NextFunction, type Request, type Response } from "express";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getApiUrl } from "../services/platformSettings.service";
import {
  completeYouTubeOAuth, startYouTubeOAuth, youtubeOAuthEnabled, youtubeOAuthRedirect,
  YOUTUBE_OAUTH_NONCE, YOUTUBE_OAUTH_TTL_SECONDS,
} from "../services/socialYouTubeOAuth.service";

const router = Router();
const cookieName = (state: string, secure: boolean) => `${secure ? "__Host-" : ""}nx_youtube_oauth_${state}`;

router.get("/callback", async (req: Request, res: Response, next: NextFunction) => {
  res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
  let outcome: "connected" | "error" = "error";
  let commentAccess = false;
  let liveChatAccess = false;
  try {
    const { code, state } = req.query;
    if (!req.query.error && typeof code === "string" && typeof state === "string" && YOUTUBE_OAUTH_NONCE.test(state)) {
      const apiUrl = new URL(await getApiUrl());
      const localHttp = process.env.NODE_ENV !== "production" && apiUrl.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(apiUrl.hostname);
      // Deployed HTTPS must retain __Host isolation from sibling-domain cookies.
      const expectedName = cookieName(state, !localHttp);
      const matches = (req.headers.cookie ?? "").split(";").map(part => part.trim().split("=")).filter(([name]) => name === expectedName);
      if (matches.length === 1 && YOUTUBE_OAUTH_NONCE.test(matches[0][1] ?? "")) {
        const [name, browserNonce] = matches[0];
        res.clearCookie(name, { httpOnly: true, secure: name.startsWith("__Host-"), sameSite: "lax", path: "/" });
        const result = await completeYouTubeOAuth({ state, browserNonce, code });
        await logAudit({ tenantId: result.tenantId, userId: result.userId, action: "UPDATE", resource: "SocialAccount", resourceId: result.accountId, newValues: { platform: "YOUTUBE", authMethod: "OAUTH" }, ...extractRequestMeta(req) });
        outcome = "connected";
        commentAccess = "commentAccess" in result && result.commentAccess === true;
        liveChatAccess = "liveChatAccess" in result && result.liveChatAccess === true;
      }
    }
  } catch {
    // OAuth codes, browser nonces and provider errors never appear in the return URL.
  }
  try {
    res.redirect(await (commentAccess ? youtubeOAuthRedirect(outcome, true) : youtubeOAuthRedirect(outcome, false, liveChatAccess)));
  } catch (error) {
    next(error);
  }
});

router.use(requireAuth, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE));

router.get("/enabled", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: { enabled: await youtubeOAuthEnabled() } });
  } catch (error) {
    next(error);
  }
});

router.post("/start", async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "End impersonation before connecting YouTube.");
    const started = await startYouTubeOAuth({ tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion ?? 0, platformSessionId: req.platformSessionId });
    res.cookie(cookieName(started.state, started.secure), started.browserNonce, { httpOnly: true, secure: started.secure, sameSite: "lax", path: "/", maxAge: YOUTUBE_OAUTH_TTL_SECONDS * 1000 });
    res.set("Cache-Control", "no-store").json({ success: true, data: { authorizationUrl: started.authorizationUrl } });
  } catch (error) {
    next(error);
  }
});

export default router;
