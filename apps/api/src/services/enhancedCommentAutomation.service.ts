import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { z } from "zod";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { buildCommentReplies, resolveCommentTarget, whatsappLink, type CommentEvent, type CommentRule, type CommentTarget } from "./commentAutomation.service";
import { buildCommentModerationCalls, validateEnhancedCommentOptions } from "./commentAutomationOptions";
import { getNativeAccountFingerprint, nativeAiAccess } from "./aiAgentChannelBinding.service";
import { nativeCommentTargetAvailable, type CommentNativeTargetType } from "./commentContinuation.service";
import { isChannelAvailable } from "./channelAvailability.service";

const eventSchema = z.object({
  platform: z.enum(["INSTAGRAM", "FACEBOOK"]), accountId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  commentId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/), postId: z.string().max(256).nullable(), text: z.string().max(10_000),
  senderId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), senderName: z.string().max(200).nullable(),
});
const payloadSchema = z.object({ event: eventSchema, ruleFingerprint: z.string().regex(/^[a-f0-9]{64}$/), accountFingerprint: z.string().regex(/^[a-f0-9]{64}$/), hitCount: z.number().int().positive() });
export interface CommentActionResult {
  kind: "private" | "public" | "hide" | "like" | "continuation";
  status: "RUNNING" | "CONFIRMED" | "FAILED" | "UNKNOWN" | "SKIPPED";
  providerMessageId?: string;
  providerRecipientId?: string;
  error?: string;
}
const graph = () => process.env.META_GRAPH_BASE_URL ?? META_GRAPH_BASE;
const asJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
class CommentAutomationStop extends Error {}

/** Counters and last-hit updates must not invalidate another comment's queued rule. */
export function commentRuleFingerprint(rule: CommentRule): string {
  const config = { id: rule.id, enabled: rule.enabled, platform: rule.platform, postIds: rule.postIds,
    trigger: rule.trigger, replyVia: rule.replyVia, responseText: rule.responseText, publicReply: rule.publicReply,
    publicReplyVariants: rule.publicReplyVariants ?? [], waNumberId: rule.waNumberId ?? null, waText: rule.waText ?? null,
    continuationType: rule.continuationType ?? "NONE", continuationTargetId: rule.continuationTargetId ?? null,
    autoHide: rule.autoHide ?? false, autoLike: rule.autoLike ?? false };
  return createHash("sha256").update(JSON.stringify(config)).digest("hex");
}

async function activeCommentWorkspace(tenantId: string, event: CommentEvent): Promise<boolean> {
  return Boolean(await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } })) && await isChannelAvailable(event.platform, tenantId);
}

export async function enqueueEnhancedCommentReply(tenantId: string, logId: string, event: CommentEvent, rule: CommentRule, hitCount: number): Promise<{ queued: true } | { queued: false; error: string }> {
  const fingerprint = await getNativeAccountFingerprint(tenantId, event.platform, event.accountId);
  const parsed = eventSchema.safeParse(event);
  if (!fingerprint || !parsed.success || !await activeCommentWorkspace(tenantId, event)) {
    const error = "This comment account or workspace is unavailable. Reconnect and review the recorded attempt.";
    await prisma.commentReplyLog.updateMany({ where: { id: logId, tenantId }, data: { status: "FAILED", processingStatus: "COMPLETE", error } });
    return { queued: false, error };
  }
  await prisma.commentReplyLog.update({ where: { id: logId, tenantId }, data: {
    processingStatus: "PENDING", eventPayload: asJson({ event: parsed.data, hitCount, ruleFingerprint: commentRuleFingerprint(rule), accountFingerprint: fingerprint }),
  } });
  return { queued: true };
}

async function context(tenantId: string, id: string, payload: z.infer<typeof payloadSchema>, ruleId: string) {
  if (!await prisma.commentReplyLog.findFirst({ where: { id, tenantId, processingStatus: "RUNNING" }, select: { id: true } }) || !await activeCommentWorkspace(tenantId, payload.event)) return null;
  const rule = await prisma.instagramAutoReply.findFirst({ where: { id: ruleId, tenantId, trigger: "COMMENT", enabled: true } });
  if (!rule || commentRuleFingerprint(rule) !== payload.ruleFingerprint) return null;
  try { validateEnhancedCommentOptions(rule); } catch { return null; }
  const target = await resolveCommentTarget(payload.event);
  if (!target?.token || target.tenantId !== tenantId || await getNativeAccountFingerprint(tenantId, payload.event.platform, payload.event.accountId) !== payload.accountFingerprint) return null;
  if (rule.continuationType !== "NONE" && (!await nativeCommentTargetAvailable(prisma, tenantId, payload.event.platform, payload.event.accountId, rule.continuationType as CommentNativeTargetType, rule.continuationTargetId ?? "") ||
    rule.continuationType === "AI_AGENT" && !await nativeAiAccess(tenantId, payload.event.platform))) return null;
  return { rule: rule as CommentRule, target };
}

/** Read-only identity lookup precedes writes, so a manually saved wrong token cannot moderate another account. */
async function verifyProviderIdentity(event: CommentEvent, target: CommentTarget): Promise<boolean> {
  try {
    const response = await fetch(`${graph()}/me?fields=${event.platform === "INSTAGRAM" ? "id,instagram_business_account" : "id"}`, {
      headers: { Authorization: `Bearer ${target.token!}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const value = await response.json() as { id?: string; instagram_business_account?: { id?: string } };
    return event.platform === "FACEBOOK" ? value.id === event.accountId
      : value.id === event.accountId || value.id === target.pageId && value.instagram_business_account?.id === event.accountId;
  } catch { return false; }
}

async function sendAction(kind: CommentActionResult["kind"], path: string, body: object, token: string, requireRecipient: boolean): Promise<CommentActionResult> {
  try {
    const response = await fetch(`${graph()}/${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(12_000) });
    if (!response.ok) { await response.body?.cancel(); return { kind, status: "FAILED", error: `Meta rejected this ${kind} action (HTTP ${response.status}). Check account permissions and comment eligibility.` }; }
    const result: unknown = await response.json().catch(() => null);
    const value = result && typeof result === "object" ? result as Record<string, unknown> : {};
    if (kind === "private") {
      const mid = typeof value.message_id === "string" && value.message_id.length <= 1024 ? value.message_id : "";
      const recipient = typeof value.recipient_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value.recipient_id) ? value.recipient_id : "";
      if (mid && (!requireRecipient || recipient)) return { kind, status: "CONFIRMED", providerMessageId: mid, ...(recipient ? { providerRecipientId: recipient } : {}) };
    } else if (kind === "public" && typeof value.id === "string" && value.id) return { kind, status: "CONFIRMED", providerMessageId: value.id };
    else if ((kind === "hide" || kind === "like") && (value.success === true || result === true)) return { kind, status: "CONFIRMED" };
    return { kind, status: "UNKNOWN", error: "Meta did not confirm this action. Inspect the native account before another attempt." };
  } catch { return { kind, status: "UNKNOWN", error: "This Meta action could not be confirmed. Inspect the native account before another attempt." }; }
}

/** One durable claim covers all writes; completed/unknown work is never automatically repeated. */
export async function processEnhancedCommentReply(tenantId: string, id: string): Promise<void> {
  const claimed = await prisma.commentReplyLog.updateMany({ where: { id, tenantId, processingStatus: "PENDING" }, data: { processingStatus: "RUNNING" } });
  if (claimed.count !== 1) return;
  const log = await prisma.commentReplyLog.findFirst({ where: { id, tenantId } });
  const payload = payloadSchema.safeParse(log?.eventPayload);
  const results: CommentActionResult[] = [];
  const record = async () => {
    const saved = await prisma.commentReplyLog.updateMany({ where: { id, tenantId, processingStatus: "RUNNING" }, data: { actionResults: asJson(results) } });
    if (saved.count !== 1) throw new CommentAutomationStop("This queued comment is no longer active. Review its recorded actions.");
  };
  try {
    if (!payload.success || !log?.ruleId) throw new CommentAutomationStop("The queued comment payload is unavailable.");
    const original = await context(tenantId, id, payload.data, log.ruleId);
    if (!original || !await verifyProviderIdentity(payload.data.event, original.target)) throw new CommentAutomationStop("The comment rule, connection or workspace changed. Review this attempt.");
    if (original.rule.replyVia !== "COMMENT" && !original.target.pageId) throw new CommentAutomationStop("A linked Facebook Page is required for private replies in this connection.");
    let waLink: string | null = null;
    if (original.rule.waNumberId) {
      const number = await prisma.wabaNumber.findFirst({ where: { id: original.rule.waNumberId, tenantId, status: "ACTIVE" }, select: { displayPhoneNumber: true } });
      waLink = number?.displayPhoneNumber ? whatsappLink(number.displayPhoneNumber, original.rule.waText) : null;
      if (!waLink || !await isChannelAvailable("WHATSAPP", tenantId)) throw new CommentAutomationStop("The WhatsApp link for this rule is unavailable.");
    }
    const calls = [...buildCommentReplies(payload.data.event, original.target.pageId, original.rule, waLink, payload.data.hitCount),
      ...buildCommentModerationCalls(payload.data.event.platform, payload.data.event.commentId, original.rule)];
    let privateConfirmed = original.rule.replyVia === "COMMENT";
    for (const call of calls) {
      if (call.kind === "public" && !privateConfirmed) { results.push({ kind: call.kind, status: "SKIPPED", error: "The private reply was not confirmed, so its public note was not sent." }); await record(); continue; }
      const current = await context(tenantId, id, payload.data, log.ruleId);
      if (!current) { results.push({ kind: call.kind, status: "SKIPPED", error: "The rule, connection or workspace changed before this action." }); await record(); continue; }
      results.push({ kind: call.kind, status: "RUNNING" }); await record();
      const result = await sendAction(call.kind, call.path, call.body, current.target.token!, current.rule.continuationType !== "NONE");
      results[results.length - 1] = result; await record();
      if (call.kind === "private") {
        privateConfirmed = result.status === "CONFIRMED";
        if (privateConfirmed && current.rule.continuationType !== "NONE") {
          const latest = await context(tenantId, id, payload.data, log.ruleId);
          if (!latest || !result.providerRecipientId || !result.providerMessageId) { results.push({ kind: "continuation", status: "SKIPPED", error: "The private reply was accepted but its chatbot target is no longer available." }); await record(); continue; }
          const confirmedAt = new Date();
          const privateReplyText = (call.body as { message?: { text?: string } }).message?.text ?? "";
          await prisma.commentContinuation.create({ data: { tenantId, replyLogId: id, platform: payload.data.event.platform, accountId: payload.data.event.accountId,
            type: latest.rule.continuationType!, targetId: latest.rule.continuationTargetId!, recipientId: result.providerRecipientId, privateReplyMessageId: result.providerMessageId,
            privateReplyText, accountFingerprint: payload.data.accountFingerprint, confirmedAt, expiresAt: new Date(confirmedAt.getTime() + 7 * 86_400_000) } });
          results.push({ kind: "continuation", status: "CONFIRMED" }); await record();
        }
      }
    }
    const unsuccessful = results.find(result => result.status !== "CONFIRMED");
    await prisma.commentReplyLog.updateMany({ where: { id, tenantId, processingStatus: "RUNNING" }, data: {
      processingStatus: "COMPLETE", status: unsuccessful ? "FAILED" : "SENT", error: unsuccessful?.error ?? null, actionResults: asJson(results),
    } });
  } catch (error) {
    const unfinished = results.some(result => result.status === "RUNNING");
    const recorded = results.map(result => result.status === "RUNNING" ? { ...result, status: "UNKNOWN", error: "This action was interrupted. Check the native account before another attempt." } : result);
    await prisma.commentReplyLog.updateMany({ where: { id, tenantId, processingStatus: "RUNNING" }, data: {
      processingStatus: unfinished ? "UNKNOWN" : "COMPLETE", status: "FAILED", error: error instanceof CommentAutomationStop ? error.message : "Comment automation could not finish. Review its recorded actions.", actionResults: asJson(recorded),
    } });
  }
}

export async function reconcileStaleEnhancedComments(now = new Date()): Promise<void> {
  const rows = await prisma.commentReplyLog.findMany({ where: { processingStatus: { in: ["PREPARING", "RUNNING"] }, updatedAt: { lt: new Date(now.getTime() - 60 * 60_000) } }, take: 20, select: { id: true, tenantId: true, processingStatus: true, updatedAt: true, actionResults: true } });
  for (const row of rows) await prisma.commentReplyLog.updateMany({ where: { id: row.id, tenantId: row.tenantId, processingStatus: row.processingStatus, updatedAt: row.updatedAt }, data: {
    processingStatus: "UNKNOWN", status: "FAILED", error: "Comment automation was interrupted. Inspect the recorded actions and native account before retrying.",
    actionResults: asJson(Array.isArray(row.actionResults) ? row.actionResults.map(result => result && typeof result === "object" && !Array.isArray(result) && result.status === "RUNNING" ? { ...result, status: "UNKNOWN", error: "This action was interrupted. Check the native account before another attempt." } : result) : []),
  } });
}
