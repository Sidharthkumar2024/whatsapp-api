// =====================================================================
// Social scheduling core — pure helpers for the multi-platform post scheduler
// (FACEBOOK / INSTAGRAM / LINKEDIN / X / YOUTUBE / TIKTOK). Dependency-free so
// platform validation, handle normalization, and caption limits are unit-tested
// in isolation; social.service feeds DB rows in.
// =====================================================================

export const SOCIAL_PLATFORMS = [
  "FACEBOOK",
  "INSTAGRAM",
  "LINKEDIN",
  "X",
  "YOUTUBE",
  "TIKTOK",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

const LABELS: Record<SocialPlatform, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  X: "X",
  YOUTUBE: "YouTube",
  TIKTOK: "TikTok",
};

/** Max caption length per platform (conservative public limits). */
export const CAPTION_LIMITS: Record<SocialPlatform, number> = {
  FACEBOOK: 63206,
  INSTAGRAM: 2200,
  LINKEDIN: 3000,
  X: 280,
  YOUTUBE: 5000,
  TIKTOK: 2200,
};

export function isSupportedPlatform(value: unknown): value is SocialPlatform {
  return typeof value === "string" && (SOCIAL_PLATFORMS as readonly string[]).includes(value);
}

export function platformLabel(p: string): string {
  return isSupportedPlatform(p) ? LABELS[p] : p;
}

/** Normalize a social handle: trim, drop a leading @, collapse internal whitespace. */
export function normalizeHandle(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^@+/, "").replace(/\s+/g, "");
}

/**
 * Which target platforms a caption is too long for. Empty array = within limits
 * on every selected platform. Used to warn before scheduling.
 */
export function captionOverLimitOn(caption: string, platforms: string[]): SocialPlatform[] {
  const len = caption.length;
  const over: SocialPlatform[] = [];
  for (const p of platforms) {
    if (isSupportedPlatform(p) && len > CAPTION_LIMITS[p]) over.push(p);
  }
  return over;
}
