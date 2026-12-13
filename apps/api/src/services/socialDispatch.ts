import type { SocialPlatform } from "./socialCore";
import type { PublishTargetResult } from "./socialPostCore";
import { publishToFacebook } from "./socialFacebook";
import { publishToInstagram } from "./socialInstagram";

// =====================================================================
// Resolve one provider publishing operation and preserve its delivery outcome.
// =====================================================================

export interface DispatchAccount {
  id: string;
  platform: string;
  handle: string;
  hasToken: boolean;
  /** Decrypted access token + provider external id (e.g. FB Page id), for live publish. */
  token?: string;
  externalId?: string | null;
}

export interface DispatchPost {
  caption: string;
  title?: string | null;
  format?: "FEED" | "VIDEO" | "REEL";
  pendingProviderId?: string;
  locationId?: string | null;
  mediaUrls: string[];
}

type Publisher = (account: DispatchAccount, post: DispatchPost) => Promise<PublishTargetResult>;

// Add a platform here once its live publisher is implemented. FACEBOOK +
// INSTAGRAM are wired; the rest return "not configured" until their publisher lands.
const PUBLISHERS: Partial<Record<SocialPlatform, Publisher>> = {
  FACEBOOK: publishToFacebook,
  INSTAGRAM: publishToInstagram,
};

/** Dispatch one post to one account. Never throws — failures come back as results. */
export async function dispatchOne(
  account: DispatchAccount,
  post: DispatchPost,
): Promise<PublishTargetResult> {
  if (!account.hasToken) {
    return { accountId: account.id, ok: false, error: "no access token" };
  }
  const publisher = PUBLISHERS[account.platform as SocialPlatform];
  if (!publisher) {
    return {
      accountId: account.id,
      ok: false,
      error: `${account.platform} live publishing is not configured`,
    };
  }
  try {
    return await publisher(account, account.platform === "INSTAGRAM" && post.format === "VIDEO" ? { ...post, format: "REEL" } : post);
  } catch {
    return {
      accountId: account.id,
      ok: false,
      outcomeUncertain: true,
      error: "Publishing confirmation is unavailable. Check the provider before trying again.",
    };
  }
}
