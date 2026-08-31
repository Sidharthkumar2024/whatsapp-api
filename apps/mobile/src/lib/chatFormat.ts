export interface ConversationPreviewMessage {
  content?: string | null;
  direction?: "INBOUND" | "OUTBOUND";
  mediaType?: string | null;
}

export function conversationPreview(message?: ConversationPreviewMessage | null): string {
  if (!message) return "No messages yet";
  const prefix = message.direction === "OUTBOUND" ? "You: " : "";
  const body = message.content?.trim();
  if (body) return `${prefix}${body}`;
  if (message.mediaType === "image") return `${prefix}📷 Photo`;
  if (message.mediaType === "video") return `${prefix}🎥 Video`;
  if (message.mediaType === "audio") return `${prefix}🎤 Voice message`;
  if (message.mediaType === "document") return `${prefix}📄 Document`;
  return `${prefix}Message`;
}

export function appendEmoji(draft: string, emoji: string): string {
  if (!draft) return emoji;
  return /\s$/u.test(draft) ? `${draft}${emoji}` : `${draft} ${emoji}`;
}

export function messageDayLabel(iso: string, now = new Date()): string {
  const value = new Date(iso);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const deltaDays = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (deltaDays === 0) return "Today";
  if (deltaDays === 1) return "Yesterday";
  return value.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: value.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}
