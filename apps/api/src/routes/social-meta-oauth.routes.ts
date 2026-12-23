import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import { getApiUrl, getWebUrl } from "../services/platformSettings.service";
import { completeMetaConnect, getMetaConnectAttempt, metaConnectReadiness, selectMetaConnectAsset, startMetaConnect,
  META_CONNECT_NONCE, META_CONNECT_TTL_SECONDS, type MetaConnectActor } from "../services/socialMetaOAuth.service";

const router = Router();
const cookieName = (state: string, secure: boolean) => `${secure ? "__Host-" : ""}nx_meta_connect_${state}`;
const actor = (req: RequestWithAuth): MetaConnectActor => ({ tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion ?? 0,
  ...(req.platformSessionId && { platformSessionId: req.platformSessionId }) });

router.use((_req, res, next) => { res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer"); next(); });
router.get("/callback", async (req: Request, res, next) => {
  try {
    const { state, code, error } = req.query;
    if (typeof state !== "string" || !META_CONNECT_NONCE.test(state)) throw new Error("Invalid callback");
    const apiUrl = new URL(await getApiUrl());
    const localHttp = process.env.NODE_ENV !== "production" && apiUrl.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(apiUrl.hostname);
    // HTTPS accepts only the browser-enforced host cookie. A sibling domain
    // must never supply the development cookie as a weaker substitute.
    const expectedName = cookieName(state, !localHttp);
    const matches = (req.headers.cookie ?? "").split(";").map(part => part.trim().split("=")).filter(([name]) => name === expectedName);
    if (matches.length !== 1) throw new Error("Invalid browser binding");
    const [name, browserNonce] = matches[0];
    res.clearCookie(name, { httpOnly: true, secure: name.startsWith("__Host-"), sameSite: "lax", path: "/" });
    const redirect = await completeMetaConnect({ state, browserNonce, ...(typeof code === "string" && { code }), denied: Boolean(error) });
    res.redirect(redirect);
  } catch {
    try { res.redirect(new URL("/social?metaConnectError=1", await getWebUrl()).toString()); } catch (error) { next(error); }
  }
});

router.use(requireAuth, requireTenantScope);
/** Messages follow team management, like the rest of the inbox setup; posts need publishing access. */
const mayConnect = (req: RequestWithAuth, res: Response, next: NextFunction) =>
  requirePermission(req.body?.purpose === "inbox" ? Permissions.TEAM_MANAGE : Permissions.SOCIAL_MANAGE)(req, res, next);
/** Reads: either kind may look. The service then checks the attempt's own purpose. */
const mayRead = (req: RequestWithAuth, res: Response, next: NextFunction) =>
  requirePermission(Permissions.SOCIAL_MANAGE)(req, res, error => error ? requirePermission(Permissions.TEAM_MANAGE)(req, res, next) : next());
router.get("/readiness", mayRead, async (_req, res, next) => {
  try { res.json({ success: true, data: await metaConnectReadiness() }); } catch (error) { next(error); }
});
router.post("/start", mayConnect, async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "End impersonation before connecting a Meta account.");
    const body = z.object({ platform: z.enum(["FACEBOOK", "INSTAGRAM"]), returnTo: z.enum(["social", "channels", "instagram"]).optional(), purpose: z.enum(["publish", "inbox"]).optional() }).strict().parse(req.body);
    const started = await startMetaConnect(actor(req), body.platform, body.returnTo, body.purpose);
    res.cookie(cookieName(started.state, started.secure), started.browserNonce, { httpOnly: true, secure: started.secure, sameSite: "lax", path: "/", maxAge: META_CONNECT_TTL_SECONDS * 1000 });
    res.json({ success: true, data: { authorizationUrl: started.authorizationUrl, attemptId: started.attemptId, expiresInSeconds: started.expiresInSeconds } });
  } catch (error) { next(error); }
});
router.get("/attempts/:id", mayRead, async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await getMetaConnectAttempt(actor(req), req.params.id) }); } catch (error) { next(error); }
});
router.post("/attempts/:id/select", mayRead, async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "End impersonation before connecting a Meta account.");
    const body = z.object({ assetId: z.string().regex(/^[1-9][0-9]{0,39}$/) }).strict().parse(req.body);
    const result = await selectMetaConnectAsset(actor(req), req.params.id, body.assetId, extractRequestMeta(req));
    res.json({ success: true, data: result });
  } catch (error) { next(error); }
});
export default router;
