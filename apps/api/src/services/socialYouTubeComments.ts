import { z } from "zod";
import { requestPublicBytes } from "./flow/flowHttp";

const API = "https://www.googleapis.com/youtube/v3/";
const id = z.string().min(1).max(256).refine(value => !/\s/.test(value) && !Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127));
const snippet = z.object({ textOriginal: z.string().max(40_000).optional(), textDisplay: z.string().max(40_000).optional(),
  publishedAt: z.string().datetime(), authorChannelId: z.object({ value: id }).optional() });
const threadSchema = z.object({ id, snippet: z.object({ videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/), canReply: z.boolean(),
  topLevelComment: z.object({ id, snippet }) }) });
export interface YouTubePublicComment { threadId: string; commentId: string; videoId: string; canReply: boolean; text: string; publishedAt: Date; authorChannelId: string | null }
export class YouTubeCommentError extends Error {
  constructor(public code: "ACCESS" | "QUOTA" | "UNAVAILABLE" | "INVALID") { super(`YouTube comment access: ${code}`); }
}
async function limitedJson(response: Response) {
  if (!response.body) throw new YouTubeCommentError("UNAVAILABLE");
  const reader = response.body.getReader(); const parts: Uint8Array[] = []; let size = 0;
  try {
    let done = false;
    while (!done) { const part = await reader.read(); done = part.done; if (part.done) break; size += part.value.length;
      if (size > 8 * 1024 * 1024) throw new YouTubeCommentError("UNAVAILABLE"); parts.push(part.value); }
  } finally { await reader.cancel().catch(() => undefined); }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown; } catch { throw new YouTubeCommentError("INVALID"); }
}
async function get(token: string, resource: string, params: Record<string, string>) {
  const url = new URL(resource, API); for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    const body = await limitedJson(response).catch(() => null) as { error?: { errors?: Array<{ reason?: string }> } } | null;
    const quota = body?.error?.errors?.some(error => ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"].includes(error.reason ?? ""));
    throw new YouTubeCommentError(quota || response.status === 429 ? "QUOTA" : [401, 403].includes(response.status) ? "ACCESS" : "UNAVAILABLE");
  }
  return limitedJson(response);
}
function comment(row: z.infer<typeof threadSchema>): YouTubePublicComment {
  const source = row.snippet.topLevelComment;
  return { threadId: row.id, commentId: source.id, videoId: row.snippet.videoId, canReply: row.snippet.canReply,
    text: source.snippet.textOriginal ?? source.snippet.textDisplay ?? "", publishedAt: new Date(source.snippet.publishedAt), authorChannelId: source.snippet.authorChannelId?.value ?? null };
}
export async function listYouTubeCommentThreads(token: string, channelId: string, pageToken?: string | null) {
  const body = z.object({ items: z.array(threadSchema).max(100).default([]), nextPageToken: z.string().max(4096).optional() }).safeParse(await get(token, "commentThreads", {
    part: "snippet", allThreadsRelatedToChannelId: channelId, order: "time", moderationStatus: "published", textFormat: "plainText", maxResults: "50", ...(pageToken && { pageToken }),
  }));
  if (!body.success) throw new YouTubeCommentError("INVALID");
  return { items: body.data.items.map(comment), nextPageToken: body.data.nextPageToken ?? null };
}
export async function verifyYouTubeVideoOwners(token: string, videoIds: string[], channelId: string) {
  if (!videoIds.length) return new Set<string>();
  const body = z.object({ items: z.array(z.object({ id: z.string(), snippet: z.object({ channelId: z.string() }), status: z.object({ privacyStatus: z.string() }) })).max(50) })
    .safeParse(await get(token, "videos", { part: "snippet,status", id: [...new Set(videoIds)].join(",") }));
  if (!body.success) throw new YouTubeCommentError("INVALID");
  return new Set(body.data.items.filter(video => video.snippet.channelId === channelId && ["public", "unlisted"].includes(video.status.privacyStatus)).map(video => video.id));
}
export async function inspectYouTubeComment(token: string, expected: { commentId: string; videoId: string; threadId: string }, channelId: string) {
  const raw = z.object({ items: z.array(z.object({ id, snippet: snippet.extend({ videoId: z.string() }) })).max(1) })
    .safeParse(await get(token, "comments", { part: "snippet", id: expected.commentId, textFormat: "plainText" }));
  const node = raw.success ? raw.data.items[0] : null;
  if (!node || node.id !== expected.commentId || node.snippet.videoId !== expected.videoId || !(await verifyYouTubeVideoOwners(token, [expected.videoId], channelId)).has(expected.videoId)) return null;
  const thread = z.object({ items: z.array(threadSchema).max(1) }).safeParse(await get(token, "commentThreads", { part: "snippet", id: expected.threadId, textFormat: "plainText" }));
  const selected = thread.success ? thread.data.items.find(row => row.id === expected.threadId && row.snippet.videoId === expected.videoId && row.snippet.topLevelComment.id === expected.commentId) : null;
  if (!selected?.snippet.canReply) return null;
  let pageToken: string | undefined;
  for (let page = 0; page < 2; page++) {
    const replies = z.object({ items: z.array(z.object({ snippet: z.object({ authorChannelId: z.object({ value: id }).optional() }) })).max(100), nextPageToken: z.string().max(4096).optional() })
      .safeParse(await get(token, "comments", { part: "snippet", parentId: expected.commentId, maxResults: "100", textFormat: "plainText", ...(pageToken && { pageToken }) }));
    if (!replies.success || replies.data.items.some(reply => !reply.snippet.authorChannelId || reply.snippet.authorChannelId.value === channelId)) return null;
    pageToken = replies.data.nextPageToken; if (!pageToken) return node.snippet.textOriginal ?? node.snippet.textDisplay ?? "";
  }
  return null;
}
export async function sendYouTubeCommentReply(token: string, parentId: string, text: string, channelId: string, beforeRequest?: () => Promise<void>) {
  let started = false;
  try {
    const response = await requestPublicBytes(`${API}comments?part=snippet`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { parentId, textOriginal: text } }), httpsOnly: true, maxResponseBytes: 128 * 1024, signal: AbortSignal.timeout(15_000),
      beforeRequest: async () => { await beforeRequest?.(); started = true; } });
    if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) return { status: "FAILED" as const, reason: response.status === 401 || response.status === 403 ? "PERMISSION_REJECTED" : "PROVIDER_REJECTED" };
    const body = z.object({ id, snippet: z.object({ parentId: id, authorChannelId: z.object({ value: id }) }) }).safeParse(response.body ? JSON.parse(response.body.toString("utf8")) : null);
    return response.status >= 200 && response.status < 300 && body.success && body.data.snippet.parentId === parentId && body.data.snippet.authorChannelId.value === channelId
      ? { status: "SENT" as const, providerReplyId: body.data.id } : { status: "UNKNOWN" as const, reason: "RECEIPT_UNCONFIRMED" };
  } catch (error) { if (!started) throw error; return { status: "UNKNOWN" as const, reason: "RECEIPT_UNCONFIRMED" }; }
}
