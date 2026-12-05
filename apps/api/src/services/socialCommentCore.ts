import { createHash } from "node:crypto";
import { z } from "zod";

export const YOUTUBE_COMMENT_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
export const COMMENT_ELIGIBILITY_MS = 7 * 86_400_000;
export const COMMENT_RETENTION_MS = 30 * 86_400_000;
export const socialCommentsEnabled = () => process.env.YOUTUBE_COMMENT_REPLIES_ENABLED === "true";
export const commentHash = (text: string) => createHash("sha256").update(text).digest("hex");
export const socialCommentRuleSchema = z.object({
  name: z.string().trim().min(1).max(100), enabled: z.boolean().default(false),
  matchType: z.enum(["CONTAINS", "EXACT"]), keywords: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  replyText: z.string().trim().min(1).max(10_000), priority: z.number().int().min(0).max(100).default(0),
  expectedRevision: z.number().int().nonnegative(),
}).strict();
export const socialCommentSettingsSchema = z.object({
  enabled: z.boolean(), consent: z.boolean().default(false), allOwnVideos: z.boolean(),
  videoIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{11}$/)).max(20),
  dailyCap: z.number().int().min(1).max(50), expectedRevision: z.number().int().nonnegative(),
}).strict();

export function matchesSocialComment(rule: { enabled: boolean; matchType: string; keywords: string[] }, text: string) {
  const value = text.toLowerCase();
  return rule.enabled && rule.keywords.some(keyword => rule.matchType === "EXACT"
    ? keyword.trim().toLowerCase() === value.trim() : rule.matchType === "CONTAINS" && value.includes(keyword.trim().toLowerCase()));
}
export function stopComment(text: string) { return /^(?:stop|unsubscribe|cancel|no more|do not reply|don't reply)\b/i.test(text.trim()); }
export function commentEligible(publishedAt: Date, enabledAt: Date | null, now = new Date()) {
  return Boolean(enabledAt && Number.isFinite(publishedAt.getTime()) && publishedAt >= enabledAt &&
    publishedAt.getTime() >= now.getTime() - COMMENT_ELIGIBILITY_MS && publishedAt.getTime() <= now.getTime() + 60_000);
}
export function socialCommentAccountFingerprint(account: { id: string; tenantId: string; platform: string; status: string; externalId: string | null;
  oauthRefreshToken: string | null; oauthGrantedScopes: string[]; oauthAuthorizedUserId: string | null; oauthGrantedAt: Date | null }) {
  return commentHash(JSON.stringify([account.id, account.tenantId, account.platform, account.status, account.externalId,
    account.oauthRefreshToken && commentHash(account.oauthRefreshToken), [...account.oauthGrantedScopes].sort(), account.oauthAuthorizedUserId, account.oauthGrantedAt?.toISOString()]));
}
