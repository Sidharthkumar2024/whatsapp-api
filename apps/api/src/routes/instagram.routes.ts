// ============================================================================
// Instagram automation — account connection + keyword auto-reply rules.
// Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { assertManualConnectAllowed } from "../lib/manualConnect";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  IG_MATCH_TYPES,
  IG_REPLY_VIA,
  IG_TRIGGERS,
  createRule,
  deleteRule,
  disconnectAccount,
  getAccount,
  listRules,
  parseInstagramWebhook,
  previewMatch,
  processInstagramEvents,
  updateRule,
  upsertAccount,
} from "../services/instagram.service";
import { COMMENT_PLATFORMS, handleCommentEvents, listCommentReplies, listRecentPosts, parseInstagramComments } from "../services/commentAutomation.service";
import { getCommentAutomationSummary } from "../services/commentAutomationSummary.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { verifyMetaSignature } from "../services/whatsappWebhook.service";
import { getMetaAppCredentials } from "../services/platformSettings.service";
import { COMMENT_CONTINUATION_TYPES, COMMENT_MODERATION_CAPABILITIES } from "../services/commentAutomationOptions";
import { listCommentContinuationTargets, type CommentNativeTargetType } from "../services/commentContinuation.service";
import { getEffectiveChannelAvailability } from "../services/channelAvailability.service";

const router = Router();

// --- PUBLIC webhook (Meta calls this; no auth) ---
// Verification handshake: echo hub.challenge when the verify token matches.
router.get("/webhook", async (req, res) => {
  const { getMetaWebhookVerifyToken } = await import(
    "../services/platformSettings.service"
  );
  const verifyToken =
    process.env.IG_VERIFY_TOKEN || (await getMetaWebhookVerifyToken());
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === verifyToken) {
    res.status(200).send(String(req.query["hub.challenge"] ?? ""));
    return;
  }
  res.sendStatus(403);
});

/** ADR-095: reject anything Meta didn't sign (same rule as the WhatsApp webhook). */
async function signedByMeta(req: Request): Promise<boolean> {
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const signature = req.headers["x-hub-signature-256"] as string | undefined;
  const secret = (await getMetaAppCredentials()).appSecret ?? undefined;
  return verifyMetaSignature(rawBody, signature, { secret });
}

// Inbound DM/comment events. Unsigned payloads get 403; signed ones are
// acknowledged after persistence, so a failed ingestion can retry. Comments
// go to Comment to DM (one reply per comment); DMs keep the DM rules path.
router.post("/webhook", async (req: Request, res) => {
  try {
    if (!(await signedByMeta(req))) { res.sendStatus(403); return; }
    const dms = parseInstagramWebhook(req.body).filter((event) => event.trigger === "DM");
    if (dms.length > 0) await processInstagramEvents(dms);
    const comments = parseInstagramComments(req.body);
    if (comments.length > 0) await handleCommentEvents(comments);
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

// --- GATED (tenant-scoped config) ---
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const accountSchema = z.object({
  username: z.string().trim().max(80).nullable().optional(),
  igUserId: z.string().trim().max(64).nullable().optional(),
  pageId: z.string().trim().max(64).nullable().optional(),
  accessToken: z.string().trim().max(400).nullable().optional(),
  connected: z.boolean().optional(),
});

const ruleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: z.enum(IG_TRIGGERS).optional(),
  replyVia: z.enum(IG_REPLY_VIA).optional(),
  matchType: z.enum(IG_MATCH_TYPES).optional(),
  keywords: z.array(z.string().max(60)).max(50).optional(),
  responseText: z.string().trim().min(1).max(2000),
  enabled: z.boolean().optional(),
  order: z.number().int().optional(),
  // ADR-095 comment rules.
  platform: z.enum(COMMENT_PLATFORMS).optional(),
  postIds: z.array(z.string().trim().regex(/^[A-Za-z0-9_]{1,64}$/)).max(20).optional(),
  publicReply: z.string().trim().max(500).nullable().optional(),
  publicReplyVariants: z.array(z.string().trim().min(1).max(500)).max(4).optional(),
  oncePerSender: z.boolean().optional(),
  intent: z.string().trim().max(300).nullable().optional(),
  waNumberId: z.string().cuid().nullable().optional(),
  waText: z.string().trim().max(200).nullable().optional(),
  continuationType: z.enum(COMMENT_CONTINUATION_TYPES).optional(),
  continuationTargetId: z.string().cuid().nullable().optional(),
  autoHide: z.boolean().optional(),
  autoLike: z.boolean().optional(),
});
const ruleUpdateSchema = ruleSchema.partial();
const testSchema = z.object({
  text: z.string().max(2000),
  trigger: z.enum(IG_TRIGGERS),
});

async function requireContinuationPermission(req: RequestWithAuth, res: Response, type: string | null | undefined): Promise<void> {
  if (!type || type === "NONE") return;
  await new Promise<void>((resolve, reject) => requirePermission(type === "AI_AGENT" ? Permissions.AI_AGENT_MANAGE : Permissions.FLOW_PUBLISH)(req, res, error => error ? reject(error) : resolve()));
}

router.get("/rules/capabilities", async (req: RequestWithAuth, res, next) => {
  try {
    const { channels } = await getEffectiveChannelAvailability(req.tenantId!);
    res.json({ success: true, data: {
      platforms: (["INSTAGRAM", "FACEBOOK"] as const).map(platform => ({ platform, available: channels[platform], ...COMMENT_MODERATION_CAPABILITIES[platform] })),
      continuation: { requiresUserReply: true, replyWindowHours: 24, privateReplyMaxAgeDays: 7, types: COMMENT_CONTINUATION_TYPES },
    } });
  } catch (error) { next(error); }
});

router.get("/rules/continuation-targets", async (req: RequestWithAuth, res, next) => {
  try {
    const type = z.enum(["AI_AGENT", "VISUAL_FLOW"]).parse(req.query.type) as CommentNativeTargetType;
    await requireContinuationPermission(req, res, type);
    res.json({ success: true, data: await listCommentContinuationTargets(req.tenantId!, type) });
  } catch (error) { next(error); }
});

router.get("/account", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getAccount(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/account", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = accountSchema.parse(req.body);
    if (body.connected !== false || body.accessToken) assertManualConnectAllowed();
    const data = await upsertAccount(req.tenantId!, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "InstagramAccount", resourceId: req.tenantId!,
      newValues: { igUserId: data.igUserId, connected: data.connected }, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/account/disconnect", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await disconnectAccount(req.tenantId!);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "InstagramAccount", resourceId: req.tenantId!,
      newValues: { connected: false }, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/rules/summary", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await getCommentAutomationSummary(req.tenantId!);
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get("/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listRules(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.post("/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = ruleSchema.parse(req.body);
    await requireContinuationPermission(req, res, body.continuationType);
    const data = await createRule(req.tenantId!, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "InstagramAutoReply", resourceId: data.id, ...extractRequestMeta(req), newValues: { trigger: data.trigger, matchType: data.matchType, platform: data.platform, continuationType: data.continuationType, continuationTargetId: data.continuationTargetId, autoHide: data.autoHide, autoLike: data.autoLike } });
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch("/rules/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = ruleUpdateSchema.parse(req.body);
    const current = await prisma.instagramAutoReply.findFirst({ where: { id: req.params.id, tenantId: req.tenantId! }, select: { continuationType: true } });
    await requireContinuationPermission(req, res, current?.continuationType);
    await requireContinuationPermission(req, res, body.continuationType);
    const data = await updateRule(req.tenantId!, req.params.id, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "InstagramAutoReply", resourceId: data.id, ...extractRequestMeta(req), newValues: { enabled: data.enabled, trigger: data.trigger, matchType: data.matchType, continuationType: data.continuationType, continuationTargetId: data.continuationTargetId, autoHide: data.autoHide, autoLike: data.autoLike } });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.delete("/rules/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const current = await prisma.instagramAutoReply.findFirst({ where: { id: req.params.id, tenantId: req.tenantId! }, select: { continuationType: true } });
    await requireContinuationPermission(req, res, current?.continuationType);
    await deleteRule(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "InstagramAutoReply", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (err) {
    next(err);
  }
});

// Recent comment replies and how they went (ADR-095).
router.get("/posts", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const platform = z.enum(["INSTAGRAM", "FACEBOOK"]).parse(req.query.platform);
    const data = await listRecentPosts(req.tenantId!, platform);
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get("/comment-replies", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const limit = z.coerce.number().int().min(1).max(50).default(20).parse(req.query.limit);
    res.json({ success: true, data: await listCommentReplies(req.tenantId!, limit) });
  } catch (err) {
    next(err);
  }
});

router.post("/rules/test", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { text, trigger } = testSchema.parse(req.body);
    res.json({ success: true, data: await previewMatch(req.tenantId!, text, trigger) });
  } catch (err) {
    next(err);
  }
});

export default router;
