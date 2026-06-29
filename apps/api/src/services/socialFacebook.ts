import type { DispatchAccount, DispatchPost } from "./socialDispatch";
import type { PublishTargetResult } from "./socialPostCore";

// =====================================================================
// Facebook Page publisher — the first concrete publisher behind the social
// dispatch registry. buildFacebookFeedBody is pure + unit-tested; publishTo-
// Facebook does the gated Graph POST using the account's decrypted token +
// Page id (externalId). Other platforms plug in the same way.
// =====================================================================

const GRAPH = "https://graph.facebook.com/v19.0";

/** Build the /{page}/feed body: a message, plus a link if a media URL is one. */
export function buildFacebookFeedBody(post: DispatchPost): { message: string; link?: string } {
  const body: { message: string; link?: string } = { message: post.caption };
  const link = (post.mediaUrls ?? []).find((u) => /^https?:\/\//i.test(u));
  if (link) body.link = link;
  return body;
}

/** Publish a post to a Facebook Page feed. Never throws — returns a result. */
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
  const params = new URLSearchParams({ message: body.message, access_token: account.token });
  if (body.link) params.set("link", body.link);

  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(account.externalId)}/feed`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!res.ok || json.error) {
      return { accountId: account.id, ok: false, error: json.error?.message ?? `HTTP ${res.status}` };
    }
    return { accountId: account.id, ok: true };
  } catch (err) {
    return {
      accountId: account.id,
      ok: false,
      error: err instanceof Error ? err.message : "publish failed",
    };
  }
}
