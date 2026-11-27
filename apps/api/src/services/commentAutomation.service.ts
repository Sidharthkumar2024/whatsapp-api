import { prisma, Prisma, SocialAccountStatus, SocialPlatform } from "@nexaflow/db";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { matchAutoReply, type AutoReplyRule } from "./instagram.service";

// =====================================================================
// Comment to DM (ADR-095). Instagram and Facebook Page comments are matched
// against the tenant's comment rules and answered by a private reply (DM)
// and/or a public reply under the comment.
//
// Safety:
//   - Webhooks are signature-checked before anything here runs.
//   - The tenant comes only from the connected account that received the
//     comment; rules are read by that tenantId.
//   - A CommentReplyLog row (unique on platform + comment id) is written
//     BEFORE sending, so a retried webhook can never reply twice, and Meta's
//     one-private-reply-per-comment rule holds.
//   - The account's own comments are ignored so replies cannot loop.
//   - Send errors are logged on the row, never thrown.
// =====================================================================

const GRAPH = () => process.env.META_GRAPH_BASE_URL ?? "https://graph.facebook.com/v20.0";

export type CommentPlatform = "INSTAGRAM" | "FACEBOOK";
export const COMMENT_PLATFORMS = ["INSTAGRAM", "FACEBOOK", "ALL"] as const;

export interface CommentEvent {
  platform: CommentPlatform;
  /** IG account id (Instagram) or Page id (Facebook) that received the comment. */
  accountId: string;
  commentId: string;
  postId: string | null;
  text: string;
  senderId: string;
  senderName: string | null;
}

export interface CommentRule extends AutoReplyRule {
  id: string;
  platform: string;
  postIds: string[];
  publicReply: string | null;
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

/** Pure: Instagram `comments` changes (entry.id = IG account id). */
export function parseInstagramComments(body: unknown): CommentEvent[] {
  const out: CommentEvent[] = [];
  const entries = obj(body).entry;
  if (!Array.isArray(entries)) return out;
  for (const raw of entries) {
    const entry = obj(raw);
    const changes = entry.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const change = obj(c);
      if (change.field !== "comments") continue;
      const v = obj(change.value);
      const from = obj(v.from);
      const event: CommentEvent = {
        platform: "INSTAGRAM",
        accountId: str(entry.id),
        commentId: str(v.id),
        postId: str(obj(v.media).id) || null,
        text: str(v.text),
        senderId: str(from.id),
        senderName: str(from.username) || null,
      };
      if (event.accountId && event.commentId && event.senderId && event.text) out.push(event);
    }
  }
  return out;
}

/** Pure: Facebook Page `feed` changes that add a comment (entry.id = Page id). */
export function parseFacebookComments(body: unknown): CommentEvent[] {
  const out: CommentEvent[] = [];
  const entries = obj(body).entry;
  if (!Array.isArray(entries)) return out;
  for (const raw of entries) {
    const entry = obj(raw);
    const changes = entry.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const change = obj(c);
      if (change.field !== "feed") continue;
      const v = obj(change.value);
      if (v.item !== "comment" || v.verb !== "add") continue;
      const from = obj(v.from);
      const event: CommentEvent = {
        platform: "FACEBOOK",
        accountId: str(entry.id),
        commentId: str(v.comment_id),
        postId: str(v.post_id) || null,
        text: str(v.message),
        senderId: str(from.id),
        senderName: str(from.name) || null,
      };
      if (event.accountId && event.commentId && event.senderId && event.text) out.push(event);
    }
  }
  return out;
}

/** Pure: comment rules that apply to this platform and post, then the usual keyword match. */
export function matchCommentRule<T extends CommentRule>(rules: T[], event: Pick<CommentEvent, "platform" | "postId" | "text">): T | null {
  const scoped = rules.filter((r) =>
    (r.platform === "ALL" || r.platform === event.platform) &&
    (r.postIds.length === 0 || (!!event.postId && r.postIds.includes(event.postId))));
  return matchAutoReply(scoped, event.text, "COMMENT");
}

/** Pure: fills {{name}} with the commenter's name (first word), or "there". */
export function fillCommentReply(template: string, senderName: string | null): string {
  const first = (senderName ?? "").trim().split(/\s+/)[0] || "there";
  return template.replace(/\{\{\s*(name|first_name|username)\s*\}\}/g, first).slice(0, 1000);
}

interface Target { tenantId: string; pageId: string; token: string | null; ownId: string }

async function resolveTarget(event: CommentEvent): Promise<Target | null> {
  if (event.platform === "INSTAGRAM") {
    const account = await prisma.instagramAccount.findFirst({
      where: { igUserId: event.accountId, connected: true },
      select: { tenantId: true, pageId: true, accessToken: true, igUserId: true },
    });
    if (!account) return null;
    return {
      tenantId: account.tenantId,
      pageId: account.pageId ?? "",
      token: account.accessToken ? decryptTokenIfNeeded(account.accessToken) : null,
      ownId: account.igUserId ?? event.accountId,
    };
  }
  const page = await prisma.socialAccount.findFirst({
    where: { externalId: event.accountId, platform: SocialPlatform.FACEBOOK, status: SocialAccountStatus.CONNECTED },
    select: { tenantId: true, externalId: true, accessToken: true },
  });
  if (!page) return null;
  return {
    tenantId: page.tenantId,
    pageId: page.externalId ?? event.accountId,
    token: page.accessToken ? decryptTokenIfNeeded(page.accessToken) : null,
    ownId: event.accountId,
  };
}

async function graphPost(path: string, token: string, body: object): Promise<string | null> {
  try {
    const res = await fetch(`${GRAPH()}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const text = await res.text().catch(() => "");
    return `Meta ${res.status}: ${text.slice(0, 200)}`;
  } catch (err) {
    return `Meta request failed: ${(err as Error).message}`.slice(0, 240);
  }
}

/** Pure: the Graph calls for one matched comment. */
export function buildCommentReplies(event: CommentEvent, pageId: string, rule: CommentRule) {
  const calls: Array<{ path: string; body: object; kind: "private" | "public" }> = [];
  const main = fillCommentReply(rule.responseText, event.senderName);
  const publicPath = event.platform === "INSTAGRAM" ? `${event.commentId}/replies` : `${event.commentId}/comments`;
  if (rule.replyVia === "COMMENT") {
    calls.push({ kind: "public", path: publicPath, body: { message: main } });
  } else {
    // Private Replies: a DM tied to the comment (Messenger API for both platforms).
    calls.push({ kind: "private", path: `${pageId}/messages`, body: { recipient: { comment_id: event.commentId }, message: { text: main } } });
    if (rule.publicReply?.trim()) calls.push({ kind: "public", path: publicPath, body: { message: fillCommentReply(rule.publicReply, event.senderName) } });
  }
  return calls;
}

export type CommentOutcome =
  | { status: "no_account" | "own_comment" | "no_match" | "duplicate" | "error" }
  | { status: "sent" | "failed"; tenantId: string; ruleId: string; error?: string };

export async function handleCommentEvent(event: CommentEvent): Promise<CommentOutcome> {
  const target = await resolveTarget(event);
  if (!target) return { status: "no_account" };
  if (event.senderId === target.ownId || event.senderId === target.pageId) return { status: "own_comment" };

  const rules = await prisma.instagramAutoReply.findMany({
    where: { tenantId: target.tenantId, trigger: "COMMENT", enabled: true },
  });
  const rule = matchCommentRule(rules as unknown as CommentRule[], event);
  if (!rule) return { status: "no_match" };

  // Claim the comment first: a retried webhook hits the unique key and stops.
  let logId: string;
  try {
    const log = await prisma.commentReplyLog.create({
      data: { tenantId: target.tenantId, platform: event.platform, commentId: event.commentId, postId: event.postId, ruleId: rule.id },
      select: { id: true },
    });
    logId = log.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { status: "duplicate" };
    throw err;
  }
  await prisma.instagramAutoReply.updateMany({
    where: { id: rule.id, tenantId: target.tenantId },
    data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
  });

  let error: string | null = null;
  if (!target.token) error = "The account has no access token. Reconnect it to send replies.";
  else if (!target.pageId && rule.replyVia !== "COMMENT") error = "No linked Facebook Page id for private replies.";
  else {
    for (const call of buildCommentReplies(event, target.pageId, rule)) {
      const failed = await graphPost(call.path, target.token, call.body);
      if (failed) { error = `${call.kind === "private" ? "DM" : "Public reply"}: ${failed}`; break; }
    }
  }
  await prisma.commentReplyLog.update({ where: { id: logId }, data: { status: error ? "FAILED" : "SENT", error } });
  return error
    ? { status: "failed", tenantId: target.tenantId, ruleId: rule.id, error }
    : { status: "sent", tenantId: target.tenantId, ruleId: rule.id };
}

/** Runs each comment on its own; one failure never stops the batch. */
export async function handleCommentEvents(events: CommentEvent[]): Promise<CommentOutcome[]> {
  const out: CommentOutcome[] = [];
  for (const event of events) {
    try {
      out.push(await handleCommentEvent(event));
    } catch {
      out.push({ status: "error" });
    }
  }
  return out;
}

/** Recent comment replies for the rules screen (tenant-scoped). */
export async function listCommentReplies(tenantId: string, limit = 20) {
  return prisma.commentReplyLog.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: Math.min(50, Math.max(1, limit)),
    select: { id: true, platform: true, commentId: true, postId: true, ruleId: true, status: true, error: true, createdAt: true },
  });
}
