import { Globe } from "lucide-react";
import { LEAD_SOURCE_LABELS, leadSourceLabel } from "../lib/leadSource";
import { cn } from "../lib/utils";
import { BrandIcon, type BrandName } from "./marketing/v3/brandIcons";

type Look = { brand?: BrandName; tone: string };
const WHATSAPP: Look = { brand: "whatsapp", tone: "border-[#25d366]/40 bg-[#25d366]/10 text-[#0b6b3a] [[data-portal-appearance=dark]_&]:text-[#7fe3a8]" };
const INSTAGRAM: Look = { brand: "instagram", tone: "border-[#e1306c]/35 bg-[#e1306c]/10 text-[#a3154a] [[data-portal-appearance=dark]_&]:text-[#ff9dbd]" };
const WEBSITE: Look = { tone: "border-[#6366f1]/35 bg-[#6366f1]/10 text-[#4338ca] [[data-portal-appearance=dark]_&]:text-[#b4b8ff]" };
const LOOKS: Record<string, Look> = {
  WHATSAPP,
  CTWA: WHATSAPP,
  INSTAGRAM,
  INSTAGRAM_ADS: INSTAGRAM,
  FACEBOOK: { brand: "messenger", tone: "border-[#0084ff]/35 bg-[#0084ff]/10 text-[#0058b0] [[data-portal-appearance=dark]_&]:text-[#8cc8ff]" },
  WEBCHAT: WEBSITE,
  WEBSITE,
  WEBSITE_FORM: WEBSITE,
  WEBSITE_CHATBOT: WEBSITE,
};
const PLAIN = "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-text)]";

/** Where a contact came from: the channel's own mark, colour and short name, on one line. */
export function LeadSourceChip({ source, className }: { source: string; className?: string }) {
  const code = source.toUpperCase();
  const look = Object.hasOwn(LOOKS, code) ? LOOKS[code] : undefined;
  return (
    <span className={cn(className, "gap-1.5", look?.tone ?? PLAIN, Object.hasOwn(LEAD_SOURCE_LABELS, code) && "whitespace-nowrap")}>
      {look && (look.brand
        ? <BrandIcon name={look.brand} className="size-3.5 shrink-0" />
        : <Globe aria-hidden="true" className="size-3.5 shrink-0" />)}
      <span className="min-w-0">{leadSourceLabel(source)}</span>
    </span>
  );
}
