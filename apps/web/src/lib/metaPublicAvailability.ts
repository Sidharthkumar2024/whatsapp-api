/** Deployment presentation switches, not Meta approval or API authorization.
 * Only explicit false pauses public connect entry points. Existing connections
 * and manual credentials retain their own permission/provider checks.
 * NEXT_PUBLIC values must match at build time and web runtime.
 */
export type MetaPublicWorkflow = "whatsapp_signup" | "social" | "ads";

export const META_APPROVAL_PENDING_MESSAGE = "Coming soon — Meta approval pending";

export function isMetaPublicConnectPaused(workflow: MetaPublicWorkflow): boolean {
  // Direct references let Next.js inline each browser-visible build value.
  const value = workflow === "whatsapp_signup"
    ? process.env.NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED
    : workflow === "social"
      ? process.env.NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED
      : process.env.NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED;
  return value?.trim().toLowerCase() === "false";
}

/** Discovery/navigation only. Keep route authorization and saved history intact. */
export function isMetaPublicRouteVisible(href: string): boolean {
  const pathname = href.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  const under = (root: string) => pathname === root || pathname.startsWith(`${root}/`);
  if (isMetaPublicConnectPaused("social") && under("/instagram")) return false;
  if (isMetaPublicConnectPaused("ads") && (under("/meta-ads") || under("/whatsapp-ads"))) return false;
  return true;
}

/** Dropdown choices only. A selected historical channel must remain reviewable. */
export function visibleMetaInboxChannels<T extends string>(channels: readonly T[], selected?: string): T[] {
  return channels.filter(channel => !isMetaPublicConnectPaused("social") ||
    !["INSTAGRAM", "FACEBOOK"].includes(channel) || channel === selected);
}
