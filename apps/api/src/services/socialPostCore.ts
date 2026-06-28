// =====================================================================
// Social post core — pure helpers for scheduling/publishing posts. Dependency-
// free so status resolution + due-detection are unit-tested in isolation; the
// service and the publish worker feed DB rows + a clock in.
// =====================================================================

export type PostStatus = "DRAFT" | "SCHEDULED" | "PUBLISHING" | "PUBLISHED" | "FAILED";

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
  captionPreview: string;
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
    captionPreview: caption.length > 140 ? `${caption.slice(0, 140)}…` : caption,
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
  error?: string;
}

export interface ReducedPublish {
  status: "PUBLISHED" | "FAILED";
  results: PublishTargetResult[];
}

/**
 * Collapse per-target dispatch outcomes into a final post status. PUBLISHED only
 * when there's at least one target and every target succeeded; otherwise FAILED
 * (so the operator can see which targets to retry).
 */
export function reducePublishResults(results: PublishTargetResult[]): ReducedPublish {
  const status = results.length > 0 && results.every((r) => r.ok) ? "PUBLISHED" : "FAILED";
  return { status, results };
}
