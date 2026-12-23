import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { channelProviderMessageId } from "../lib/channelMessageIdentity";
import { getNativeAccountFingerprint } from "./aiAgentChannelBinding.service";
import type { EnhancedCommentOptions } from "./commentAutomationOptions";
import { isNativeFlowCompatible } from "./flow/nativeFlowCapabilities";
import { getTenantFeatures } from "./features.service";
import { CHANNEL_FEATURE_KEYS } from "./channelAvailability.service";

export type CommentNativeTargetType = "AI_AGENT" | "VISUAL_FLOW";
type SocialChannel = "INSTAGRAM" | "FACEBOOK";
type TargetDb = Pick<Prisma.TransactionClient, "aiAgentChannelBinding" | "nativeFlowBinding" | "instagramAccount" | "socialAccount" | "tenant">;
type ContinuationDb = TargetDb & Pick<Prisma.TransactionClient, "commentContinuation" | "instagramAutoReply" | "message" | "$executeRaw">;

export async function nativeCommentTargetAvailable(db: TargetDb, tenantId: string, channel: SocialChannel, accountId: string, type: CommentNativeTargetType, targetId: string): Promise<boolean> {
  const features = await getTenantFeatures(tenantId);
  if (features[CHANNEL_FEATURE_KEYS[channel]] !== true || features[type === "AI_AGENT" ? "aiAgents" : "flows"] !== true) return false;
  if (!await getNativeAccountFingerprint(tenantId, channel, accountId, db)) return false;
  const tenant = await db.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!tenant) return false;
  if (type === "AI_AGENT") return Boolean(await db.aiAgentChannelBinding.findFirst({
    where: { tenantId, channel, accountId, agentId: targetId, enabled: true, agent: { tenantId, status: "ACTIVE" } }, select: { id: true },
  }));
  const binding = await db.nativeFlowBinding.findFirst({
    where: { tenantId, channel, accountId, flowId: targetId, enabled: true, flow: { tenantId, isActive: true, isPublished: true } }, select: { flow: { select: { nodes: true, trigger: true } } },
  });
  return Boolean(binding && isNativeFlowCompatible(binding.flow, channel));
}

export async function listCommentContinuationTargets(tenantId: string, type: CommentNativeTargetType, db: TargetDb = prisma) {
  const rows = type === "AI_AGENT"
    ? (await db.aiAgentChannelBinding.findMany({ where: { tenantId, enabled: true, channel: { in: ["INSTAGRAM", "FACEBOOK"] }, agent: { tenantId, status: "ACTIVE" } },
      select: { channel: true, accountId: true, agent: { select: { id: true, name: true } } } })).map(row => ({ id: row.agent.id, name: row.agent.name, channel: row.channel as SocialChannel, accountId: row.accountId }))
    : (await db.nativeFlowBinding.findMany({ where: { tenantId, enabled: true, channel: { in: ["INSTAGRAM", "FACEBOOK"] }, flow: { tenantId, isActive: true, isPublished: true } },
      select: { channel: true, accountId: true, flow: { select: { id: true, name: true } } } })).map(row => ({ id: row.flow.id, name: row.flow.name, channel: row.channel as SocialChannel, accountId: row.accountId }));
  const available = await Promise.all(rows.map(async row => await nativeCommentTargetAvailable(db, tenantId, row.channel, row.accountId, type, row.id) ? row : null));
  return { targets: available.filter((row): row is NonNullable<typeof row> => row !== null) };
}

export async function validateCommentContinuationTarget(tenantId: string, input: EnhancedCommentOptions): Promise<void> {
  if (!input.continuationType || input.continuationType === "NONE" || input.enabled === false) return;
  const type = input.continuationType as CommentNativeTargetType;
  const { targets } = await listCommentContinuationTargets(tenantId, type);
  if (!targets.some(target => target.id === input.continuationTargetId && (input.platform === "ALL" || target.channel === (input.platform ?? "INSTAGRAM")))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an active published chatbot enabled on a connected account covered by this rule.");
  }
}

export interface NativeCommentContinuationInput {
  tenantId: string;
  channel: SocialChannel;
  accountId: string;
  providerRecipientId: string;
  inboundMessageId: string;
  /** Raw signed provider message ID, before the stored channel namespace. */
  providerMessageId: string;
  replyToProviderMessageId?: string;
  inboundAt: Date;
}
export type ConsumedCommentContinuation = null | { kind: CommentNativeTargetType; targetId: string; continuationId: string } | { kind: "BLOCKED"; reason: string };

export async function nativeCommentContinuationCandidates(db: Pick<Prisma.TransactionClient, "commentContinuation">, input: Pick<NativeCommentContinuationInput, "tenantId" | "channel" | "accountId" | "providerRecipientId">): Promise<boolean> {
  return Boolean(await db.commentContinuation.findFirst({ where: { tenantId: input.tenantId, platform: input.channel, accountId: input.accountId, recipientId: input.providerRecipientId, status: "WAITING_REPLY" }, select: { id: true } }));
}

/** Called inside the shared inbound-routing transaction. It never generates or sends. */
export async function consumeNativeCommentContinuation(db: ContinuationDb, input: NativeCommentContinuationInput): Promise<ConsumedCommentContinuation> {
  const now = new Date();
  if (!Number.isFinite(input.inboundAt.getTime()) || input.inboundAt.getTime() > now.getTime() + 60_000 || now.getTime() - input.inboundAt.getTime() >= 86_400_000) return { kind: "BLOCKED", reason: "comment_reply_session_unavailable" };
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`comment-continuation:${input.tenantId}:${input.channel}:${input.accountId}:${input.providerRecipientId}`}, 0))`;
  const inbound = await db.message.findFirst({ where: { id: input.inboundMessageId, direction: "INBOUND",
    metaMessageId: channelProviderMessageId(input.tenantId, input.channel, input.accountId, input.providerMessageId),
    conversation: { tenantId: input.tenantId, channel: input.channel, channelUserId: input.providerRecipientId, contact: { tenantId: input.tenantId } } }, select: { id: true, conversationId: true } });
  if (!inbound) return { kind: "BLOCKED", reason: "comment_reply_identity_unavailable" };
  const candidates = await db.commentContinuation.findMany({ where: { tenantId: input.tenantId, platform: input.channel, accountId: input.accountId, recipientId: input.providerRecipientId, status: "WAITING_REPLY",
    ...(input.replyToProviderMessageId ? { privateReplyMessageId: input.replyToProviderMessageId } : {}) }, include: { replyLog: { select: { ruleId: true } } }, orderBy: [{ confirmedAt: "desc" }, { id: "desc" }], take: 50 });
  if (!candidates.length) return null;
  const eligible = candidates.filter(row => row.confirmedAt <= input.inboundAt && row.expiresAt > now);
  if (!eligible.length) {
    const expired = candidates.filter(row => row.expiresAt <= now);
    if (!expired.length) return null;
    await db.commentContinuation.updateMany({ where: { tenantId: input.tenantId, id: { in: expired.map(row => row.id) }, status: "WAITING_REPLY" }, data: { status: "EXPIRED" } });
    return { kind: "BLOCKED", reason: "comment_continuation_expired" };
  }
  if ((!input.replyToProviderMessageId && new Set(eligible.map(row => `${row.type}:${row.targetId}`)).size > 1) || candidates.length === 50) {
    await db.commentContinuation.updateMany({ where: { tenantId: input.tenantId, id: { in: eligible.map(row => row.id) }, status: "WAITING_REPLY" }, data: { status: "AMBIGUOUS" } });
    return { kind: "BLOCKED", reason: "comment_continuation_ambiguous" };
  }
  const chosen = eligible[0];
  const rule = await db.instagramAutoReply.findFirst({ where: { id: chosen.replyLog.ruleId ?? "", tenantId: input.tenantId,
    trigger: "COMMENT", replyVia: "DM", enabled: true, continuationType: chosen.type, continuationTargetId: chosen.targetId }, select: { id: true } });
  const fingerprint = await getNativeAccountFingerprint(input.tenantId, input.channel, input.accountId, db);
  const type = chosen.type as CommentNativeTargetType;
  const valid = rule && ["AI_AGENT", "VISUAL_FLOW"].includes(type) && fingerprint === chosen.accountFingerprint && await nativeCommentTargetAvailable(db, input.tenantId, input.channel, input.accountId, type, chosen.targetId);
  const claimed = await db.commentContinuation.updateMany({ where: { id: chosen.id, tenantId: input.tenantId, status: "WAITING_REPLY", claimedInboundMessageId: null }, data: { status: valid ? "CLAIMED" : "INVALID", claimedInboundMessageId: input.inboundMessageId } });
  if (claimed.count !== 1) return { kind: "BLOCKED", reason: "comment_continuation_already_claimed" };
  if (valid && chosen.privateReplyText) {
    const privateReceiptId = `private:${createHash("sha256").update(JSON.stringify([input.tenantId, input.channel, input.accountId, chosen.privateReplyMessageId])).digest("hex")}`;
    await db.message.upsert({ where: { metaMessageId: privateReceiptId }, update: {}, create: {
      conversationId: inbound.conversationId, direction: "OUTBOUND", status: "SENT", content: chosen.privateReplyText,
      metaMessageId: privateReceiptId, aiGenerated: false, inboxHumanReply: false, createdAt: chosen.confirmedAt, updatedAt: chosen.confirmedAt,
    } });
  }
  await db.commentContinuation.updateMany({ where: { tenantId: input.tenantId, id: { in: eligible.slice(1).map(row => row.id) }, status: "WAITING_REPLY" }, data: { status: "SUPERSEDED" } });
  return valid ? { kind: type, targetId: chosen.targetId, continuationId: chosen.id } : { kind: "BLOCKED", reason: "comment_continuation_unavailable" };
}
