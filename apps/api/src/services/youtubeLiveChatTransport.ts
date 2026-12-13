import { z } from "zod";
import { requestPublicBytes } from "./flow/flowHttp";
import { youtubeVideoId } from "./youtubeLiveChatCore";

const API = "https://youtube.googleapis.com/youtube/v3/";
const channelIdSchema = z.string().regex(/^UC[A-Za-z0-9_-]{22}$/);
const id = z.string().min(1).max(512).refine(value => !/\s/.test(value) && !Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127));
export class YouTubeLiveChatError extends Error {
  constructor(public code: "ACCESS" | "QUOTA" | "ENDED" | "DISABLED" | "UNAVAILABLE" | "INVALID") { super(`YouTube live chat: ${code}`); }
}
async function readJson(response: Response) {
  if (!response.body) throw new YouTubeLiveChatError("INVALID");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    let done = false;
    while (!done) { const part = await reader.read(); done = part.done; if (part.done) break; size += part.value.length;
      if (size > 2 * 1024 * 1024) throw new YouTubeLiveChatError("INVALID"); chunks.push(part.value); }
  } finally { await reader.cancel().catch(() => undefined); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; } catch { throw new YouTubeLiveChatError("INVALID"); }
}
async function get(token: string, resource: string, params: Record<string, string>) {
  const url = new URL(resource, API); for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15_000) });
  const body = await readJson(response).catch(error => { if (response.ok) throw error; return null; });
  if (!response.ok) {
    const parsed = z.object({ error: z.object({ errors: z.array(z.object({ reason: z.string() })).optional() }) }).safeParse(body);
    const reasons = parsed.success ? parsed.data.error.errors?.map(error => error.reason) ?? [] : [];
    const code = reasons.includes("liveChatEnded") ? "ENDED" : reasons.includes("liveChatDisabled") ? "DISABLED"
      : response.status === 429 || reasons.some(reason => /quota|rateLimit|dailyLimit/i.test(reason)) ? "QUOTA"
      : [401, 403].includes(response.status) ? "ACCESS" : "UNAVAILABLE";
    throw new YouTubeLiveChatError(code);
  }
  return body;
}
export async function inspectYouTubeLiveVideo(token: string, videoId: string, channelId: string) {
  youtubeVideoId.parse(videoId); channelIdSchema.parse(channelId);
  const body = z.object({ items: z.array(z.object({ id: youtubeVideoId,
    snippet: z.object({ channelId: channelIdSchema, title: z.string().max(1000).optional() }),
    status: z.object({ madeForKids: z.boolean().optional(), selfDeclaredMadeForKids: z.boolean().optional() }),
    liveStreamingDetails: z.object({ activeLiveChatId: id.optional(), actualEndTime: z.string().optional() }).optional(),
  })).max(1) }).safeParse(await get(token, "videos", { part: "snippet,status,liveStreamingDetails", id: videoId }));
  if (!body.success) throw new YouTubeLiveChatError("INVALID");
  const video = body.data.items[0];
  if (!video || video.id !== videoId || video.snippet.channelId !== channelId) throw new YouTubeLiveChatError("ACCESS");
  if (video.status.madeForKids || video.status.selfDeclaredMadeForKids) throw new YouTubeLiveChatError("DISABLED");
  if (video.liveStreamingDetails?.actualEndTime) throw new YouTubeLiveChatError("ENDED");
  if (!video.liveStreamingDetails?.activeLiveChatId) throw new YouTubeLiveChatError("DISABLED");
  return { videoId, channelId, liveChatId: video.liveStreamingDetails.activeLiveChatId, title: video.snippet.title ?? "" };
}
const messageSchema = z.object({ id, snippet: z.object({ liveChatId: id, type: z.string(), publishedAt: z.string().datetime(),
  authorChannelId: channelIdSchema.optional(), textMessageDetails: z.object({ messageText: z.string().max(40_000) }).optional(),
}), authorDetails: z.object({ channelId: channelIdSchema.optional(), isChatOwner: z.boolean().optional() }).optional() });
export interface YouTubeLiveText { messageId: string; liveChatId: string; publishedAt: Date; authorChannelId: string; text: string }
export async function listYouTubeLiveChatMessages(token: string, liveChatId: string, ownerChannelId: string, pageToken?: string | null) {
  id.parse(liveChatId); channelIdSchema.parse(ownerChannelId);
  const result = z.object({ items: z.array(messageSchema).max(2000).default([]), nextPageToken: z.string().min(1).max(4096).optional(),
    pollingIntervalMillis: z.number().int().min(0).max(86_400_000), offlineAt: z.string().optional() })
    .safeParse(await get(token, "liveChat/messages", { part: "snippet,authorDetails", liveChatId, maxResults: "200", ...(pageToken && { pageToken }) }));
  if (!result.success || result.data.items.some(message => message.snippet.liveChatId !== liveChatId)) throw new YouTubeLiveChatError("INVALID");
  if (result.data.offlineAt) throw new YouTubeLiveChatError("ENDED");
  const items: YouTubeLiveText[] = [];
  for (const message of result.data.items) {
    const author = message.snippet.authorChannelId ?? message.authorDetails?.channelId;
    if (message.snippet.type !== "textMessageEvent" || !author || author === ownerChannelId || message.authorDetails?.isChatOwner ||
      message.snippet.authorChannelId && message.authorDetails?.channelId && message.snippet.authorChannelId !== message.authorDetails.channelId || !message.snippet.textMessageDetails) continue;
    items.push({ messageId: message.id, liveChatId, authorChannelId: author, publishedAt: new Date(message.snippet.publishedAt), text: message.snippet.textMessageDetails.messageText });
  }
  return { items, nextPageToken: result.data.nextPageToken ?? null, pollingIntervalMillis: Math.max(1000, result.data.pollingIntervalMillis) };
}
export async function sendYouTubeLiveChatText(token: string, liveChatId: string, text: string, channelId: string, beforeRequest?: () => Promise<void>) {
  id.parse(liveChatId); channelIdSchema.parse(channelId);
  if (!text.trim() || [...text].length > 200) throw new YouTubeLiveChatError("INVALID");
  let started = false;
  try {
    const response = await requestPublicBytes(`${API}liveChat/messages?part=snippet,authorDetails`, { method: "POST", httpsOnly: true,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { liveChatId, type: "textMessageEvent", textMessageDetails: { messageText: text } } }),
      maxResponseBytes: 128 * 1024, signal: AbortSignal.timeout(15_000), beforeRequest: async () => { await beforeRequest?.(); started = true; } });
    if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) return { status: "FAILED" as const, reason: "PROVIDER_REJECTED" };
    const body = messageSchema.safeParse(response.body ? JSON.parse(response.body.toString("utf8")) : null);
    return response.status >= 200 && response.status < 300 && body.success && body.data.snippet.liveChatId === liveChatId &&
      body.data.snippet.authorChannelId === channelId && body.data.snippet.type === "textMessageEvent" && body.data.snippet.textMessageDetails?.messageText === text
      ? { status: "SENT" as const, providerReplyId: body.data.id } : { status: "UNKNOWN" as const, reason: "RECEIPT_UNCONFIRMED" };
  } catch (error) { if (!started) throw error; return { status: "UNKNOWN" as const, reason: "RECEIPT_UNCONFIRMED" }; }
}
