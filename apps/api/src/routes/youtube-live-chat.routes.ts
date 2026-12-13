import { Router, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission, requirePlatformRequestPolicy } from "../middleware/rbac";
import { assertSocialCommentActor } from "../services/socialCommentActor.service";
import { youtubeLiveRuleSchema, youtubeLiveSettingsSchema, matchYouTubeLiveRule } from "../services/youtubeLiveChatCore";
import { handoffYouTubeLiveReceipt, saveYouTubeLiveSettings, youtubeLiveOverview } from "../services/youtubeLiveChat.service";
import { startYouTubeOAuth, YOUTUBE_OAUTH_TTL_SECONDS } from "../services/socialYouTubeOAuth.service";
import { extractRequestMeta } from "../services/audit.service";
const router = Router();
router.use(requireAuth, requirePlatformRequestPolicy, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE));
const actor = (req: RequestWithAuth) => ({ tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion, platformSessionId: req.platformSessionId });
const key = (value: unknown) => z.string().trim().min(1).max(200).parse(value);
function effect(req: RequestWithAuth) { if (req.impersonating || req.actorUserId) throw new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Use your own workspace account to configure YouTube live replies."); }
router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { res.set("Cache-Control", "no-store").json({ success: true, data: await youtubeLiveOverview(actor(req)) }); } catch (error) { next(error); }
});
router.put("/accounts/:accountId/settings", async (req: RequestWithAuth, res, next) => {
  try { effect(req); const data = await saveYouTubeLiveSettings(actor(req), key(req.params.accountId), youtubeLiveSettingsSchema.parse(req.body), extractRequestMeta(req)); res.json({ success: true, data }); } catch (error) { next(error); }
});
router.post("/preview", async (req: RequestWithAuth, res, next) => {
  try { await assertSocialCommentActor(actor(req), undefined, true, false); const input = z.object({ rules: z.array(youtubeLiveRuleSchema).max(20), text: z.string().max(40_000) }).strict().parse(req.body);
    const matched = matchYouTubeLiveRule(input.rules, input.text); res.json({ success: true, data: { matched: matched?.key ?? null, replyText: matched?.replyText ?? null, sent: false } }); } catch (error) { next(error); }
});
router.post("/receipts/:receiptId/handoff", async (req: RequestWithAuth, res, next) => {
  try { effect(req); res.json({ success: true, data: await handoffYouTubeLiveReceipt(actor(req), key(req.params.receiptId), extractRequestMeta(req)) }); } catch (error) { next(error); }
});
router.post("/accounts/:accountId/authorize", async (req: RequestWithAuth, res, next) => {
  try { effect(req); const result = await startYouTubeOAuth({ ...actor(req), authSessionVersion: req.authSessionVersion ?? 0 }, { liveChatAccountId: key(req.params.accountId) });
    res.cookie(`${result.secure ? "__Host-" : ""}nx_youtube_oauth_${result.state}`, result.browserNonce, { httpOnly: true, secure: result.secure, sameSite: "lax", path: "/", maxAge: YOUTUBE_OAUTH_TTL_SECONDS * 1000 });
    res.set("Cache-Control", "no-store").json({ success: true, data: { authorizationUrl: result.authorizationUrl } }); } catch (error) { next(error); }
});
export default router;
