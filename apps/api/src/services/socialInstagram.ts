import type { DispatchAccount, DispatchPost } from "./socialDispatch";
import type { PublishTargetResult } from "./socialPostCore";
import { META_GRAPH_BASE } from "../lib/metaGraph";

// =====================================================================
// Instagram publisher — like Facebook, but IG Graph publishing is a 2-step flow
// (create a media container, then publish it) and REQUIRES an image/video URL
// (no text-only posts). instagramMediaContainer is pure + unit-tested; the
// 2-step POST is the gated boundary using the account token + IG user id.
// =====================================================================

/** IG needs media. Returns the container fields, or null when there's no http(s) URL. */
export function instagramMediaContainer(
  post: DispatchPost,
): { imageUrl: string; caption: string } | null {
  const imageUrl = (post.mediaUrls ?? []).find((u) => /^https?:\/\//i.test(u));
  if (!imageUrl) return null;
  return { imageUrl, caption: post.caption };
}

async function graphPost(
  path: string,
  fields: Record<string, string>,
  finalReelWrite = false,
): Promise<{ id: string; error?: never } | { id?: never; error: string; outcomeUncertain?: boolean }> {
  const params = new URLSearchParams(fields);
  try {
    const res = await fetch(`${META_GRAPH_BASE}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    } | null;
    if (!res.ok || json?.error) {
      return {
        error: json?.error?.message ?? `HTTP ${res.status}`,
        outcomeUncertain: finalReelWrite
          ? res.status >= 500 || res.status === 408 || res.status === 409
          : res.status >= 500 && !json?.error,
      };
    }
    if (typeof json?.id !== "string" || !json.id.trim()) {
      return { error: "Instagram did not return a media ID", outcomeUncertain: true };
    }
    return { id: json.id };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "request failed", outcomeUncertain: true };
  }
}

async function reelContainerStatus(containerId: string, token: string): Promise<string | null> {
  try {
    const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(containerId)}?fields=status_code`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const data = await response.json() as { status_code?: unknown } | null;
    return typeof data?.status_code === "string" ? data.status_code : null;
  } catch {
    return null;
  }
}

/** Publish a post to an Instagram business account (create container → publish). */
export async function publishToInstagram(
  account: DispatchAccount,
  post: DispatchPost,
): Promise<PublishTargetResult> {
  const fail = (error: string): PublishTargetResult => ({ accountId: account.id, ok: false, error });
  if (!account.token) return fail("no access token");
  if (!account.externalId) {
    return fail("no Instagram user id — set it as the account's external id");
  }
  if (post.format === "VIDEO") return fail("Instagram videos must use the Reel format.");
  const container = instagramMediaContainer(post);
  if (!container) return fail("Instagram requires an image or video URL");

  const igId = encodeURIComponent(account.externalId);
  if (post.format === "REEL") {
    if (!post.pendingProviderId) {
      const created = await graphPost(`${igId}/media`, {
        media_type: "REELS",
        video_url: container.imageUrl,
        caption: container.caption,
        access_token: account.token,
      });
      // This call can only create an unpublished container. The worker owns
      // its next status check, after it has saved the returned container ID.
      return created.error !== undefined
        ? fail(created.error)
        : { accountId: account.id, ok: false, pendingProviderId: created.id };
    }
    const status = await reelContainerStatus(post.pendingProviderId, account.token);
    if (status === "ERROR" || status === "EXPIRED") {
      return fail("Instagram could not process this reel or the upload expired.");
    }
    if (status === "PUBLISHED") {
      return { ...fail("Instagram shows this reel as published but did not return a published media ID."), outcomeUncertain: true };
    }
    if (status !== "FINISHED") {
      return { accountId: account.id, ok: false, pendingProviderId: post.pendingProviderId };
    }
    const published = await graphPost(`${igId}/media_publish`, {
      creation_id: post.pendingProviderId,
      access_token: account.token,
    }, true);
    if (published.error !== undefined) {
      return { ...fail(published.error), outcomeUncertain: published.outcomeUncertain };
    }
    return { accountId: account.id, ok: true, providerPostId: published.id };
  }

  const created = await graphPost(`${igId}/media`, {
    image_url: container.imageUrl,
    caption: container.caption,
    ...(post.locationId && { location_id: post.locationId }),
    access_token: account.token,
  });
  if (created.error !== undefined) return fail(created.error);

  const published = await graphPost(`${igId}/media_publish`, {
    creation_id: created.id,
    access_token: account.token,
  });
  if (published.error !== undefined) {
    return { ...fail(published.error), outcomeUncertain: published.outcomeUncertain };
  }
  return { accountId: account.id, ok: true, providerPostId: published.id };
}
