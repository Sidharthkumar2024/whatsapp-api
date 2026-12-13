// =====================================================================
// Social post core — pure helpers for scheduling/publishing posts. Dependency-
// free so status resolution + due-detection are unit-tested in isolation; the
// service and the publish worker feed DB rows + a clock in.
// =====================================================================

export type PostStatus = "DRAFT" | "SCHEDULED" | "PUBLISHING" | "PROCESSING" | "PUBLISHED" | "FAILED";
export const SOCIAL_POST_FORMATS = ["FEED", "VIDEO"] as const;
export type SocialPostFormat = (typeof SOCIAL_POST_FORMATS)[number];

export function isSocialMp4Url(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && /\.mp4$/i.test(url.pathname);
  } catch {
    return false;
  }
}

/** A post with a scheduled time is SCHEDULED; without one it stays a DRAFT. */
export function resolveInitialStatus(scheduledAt: Date | null): "DRAFT" | "SCHEDULED" {
  return scheduledAt ? "SCHEDULED" : "DRAFT";
}

/** True when a SCHEDULED post's time has arrived — the publish worker's gate. */
export function isPostDue(status: string, scheduledAt: Date | null, now: Date): boolean {
  return status === "SCHEDULED" && scheduledAt !== null && scheduledAt.getTime() <= now.getTime();
}

export interface PostRow {
  id: string;
  caption: string;
  title?: string | null;
  format?: SocialPostFormat;
  locationId?: string | null;
  mediaUrls: string[];
  targetAccountIds: string[];
  scheduledAt: Date | null;
  status: string;
  results: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface PostSummary {
  id: string;
  title: string | null;
  format: SocialPostFormat;
  captionPreview: string;
  locationId: string | null;
  mediaCount: number;
  targetCount: number;
  scheduledAt: string | null;
  status: string;
  createdAt: string;
}

/** Project a SocialPost row into the list view (caption trimmed to a preview). */
export function summarizePost(row: PostRow): PostSummary {
  const caption = row.caption ?? "";
  return {
    id: row.id,
    title: row.title ?? null,
    format: row.format ?? "FEED",
    captionPreview: caption.length > 140 ? `${caption.slice(0, 140)}…` : caption,
    locationId: row.locationId ?? null,
    mediaCount: row.mediaUrls?.length ?? 0,
    targetCount: row.targetAccountIds?.length ?? 0,
    scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Select the SCHEDULED posts that are now due, oldest-scheduled first. */
export function dueScheduledPosts(rows: PostRow[], now: Date): PostRow[] {
  return rows
    .filter((r) => isPostDue(r.status, r.scheduledAt, now))
    .sort((a, b) => (a.scheduledAt!.getTime() - b.scheduledAt!.getTime()));
}

export interface PublishTargetResult {
  accountId: string;
  ok: boolean;
  /** Receipt for the final published post, never an Instagram media container. */
  providerPostId?: string;
  /** Accepted media container that is being prepared for publication. */
  pendingProviderId?: string;
  /** First time the provider accepted this media container. */
  pendingSince?: string;
  /** A write may have reached the provider; do not retry without checking it. */
  outcomeUncertain?: boolean;
  error?: string;
}

export interface ReducedPublish {
  status: "PUBLISHED" | "FAILED" | "PROCESSING";
  results: PublishTargetResult[];
}

/**
 * A post is published after every target confirms it. Keep polling accepted
 * media containers until they publish or return a final outcome.
 */
export function reducePublishResults(results: PublishTargetResult[]): ReducedPublish {
  const status = results.length > 0 && results.every((r) => r.ok) ? "PUBLISHED" : "FAILED";
  return { status: results.some(result => result.pendingProviderId) ? "PROCESSING" : status, results };
}
