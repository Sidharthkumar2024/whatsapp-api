// Pure formatting/validation helpers for the WhatsApp inbox. Extracted from the
// component so they can be unit-tested (they encode real rules: which files the
// server accepts, and how a message previews in the conversation list).

// The MIME types the server-side WhatsApp media validator accepts. Reject
// anything else client-side with a clear message instead of a confusing 400.
export const SEND_MEDIA: Record<"image" | "video" | "audio" | "document", string[]> = {
  image: ["image/jpeg", "image/png"],
  video: ["video/mp4", "video/3gpp"],
  // Meta-sendable audio formats (WhatsApp voice notes are audio/ogg opus).
  audio: ["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"],
  document: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/plain",
  ],
};

export function resolveSendKind(
  mime: string,
): "image" | "video" | "audio" | "document" | null {
  for (const k of ["image", "video", "audio", "document"] as const) {
    if (SEND_MEDIA[k].includes(mime)) return k;
  }
  return null;
}

// Chat-list preview: show a media label like WhatsApp ("📷 Photo") instead of
// an empty/placeholder body when the last message is a media attachment, and
// collapse a location message to its label line (not the raw maps URL).
/** WhatsApp told us a message arrived but did not pass on what it says. */
export function isUnreadableInbound(message: { content: string; direction?: string }): boolean {
  return message.direction === "INBOUND" && /^\[(?:unsupported|unknown)\]$/i.test(message.content.trim());
}

export function inboxMessageText(message: { content: string; direction?: string }): string {
  if (isUnreadableInbound(message)) {
    return "WhatsApp did not share what this message says. Ask them to send it again as text or a photo.";
  }
  return message.content;
}

export function previewText(m: { content: string; mediaType?: string | null; direction?: string }): string {
  const cap = m.content?.trim();
  if (m.mediaType === "image") return cap ? `📷 ${cap}` : "📷 Photo";
  if (m.mediaType === "video") return cap ? `🎥 ${cap}` : "🎥 Video";
  if (m.mediaType === "audio") return cap ? `🎤 ${cap}` : "🎤 Voice message";
  if (m.mediaType === "document") return cap ? `📄 ${cap}` : "📄 Document";
  if (cap?.startsWith("📍")) return cap.split("\n")[0];
  if (isUnreadableInbound(m)) return "Message type not supported";
  return inboxMessageText(m);
}
