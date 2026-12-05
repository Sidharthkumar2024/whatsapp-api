import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission, requirePlatformRequestPolicy } from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import { assertSocialCommentActor } from "../services/socialCommentActor.service";
import { matchesSocialComment, socialCommentRuleSchema, socialCommentSettingsSchema } from "../services/socialCommentCore";
import { deleteSocialCommentData, handoffSocialComment, saveSocialCommentRule, saveSocialCommentSettings, socialCommentOverview } from "../services/socialCommentAutomation.service";
import { startYouTubeOAuth, YOUTUBE_OAUTH_TTL_SECONDS } from "../services/socialYouTubeOAuth.service";

const router = Router();
router.use(requireAuth, requirePlatformRequestPolicy, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE));
const actor = (req: RequestWithAuth) => ({ tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion, platformSessionId: req.platformSessionId });
function effect(req: RequestWithAuth) {
  if (req.impersonating || req.actorUserId) throw new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Use your own workspace account to configure public replies.");
}
const key = (value: unknown) => z.string().trim().min(1).max(200).parse(value);
router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { res.set("Cache-Control", "no-store").json({ success: true, data: await socialCommentOverview(actor(req)) }); } catch (error) { next(error); }
});
router.put("/accounts/:accountId/settings", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { effect(req); const accountId = key(req.params.accountId); const data = await saveSocialCommentSettings(actor(req), accountId, socialCommentSettingsSchema.parse(req.body), extractRequestMeta(req));
    res.json({ success: true, data }); } catch (error) { next(error); }
});
router.post("/accounts/:accountId/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { effect(req); const data = await saveSocialCommentRule(actor(req), key(req.params.accountId), null, socialCommentRuleSchema.parse(req.body), extractRequestMeta(req));
    res.status(201).json({ success: true, data: { id: data.id } }); } catch (error) { next(error); }
});
router.patch("/accounts/:accountId/rules/:ruleId", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { effect(req); const data = await saveSocialCommentRule(actor(req), key(req.params.accountId), key(req.params.ruleId), socialCommentRuleSchema.parse(req.body), extractRequestMeta(req));
    res.json({ success: true, data }); } catch (error) { next(error); }
});
router.post("/test", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { await assertSocialCommentActor(actor(req));
    const data = z.object({ rule: socialCommentRuleSchema, text: z.string().max(40_000) }).strict().parse(req.body);
    const matches = matchesSocialComment({ ...data.rule, enabled: true }, data.text);
    res.json({ success: true, data: { matches, replyText: matches ? data.rule.replyText : null, sent: false } });
  } catch (error) { next(error); }
});
router.post("/receipts/:receiptId/handoff", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { effect(req); const id = key(req.params.receiptId); await handoffSocialComment(actor(req), id, extractRequestMeta(req));
    res.json({ success: true, data: { handled: true } }); } catch (error) { next(error); }
});
router.delete("/accounts/:accountId/data", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { effect(req); const id = key(req.params.accountId); await deleteSocialCommentData(actor(req), id, extractRequestMeta(req));
    res.json({ success: true, data: { deleted: true, nativeCommentsDeleted: false } }); } catch (error) { next(error); }
});
router.post("/accounts/:accountId/authorize", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { effect(req); const result = await startYouTubeOAuth({ ...actor(req), authSessionVersion: req.authSessionVersion ?? 0 }, { commentAccountId: key(req.params.accountId) });
    const cookie = `${result.secure ? "__Host-" : ""}nx_youtube_oauth_${result.state}`;
    res.cookie(cookie, result.browserNonce, { httpOnly: true, secure: result.secure, sameSite: "lax", path: "/", maxAge: YOUTUBE_OAUTH_TTL_SECONDS * 1000 });
    res.set("Cache-Control", "no-store").json({ success: true, data: { authorizationUrl: result.authorizationUrl } });
  } catch (error) { next(error); }
});
export default router;
