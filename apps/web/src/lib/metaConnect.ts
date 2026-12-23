export type MetaPublishPlatform = "FACEBOOK" | "INSTAGRAM";

export interface MetaPublishingAsset {
  id: string;
  name: string;
  pageId: string;
  pageName: string;
}

export interface MetaConnectAttempt {
  status: "PENDING" | "SELECT_ASSET" | "ERROR" | "CONNECTED";
  platform: MetaPublishPlatform;
  assets: MetaPublishingAsset[];
  error?: string;
  accountId?: string;
}

export const metaConnectApi = "/api/v1/social/meta/oauth";
export const metaPlatformLabel = (platform: MetaPublishPlatform) => platform === "FACEBOOK" ? "Facebook" : "Instagram";
export const validMetaAttemptId = (value: string) => /^[A-Za-z0-9_-]{43}$/.test(value);

/** Only the API's Meta authorization endpoint may receive this navigation. */
export function metaAuthorizationUrl(value: string): string {
  const url = new URL(value);
  if (url.origin !== "https://www.facebook.com" || url.username || url.password ||
      !/^\/v\d+\.\d+\/dialog\/oauth$/.test(url.pathname) || url.hash) {
    throw new Error("Unverified Meta sign-in destination.");
  }
  return url.href;
}
