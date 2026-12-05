import { ApiError, ErrorCodes } from "@nexaflow/shared";

export const COMMENT_CONTINUATION_TYPES = ["NONE", "AI_AGENT", "VISUAL_FLOW"] as const;
export type CommentContinuationType = typeof COMMENT_CONTINUATION_TYPES[number];
export interface EnhancedCommentOptions {
  enabled?: boolean;
  trigger?: string;
  replyVia?: string;
  platform?: string;
  waNumberId?: string | null;
  waText?: string | null;
  continuationType?: string;
  continuationTargetId?: string | null;
  autoHide?: boolean;
  autoLike?: boolean;
}

export function enhancedCommentRule(rule: EnhancedCommentOptions): boolean {
  return Boolean(rule.autoHide || rule.autoLike || rule.continuationType && rule.continuationType !== "NONE");
}

export function validateEnhancedCommentOptions(rule: EnhancedCommentOptions): void {
  const type = rule.continuationType ?? "NONE";
  if (!COMMENT_CONTINUATION_TYPES.includes(type as CommentContinuationType)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a supported comment continuation.");
  }
  if (enhancedCommentRule(rule) && rule.trigger !== "COMMENT") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Moderation and native continuation require a comment rule.");
  }
  if (rule.autoLike && rule.platform !== "FACEBOOK") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Auto-like is available for Facebook Page comments only. Instagram has no supported like action in this integration.");
  }
  if (type !== "NONE") {
    if (rule.replyVia !== "DM" || !rule.continuationTargetId) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a native chatbot and send a private DM before continuation.");
    }
    if (rule.waNumberId || rule.waText?.trim()) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose native chatbot continuation or a WhatsApp link for this rule.");
    }
  }
}

/** Operation support is provider-specific; availability/permissions are checked separately. */
export const COMMENT_MODERATION_CAPABILITIES = {
  INSTAGRAM: { autoHide: true, autoLike: false, note: "Hide applies to owned non-Live media. Instagram comment likes are not available through this integration." },
  FACEBOOK: { autoHide: true, autoLike: true, note: "Page comments only. Likes require Page engagement permission and an eligible comment." },
} as const;

export interface CommentModerationCall { kind: "hide" | "like"; path: string; body: Record<string, boolean> }
export function buildCommentModerationCalls(platform: "INSTAGRAM" | "FACEBOOK", commentId: string, rule: EnhancedCommentOptions): CommentModerationCall[] {
  const id = encodeURIComponent(commentId);
  return [
    ...(rule.autoHide ? [{ kind: "hide" as const, path: id, body: platform === "INSTAGRAM" ? { hide: true } : { is_hidden: true } }] : []),
    ...(rule.autoLike && platform === "FACEBOOK" ? [{ kind: "like" as const, path: `${id}/likes`, body: {} }] : []),
  ];
}
