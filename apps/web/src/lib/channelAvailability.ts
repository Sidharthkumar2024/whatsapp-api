export const SUPPORTED_CHANNELS = [
  { key: "WHATSAPP", feature: "channelWhatsApp", label: "WhatsApp" },
  { key: "INSTAGRAM", feature: "channelInstagram", label: "Instagram" },
  { key: "FACEBOOK", feature: "channelMessenger", label: "Messenger" },
  { key: "WEBCHAT", feature: "channelWebchat", label: "Website chat" },
] as const;
export type SupportedChannel = typeof SUPPORTED_CHANNELS[number]["key"];
export type ChannelAvailability = { channels: Record<SupportedChannel, boolean> & { TELEGRAM: false }; updatedAt: string | null };

// Verified /auth/me supplies the effective global AND account flags. Missing
// keys preserve older servers; a failed auth/feature load never mounts a portal.
export function channelEnabled(features: Record<string, boolean> | null | undefined, channel: SupportedChannel) {
  const definition = SUPPORTED_CHANNELS.find(item => item.key === channel)!;
  return features?.[definition.feature] !== false;
}
export function enabledChannels(features: Record<string, boolean> | null | undefined) {
  return SUPPORTED_CHANNELS.filter(channel => channelEnabled(features, channel.key)).map(channel => channel.key);
}
export function channelForRoute(href: string): SupportedChannel | undefined {
  if (["/whatsapp-settings", "/whatsapp-numbers", "/whatsapp-forms", "/dashboard/templates", "/templates", "/dashboard/campaigns", "/campaigns", "/canned-replies", "/contact-groups", "/settings/whatsapp-notifications"].some(route => href === route || href.startsWith(`${route}/`))) return "WHATSAPP";
  if (href === "/webchat") return "WEBCHAT";
  return undefined;
}
export function channelRouteEnabled(features: Record<string, boolean> | null | undefined, href: string) {
  if (href === "/instagram") return channelEnabled(features, "INSTAGRAM") || channelEnabled(features, "FACEBOOK");
  const channel = channelForRoute(href);
  return !channel || channelEnabled(features, channel);
}
