import type { PublishTargetResult } from "./socialPostCore";
import { linkedInHeaders, prepareLinkedInMedia, type LinkedInMedia } from "./socialLinkedInMedia";

const POSTS_URL = "https://api.linkedin.com/rest/posts";

export interface LinkedInPublishAccount {
  id: string;
  token: string;
  /** Verified member or organization URN authorized by the token. */
  authorUrn: string;
}

export interface LinkedInTextPost {
  commentary: string;
  due: boolean;
  title?: string | null;
  media?: LinkedInMedia;
  pendingProviderId?: string;
  beforePublish?: () => Promise<void>;
}

/** Publish an organic post at app dispatch time, after media is prepared. */
export async function publishToLinkedIn(account: LinkedInPublishAccount, post: LinkedInTextPost): Promise<PublishTargetResult> {
  const rejected = (error: string): PublishTargetResult => ({ accountId: account.id, ok: false, error, outcomeUncertain: false });
  const uncertain = (): PublishTargetResult => ({ accountId: account.id, ok: false, error: "LinkedIn did not confirm the post. Check LinkedIn before trying again.", outcomeUncertain: true });
  if (!post.due) return rejected("This post is not ready for dispatch.");
  if (!account.token || !/^urn:li:(?:person:[A-Za-z0-9_-]{1,128}|organization:[1-9][0-9]{0,29})$/.test(account.authorUrn)) {
    return rejected("Reconnect and verify the LinkedIn author.");
  }
  if (!post.commentary.trim() || [...post.commentary].length > 3000) return rejected("Enter LinkedIn post text of up to 3,000 characters.");
  if (post.title && [...post.title].length > 120) return rejected("Enter a media title of up to 120 characters.");
  let mediaUrn: string | undefined;
  if (post.media) {
    try {
      const prepared = await prepareLinkedInMedia(account, post.media, post.pendingProviderId);
      if (prepared.pending) return { accountId: account.id, ok: false, pendingProviderId: prepared.pending, outcomeUncertain: false };
      mediaUrn = prepared.ready;
    } catch { return rejected("LinkedIn could not prepare the media. Check the upload and account before retrying."); }
  } else if (post.pendingProviderId) return rejected("The saved video upload is unavailable. Review the post.");
  try { await post.beforePublish?.(); }
  catch { return rejected("Publishing access changed. Refresh the post and connection before retrying."); }

  try {
    const response = await fetch(POSTS_URL, {
      method: "POST",
      headers: linkedInHeaders(account.token),
      body: JSON.stringify({
        author: account.authorUrn,
        // Escape LinkedIn's reserved commentary syntax so plain text cannot generate a mention.
        commentary: post.commentary.replace(/[|{}@[\]()<>#\\*_~]/g, "\\$&"),
        visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
        ...(mediaUrn && { content: { media: { id: mediaUrn, ...(post.title?.trim() && { title: post.title.trim() }) } } }),
      }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status !== 201) {
      const data = await response.json().catch(() => null) as { status?: unknown } | null;
      return response.status >= 400 && response.status < 500 && response.status !== 408 && data?.status === response.status
        ? rejected("LinkedIn declined the post. Review the author access and content before retrying.")
        : uncertain();
    }
    const providerPostId = response.headers.get("x-restli-id");
    return providerPostId && /^urn:li:(?:share|ugcPost):[0-9]{1,40}$/.test(providerPostId)
      ? { accountId: account.id, ok: true, providerPostId }
      : uncertain();
  } catch {
    return uncertain();
  }
}
