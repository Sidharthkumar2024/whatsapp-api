import { z } from "zod";

export const LINKEDIN_VERSION = "202611";
export const linkedInHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`, "Content-Type": "application/json",
  "Linkedin-Version": LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0",
});
export interface LinkedInMedia { kind: "image" | "video"; bytes: Buffer }
const urn = (kind: "image" | "video") => new RegExp(`^urn:li:${kind}:[A-Za-z0-9_-]{1,128}$`);
const imageResponse = z.object({ value: z.object({ image: z.string(), uploadUrl: z.string(), uploadUrlExpiresAt: z.number().int() }) });
const videoResponse = z.object({ value: z.object({ video: z.string(), uploadToken: z.string().max(8192), uploadUrlsExpireAt: z.number().int(),
  uploadInstructions: z.array(z.object({ uploadUrl: z.string(), firstByte: z.number().int().nonnegative(), lastByte: z.number().int().nonnegative() })).min(1).max(16),
}) });
const API = "https://api.linkedin.com/rest";
const failure = () => new Error("LinkedIn media could not be prepared. Review the upload and connection before retrying.");

/** Finalization expects the opaque ID, without the HTTP strong-ETag quotes. */
export function linkedInPartId(etag: string | null): string | null {
  if (!etag || /^W\//i.test(etag)) return null;
  const quoted = /^"([\x21\x23-\x7e]{1,4096})"$/.exec(etag);
  if (quoted) return quoted[1];
  return /^[\x21\x23-\x7e]{1,4096}$/.test(etag) ? etag : null;
}

/** Only LinkedIn's documented upload host/path receives bytes, never redirects. */
function uploadUrl(raw: string) {
  const url = new URL(raw);
  if (raw.length > 8192 || url.origin !== "https://www.linkedin.com" || url.username || url.password ||
      !/^\/dms-uploads\/[A-Za-z0-9_-]+\//.test(url.pathname)) throw failure();
  return url.href;
}

async function jsonRequest(url: string, token: string, body?: unknown) {
  const response = await fetch(url, { method: body === undefined ? "GET" : "POST", headers: linkedInHeaders(token),
    ...(body !== undefined && { body: JSON.stringify(body) }), redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw failure();
  return response.json();
}

export type LinkedInPrepared = { ready: string; pending?: never } | { pending: string; ready?: never };

/** Media writes cannot publish a post. A resumed video never initializes again. */
export async function prepareLinkedInMedia(account: { token: string; authorUrn: string }, media: LinkedInMedia, pendingUrn?: string): Promise<LinkedInPrepared> {
  if (!media.bytes.length || media.bytes.length > (media.kind === "video" ? 16 : 5) * 1024 * 1024) throw failure();
  if (pendingUrn) {
    if (media.kind !== "video" || !urn("video").test(pendingUrn)) throw failure();
    let response: Response;
    try {
      response = await fetch(`${API}/videos/${encodeURIComponent(pendingUrn)}`, { headers: linkedInHeaders(account.token),
        redirect: "error", signal: AbortSignal.timeout(15_000) });
    } catch { return { pending: pendingUrn }; }
    if (response.status >= 500 || response.status === 429 || response.status === 408) return { pending: pendingUrn };
    if (!response.ok) throw failure();
    const video = await response.json().catch(() => null) as { owner?: unknown; id?: unknown; status?: unknown } | null;
    if (video?.owner !== account.authorUrn || video.id !== pendingUrn) throw failure();
    if (video.status === "AVAILABLE") return { ready: pendingUrn };
    if (["WAITING_UPLOAD", "PROCESSING", "WAITING_PROCESSING"].includes(String(video.status))) return { pending: pendingUrn };
    throw failure();
  }

  if (media.kind === "image") {
    const result = imageResponse.safeParse(await jsonRequest(`${API}/images?action=initializeUpload`, account.token,
      { initializeUploadRequest: { owner: account.authorUrn } }));
    if (!result.success || !urn("image").test(result.data.value.image) || result.data.value.uploadUrlExpiresAt <= Date.now()) throw failure();
    const value = result.data.value;
    const uploaded = await fetch(uploadUrl(value.uploadUrl), { method: "PUT", headers: { Authorization: `Bearer ${account.token}`, "Content-Type": "image/jpeg" },
      body: new Uint8Array(media.bytes), redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (!uploaded.ok) throw failure();
    // Member write scope cannot GET versioned Images. The Posts receipt below
    // confirms creation; LinkedIn can still process/display the image afterwards.
    return { ready: value.image };
  }

  const result = videoResponse.safeParse(await jsonRequest(`${API}/videos?action=initializeUpload`, account.token,
    { initializeUploadRequest: { owner: account.authorUrn, fileSizeBytes: media.bytes.length, uploadCaptions: false, uploadThumbnail: false } }));
  if (!result.success || !urn("video").test(result.data.value.video) || result.data.value.uploadUrlsExpireAt <= Date.now()) throw failure();
  const value = result.data.value;
  let nextByte = 0;
  // Validate the complete response before sending the first byte.
  for (const part of value.uploadInstructions) {
    uploadUrl(part.uploadUrl);
    if (part.firstByte !== nextByte || part.lastByte < part.firstByte || part.lastByte >= media.bytes.length) throw failure();
    nextByte = part.lastByte + 1;
  }
  if (nextByte !== media.bytes.length) throw failure();
  const uploadedPartIds: string[] = [];
  for (const part of value.uploadInstructions) {
    // Signed video URLs do not accept OAuth Authorization headers.
    const uploaded = await fetch(uploadUrl(part.uploadUrl), { method: "PUT", headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array(media.bytes.subarray(part.firstByte, part.lastByte + 1)), redirect: "error", signal: AbortSignal.timeout(30_000) });
    const partId = linkedInPartId(uploaded.headers.get("etag"));
    if (!uploaded.ok || !partId) throw failure();
    uploadedPartIds.push(partId);
  }
  const finalized = await fetch(`${API}/videos?action=finalizeUpload`, { method: "POST", headers: linkedInHeaders(account.token),
    body: JSON.stringify({ finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken, uploadedPartIds } }),
    redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!finalized.ok) throw failure();
  return { pending: value.video };
}
