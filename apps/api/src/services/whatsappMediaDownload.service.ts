import { storeMedia } from "../lib/mediaStorage";
import { META_GRAPH_BASE as GRAPH } from "../lib/metaGraph";

// Inbound WhatsApp media pipeline.
//
// A customer's image/video/audio/document arrives on the webhook as a media
// *id* only — the bytes must be fetched from Meta (two hops: resolve a
// short-lived URL for the id, then download it with the same bearer token),
// then stored in our public media bucket so the inbox can render it and so the
// URL is stable. This module is the pure, testable core; the webhook wires it
// with the number's access token (kept there, where token resolution lives).

export type InboundMediaKind = "image" | "video" | "audio" | "document" | "sticker";

// Meta mime type → file extension. Falls back to the mime subtype.
const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/amr": "amr",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

export function extForMime(mimeType: string): string {
  const clean = (mimeType || "").split(";")[0].trim().toLowerCase();
  if (MIME_EXT[clean]) return MIME_EXT[clean];
  const sub = clean.split("/")[1];
  return sub && /^[a-z0-9]{1,8}$/.test(sub) ? sub : "bin";
}

/**
 * Pull the media id + caption out of an inbound Meta message. Returns null for
 * non-media messages (text / interactive / etc.).
 */
export function extractInboundMedia(msg: {
  type: string;
  image?: { id: string; caption?: string };
  video?: { id: string; caption?: string };
  audio?: { id: string };
  document?: { id: string; caption?: string; filename?: string };
  sticker?: { id: string };
}): { kind: InboundMediaKind; mediaId: string; caption: string } | null {
  switch (msg.type) {
    case "image":
      return msg.image ? { kind: "image", mediaId: msg.image.id, caption: msg.image.caption ?? "" } : null;
    case "video":
      return msg.video ? { kind: "video", mediaId: msg.video.id, caption: msg.video.caption ?? "" } : null;
    case "audio":
      return msg.audio ? { kind: "audio", mediaId: msg.audio.id, caption: "" } : null;
    case "document":
      return msg.document
        ? {
            kind: "document",
            mediaId: msg.document.id,
            caption: msg.document.caption ?? msg.document.filename ?? "",
          }
        : null;
    case "sticker":
      return msg.sticker ? { kind: "sticker", mediaId: msg.sticker.id, caption: "" } : null;
    default:
      return null;
  }
}

/**
 * Download an inbound media object from Meta and store it publicly.
 * Returns an absolute URL (so the web renders it directly and it matches the
 * shape of outbound media) plus the mime type.
 *
 * `apiBase` is the absolute origin to prefix the stored path with — defaults to
 * `API_URL` from env. The bearer token is the number's WhatsApp access token,
 * resolved by the caller.
 */
export async function downloadWhatsAppMedia(args: {
  mediaId: string;
  phoneNumberId: string;
  tenantId: string;
  accessToken: string;
  apiBase?: string;
}): Promise<{ mediaUrl: string; mimeType: string; sizeBytes: number }> {
  // 1. Resolve the id → a short-lived download URL + mime type.
  const metadataUrl = new URL(`${GRAPH}/${encodeURIComponent(args.mediaId)}`);
  metadataUrl.searchParams.set("phone_number_id", args.phoneNumberId);
  const metaRes = await fetch(metadataUrl, {
    headers: { Authorization: `Bearer ${args.accessToken}` }, signal: AbortSignal.timeout(20_000) });
  if (!metaRes.ok) {
    throw new Error(`Meta media lookup failed (${metaRes.status})`);
  }
  const meta = (await metaRes.json()) as { url?: string; mime_type?: string };
  if (!meta.url) {
    throw new Error("Meta media response had no download url");
  }
  const mimeType = meta.mime_type ?? "application/octet-stream";

  // 2. Download the bytes (Meta's CDN URL still needs the bearer token).
  const binRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${args.accessToken}` }, signal: AbortSignal.timeout(60_000) });
  if (!binRes.ok) {
    throw new Error(`Meta media download failed (${binRes.status})`);
  }
  const buffer = Buffer.from(await binRes.arrayBuffer());

  // 3. Store to our public bucket (unguessable id, publicly servable).
  const stored = await storeMedia({
    tenantId: args.tenantId,
    ext: extForMime(mimeType),
    buffer,
  });

  // 4. Absolute URL for rendering + consistency with outbound media.
  const base = (args.apiBase ?? process.env.API_URL ?? "").replace(/\/+$/, "");
  const mediaUrl = base ? `${base}${stored.url}` : stored.url;
  return { mediaUrl, mimeType, sizeBytes: stored.sizeBytes };
}
