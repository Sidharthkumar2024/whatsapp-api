import { isMetaSocialPublicEnabled } from "./metaPublicAvailability";

export const INBOX_CHANNELS = [
  { key: "WHATSAPP", label: "WhatsApp", icon: "logo-whatsapp" },
  { key: "INSTAGRAM", label: "Instagram", icon: "logo-instagram" },
  { key: "FACEBOOK", label: "Messenger", icon: "logo-facebook" },
  { key: "WEBCHAT", label: "Website chat", icon: "chatbubbles-outline" },
] as const;
export type InboxChannel = typeof INBOX_CHANNELS[number]["key"];
export type InboxChannelFilter = InboxChannel | "ALL";
export type ChannelAvailability = { channels: Record<InboxChannel, boolean> & { TELEGRAM?: boolean }; updatedAt: string | null };

export function parseChannelAvailability(value: unknown): ChannelAvailability | null {
  if (!value || typeof value !== "object" || !("channels" in value) || !("updatedAt" in value)) return null;
  if (!value.channels || typeof value.channels !== "object") return null;
  const channels = value.channels as Record<string, unknown>;
  if (INBOX_CHANNELS.some(channel => typeof channels[channel.key] !== "boolean")) return null;
  // A newer server can enable an unsupported native channel without disabling
  // the supported Inbox. Unknown channels still never acquire reply tools.
  if ("TELEGRAM" in channels && typeof channels.TELEGRAM !== "boolean") return null;
  if (value.updatedAt !== null && (typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt)))) return null;
  return { channels: { WHATSAPP: channels.WHATSAPP === true, INSTAGRAM: channels.INSTAGRAM === true, FACEBOOK: channels.FACEBOOK === true, WEBCHAT: channels.WEBCHAT === true }, updatedAt: value.updatedAt };
}
export function availableInboxChannels(value: ChannelAvailability | null) {
  return INBOX_CHANNELS.filter(channel => value?.channels?.[channel.key] === true);
}
export function visibleInboxChannels(value: ChannelAvailability | null, selected: InboxChannelFilter = "ALL") {
  return availableInboxChannels(value).filter(channel => isMetaSocialPublicEnabled()
    || channel.key !== "INSTAGRAM" && channel.key !== "FACEBOOK" || channel.key === selected);
}
export function isInboxChannelEnabled(value: ChannelAvailability | null, channel: string | undefined) {
  return availableInboxChannels(value).some(option => option.key === channel);
}
export function enabledInboxRows<T extends { channel?: string }>(rows: T[], availability: ChannelAvailability, selected: InboxChannelFilter) {
  return rows.filter(row => isInboxChannelEnabled(availability, row.channel) && (selected === "ALL" || row.channel === selected));
}
export function channelInfo(value: string | undefined) {
  return INBOX_CHANNELS.find(channel => channel.key === value);
}
export function inboxEndpoint(channel: InboxChannelFilter, role: string, filters?: { search?: string; unread?: boolean; cursor?: string }) {
  const params = new URLSearchParams({ limit: "100", isActive: "true" });
  if (channel !== "ALL") params.set("channel", channel);
  if (role === "AGENT") params.set("assignedToMe", "true");
  const search = filters?.search?.trim().slice(0, 200);
  if (search) params.set("q", search);
  if (filters?.unread) params.set("unreadOnly", "true");
  if (filters?.cursor) params.set("cursor", filters.cursor);
  return `/api/v1/conversations?${params}`;
}
export function channelComposerCapabilities(channel: string | undefined) {
  const whatsapp = channel === "WHATSAPP";
  const social = channel === "INSTAGRAM" || channel === "FACEBOOK";
  const webchat = channel === "WEBCHAT";
  return { text: whatsapp || social || webchat, image: whatsapp || social || webchat,
    richMedia: whatsapp || webchat, voice: whatsapp, location: whatsapp, templates: whatsapp, reactions: whatsapp, quotedReply: whatsapp };
}
