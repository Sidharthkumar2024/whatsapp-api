import { z } from "zod";
import { commentHash, matchesSocialComment, socialCommentAccountFingerprint, stopComment } from "./socialCommentCore";

export const youtubeLiveChatEnabled = () => process.env.YOUTUBE_LIVE_CHAT_ENABLED === "true";
export const YOUTUBE_LIVE_RETENTION_MS = 30 * 86_400_000;
export const YOUTUBE_LIVE_REPLY_AGE_MS = 120_000;
export const youtubeVideoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
export const youtubeLiveRuleSchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), name: z.string().trim().min(1).max(100),
  enabled: z.boolean().default(false), matchType: z.enum(["EXACT", "CONTAINS"]),
  keywords: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  replyText: z.string().trim().min(1).max(400).refine(value => [...value].length <= 200, "Use at most 200 characters."),
  priority: z.number().int().min(0).max(100).default(0),
}).strict();
export type YouTubeLiveRule = z.infer<typeof youtubeLiveRuleSchema>;
export const youtubeLiveSettingsSchema = z.object({
  videoId: youtubeVideoId, enabled: z.boolean(), consent: z.boolean().default(false),
  dailyCap: z.number().int().min(1).max(100), rules: z.array(youtubeLiveRuleSchema).max(20),
  expectedRevision: z.number().int().nonnegative(),
}).strict().refine(value => new Set(value.rules.map(rule => rule.key)).size === value.rules.length, "Use unique rule keys.");
export function parseYouTubeLiveRules(value: unknown): YouTubeLiveRule[] {
  const result = z.array(youtubeLiveRuleSchema).max(20).safeParse(value);
  return result.success ? result.data : [];
}
export function matchYouTubeLiveRule(rules: YouTubeLiveRule[], text: string) {
  if (stopComment(text)) return null;
  return [...rules].sort((a, b) => a.priority - b.priority || a.key.localeCompare(b.key)).find(rule => matchesSocialComment(rule, text)) ?? null;
}
export function liveMessageEligible(publishedAt: Date, enabledAt: Date | null, now = new Date()) {
  return Boolean(enabledAt && Number.isFinite(publishedAt.getTime()) && publishedAt >= enabledAt &&
    publishedAt.getTime() >= now.getTime() - YOUTUBE_LIVE_REPLY_AGE_MS && publishedAt.getTime() <= now.getTime() + 10_000);
}
export { commentHash, socialCommentAccountFingerprint };
