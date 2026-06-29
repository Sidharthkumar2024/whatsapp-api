import type { DispatchAccount, DispatchPost } from "./socialDispatch";
import type { PublishTargetResult } from "./socialPostCore";

// =====================================================================
// Instagram publisher — like Facebook, but IG Graph publishing is a 2-step flow
// (create a media container, then publish it) and REQUIRES an image/video URL
// (no text-only posts). instagramMediaContainer is pure + unit-tested; the
// 2-step POST is the gated boundary using the account token + IG user id.
// =====================================================================

const GRAPH = "https://graph.facebook.com/v19.0";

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
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const params = new URLSearchParams(fields);
  try {
    const res = await fetch(`${GRAPH}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!res.ok || json.error) return { ok: false, error: json.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, id: json.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "request failed" };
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
  const container = instagramMediaContainer(post);
  if (!container) return fail("Instagram requires an image or video URL");

  const igId = encodeURIComponent(account.externalId);
  const created = await graphPost(`${igId}/media`, {
    image_url: container.imageUrl,
    caption: container.caption,
    access_token: account.token,
  });
  if (!created.ok || !created.id) return fail(created.error ?? "media container failed");

  const published = await graphPost(`${igId}/media_publish`, {
    creation_id: created.id,
    access_token: account.token,
  });
  if (!published.ok) return fail(published.error ?? "media publish failed");
  return { accountId: account.id, ok: true };
}
