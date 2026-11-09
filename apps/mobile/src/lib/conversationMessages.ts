interface ThreadMessage {
  id: string;
  createdAt: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
}

export function mergeConversationMessages<T extends ThreadMessage>(current: T[], snapshot: T[]): T[] {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of snapshot) {
    const existing = messages.get(message.id);
    // An overlapping request may have read the row before the attachment was saved.
    messages.set(message.id, existing?.mediaUrl && !message.mediaUrl
      ? { ...message, mediaUrl: existing.mediaUrl, mediaType: existing.mediaType }
      : message);
  }
  return [...messages.values()].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
}
