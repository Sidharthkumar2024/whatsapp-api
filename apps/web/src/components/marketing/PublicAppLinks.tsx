import { Facebook, Instagram, Play } from "lucide-react";
import { ANDROID_PREVIEW_APK_URL } from "../../lib/portalLinks";

function verifiedUrl(value: string | undefined, domains: string[]) {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && domains.includes(url.hostname) ? url.href : null;
  } catch { return null; }
}

const links = [
  { label: "Play Store", Icon: Play, href: verifiedUrl(process.env.NEXT_PUBLIC_PLAY_STORE_URL, ["play.google.com"]) ?? ANDROID_PREVIEW_APK_URL },
  { label: "Facebook", Icon: Facebook, href: verifiedUrl(process.env.NEXT_PUBLIC_FACEBOOK_URL, ["facebook.com", "www.facebook.com"]) },
  { label: "Instagram", Icon: Instagram, href: verifiedUrl(process.env.NEXT_PUBLIC_INSTAGRAM_URL, ["instagram.com", "www.instagram.com"]) },
];

export function PublicAppLinks() {
  return <div className="flex flex-wrap items-center gap-3" aria-label="App store and social channels">
    {links.map(({ label, Icon, href }) => href ? (
      <a key={label} href={href} aria-label={label === "Play Store" && !process.env.NEXT_PUBLIC_PLAY_STORE_URL ? "Play Store — download the current Android APK" : label} title={label === "Play Store" && !process.env.NEXT_PUBLIC_PLAY_STORE_URL ? "Current Android APK download" : undefined} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-current/20 px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4">
        <Icon aria-hidden="true" className="size-4" />{label}
      </a>
    ) : (
      <span key={label} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-current/20 px-4 py-2 text-sm opacity-60">
        <Icon aria-hidden="true" className="size-4" />{label}<span className="text-xs">Link coming soon</span>
      </span>
    ))}
  </div>;
}
