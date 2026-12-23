import { randomUUID } from "node:crypto";
import type { PublishTargetResult } from "./socialPostCore";

const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet%2Cstatus";
export const MAX_YOUTUBE_UPLOAD_BYTES = 20 * 1024 * 1024;

export type YouTubePrivacy = "private" | "unlisted" | "public";

export interface YouTubePublishAccount {
  id: string;
  token: string;
  /** Verified with the same authorized channel credentials. */
  channelId: string;
}

export interface YouTubePublishVideo {
  title: string;
  description: string;
  categoryId: string;
  privacyStatus: YouTubePrivacy;
  madeForKids: boolean;
  /** Verified tenant-owned MP4 bytes. */
  video: Buffer;
  due: boolean;
}

/** Upload at the app's dispatch time. The receipt confirms upload, not playback or public visibility. */
export async function publishToYouTube(account: YouTubePublishAccount, post: YouTubePublishVideo): Promise<PublishTargetResult> {
  const rejected = (error: string): PublishTargetResult => ({ accountId: account.id, ok: false, error, outcomeUncertain: false });
  const uncertain = (): PublishTargetResult => ({ accountId: account.id, ok: false, error: "YouTube upload was not confirmed. Check YouTube Studio before trying again.", outcomeUncertain: true });
  if (!post.due) return rejected("This video is not ready for dispatch.");
  if (!account.token || !/^UC[A-Za-z0-9_-]{22}$/.test(account.channelId)) return rejected("Reconnect and verify the YouTube channel.");
  if (!post.title.trim() || [...post.title].length > 100 || /[<>]/.test(post.title)) {
    return rejected("Enter a YouTube title of up to 100 characters without angle brackets.");
  }
  if (Buffer.byteLength(post.description, "utf8") > 5000 || /[<>]/.test(post.description)) {
    return rejected("Enter a YouTube description of up to 5,000 bytes without angle brackets.");
  }
  if (!/^[1-9][0-9]{0,9}$/.test(post.categoryId) || !(post.privacyStatus === "private" || post.privacyStatus === "unlisted" || post.privacyStatus === "public") || typeof post.madeForKids !== "boolean") {
    return rejected("Choose a YouTube category, visibility and made-for-kids setting.");
  }
  if (post.video.length < 12 || post.video.length > MAX_YOUTUBE_UPLOAD_BYTES || post.video.toString("ascii", 4, 8) !== "ftyp") {
    return rejected("Choose an MP4 video within the upload limit.");
  }

  const metadata = JSON.stringify({
    snippet: { title: post.title, description: post.description, categoryId: post.categoryId },
    status: { privacyStatus: post.privacyStatus, selfDeclaredMadeForKids: post.madeForKids },
  });
  const boundary = `nexa-${randomUUID()}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`),
    post.video,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  try {
    const response = await fetch(UPLOAD_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });
    const data = await response.json().catch(() => null) as {
      id?: unknown;
      snippet?: { channelId?: unknown };
      status?: { privacyStatus?: unknown };
      error?: { code?: unknown };
    } | null;
    if (!response.ok) {
      return response.status >= 400 && response.status < 500 && response.status !== 408 && data?.error?.code === response.status
        ? rejected("YouTube declined the upload. Review the channel access and video settings before retrying.")
        : uncertain();
    }
    if (typeof data?.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(data.id) || data.snippet?.channelId !== account.channelId || data.status?.privacyStatus !== post.privacyStatus) {
      return uncertain();
    }
    return { accountId: account.id, ok: true, providerPostId: data.id };
  } catch {
    return uncertain();
  }
}
