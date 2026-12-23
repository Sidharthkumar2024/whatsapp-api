import type { DispatchAccount, DispatchPost } from "./socialDispatch";
import type { PublishTargetResult } from "./socialPostCore";
import { META_GRAPH_BASE } from "../lib/metaGraph";

// =====================================================================
// Facebook Page publisher — the first concrete publisher behind the social
// dispatch registry. buildFacebookFeedBody is pure + unit-tested; publishTo-
// Facebook does the gated Graph POST using the account's decrypted token +
// Page id (externalId). Other platforms plug in the same way.
// =====================================================================

const VIDEO_GRAPH = META_GRAPH_BASE.replace(/^https:\/\/graph\.facebook\.com(?=\/|$)/, "https://graph-video.facebook.com");

/** Build the /{page}/feed body: a message, plus a link if a media URL is one. */
export function buildFacebookFeedBody(post: DispatchPost): { message: string; link?: string } {
  const body: { message: string; link?: string } = { message: post.caption };
  const link = (post.mediaUrls ?? []).find((u) => /^https?:\/\//i.test(u));
  if (link) body.link = link;
  return body;
}

function facebookImageUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return !url.username && !url.password && /\.(?:jpe?g|png)$/i.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}

/** Publish an image, link, text or hosted video to a Facebook Page. */
export async function publishToFacebook(
  account: DispatchAccount,
  post: DispatchPost,
): Promise<PublishTargetResult> {
  if (!account.token) {
    return { accountId: account.id, ok: false, error: "no access token" };
  }
  if (!account.externalId) {
    return {
      accountId: account.id,
      ok: false,
      error: "no Facebook Page id — set it as the account's external id",
    };
  }
  const body = buildFacebookFeedBody(post);
  if (post.format === "REEL") {
    return { accountId: account.id, ok: false, error: "Facebook Reel publishing requires a separate upload workflow." };
  }
  const video = post.format === "VIDEO";
  if (video && !body.link) {
    return { accountId: account.id, ok: false, error: "Facebook requires a hosted video URL." };
  }
  const photo = video ? null : facebookImageUrl(body.link);
  const params = video ? new FormData() : new URLSearchParams();
  params.set("access_token", account.token);
  if (!video && post.locationId) params.set("place", post.locationId);
  if (video && body.link) {
    params.set("file_url", body.link);
    params.set("description", body.message);
    params.set("published", "true");
    if (post.title) params.set("title", post.title);
  } else if (photo) {
    params.set("caption", body.message);
    params.set("url", photo);
  } else {
    params.set("message", body.message);
    if (body.link) params.set("link", body.link);
  }

  try {
    const path = video ? "videos" : photo ? "photos" : "feed";
    const base = video ? VIDEO_GRAPH : META_GRAPH_BASE;
    const res = await fetch(`${base}/${encodeURIComponent(account.externalId)}/${path}`, {
      method: "POST",
      ...(video ? { body: params } : {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      }),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      post_id?: string;
      success?: boolean;
      error?: { message?: string };
    } | null;
    if (!res.ok || json?.error || json?.success === false) {
      return {
        accountId: account.id,
        ok: false,
        error: json?.error?.message ?? `HTTP ${res.status}`,
        outcomeUncertain: video
          ? res.status >= 500 || res.status === 408 || res.status === 409
          : res.status >= 500 && !json?.error,
      };
    }
    const providerPostId = video ? json?.id : json?.post_id || json?.id;
    if (typeof providerPostId !== "string" || !providerPostId.trim()) {
      return { accountId: account.id, ok: false, error: "Facebook did not return a published post ID", outcomeUncertain: true };
    }
    return { accountId: account.id, ok: true, providerPostId };
  } catch (err) {
    return {
      accountId: account.id,
      ok: false,
      error: err instanceof Error ? err.message : "publish failed",
      outcomeUncertain: true,
    };
  }
}
