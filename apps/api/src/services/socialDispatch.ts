import type { SocialPlatform } from "./socialCore";
import type { PublishTargetResult } from "./socialPostCore";
import { publishToFacebook } from "./socialFacebook";
import { publishToInstagram } from "./socialInstagram";

// =====================================================================
// Social dispatch boundary — the single seam where a post is handed to a
// platform's publishing API. The registry is intentionally empty: real per-
// platform publishers require live OAuth credentials and are wired in later
// behind config. Until then dispatch returns a clear, non-throwing result so
// the scheduling pipeline runs end-to-end and the operator sees exactly why a
// target didn't publish. Dependency-free + unit-tested.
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
    return await publisher(account, post);
  } catch (err) {
    return {
      accountId: account.id,
      ok: false,
      error: err instanceof Error ? err.message : "dispatch failed",
    };
  }
}
