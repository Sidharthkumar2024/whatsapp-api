import { PUBLIC_POLICY_LINKS } from "../../../lib/publicPolicies";
// Shared header and footer for every public page (landing v3 look): the
// header sits clear over each page's dark top band and turns white on scroll;
// the footer is dark with three link columns.

import Image from "next/image";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { COMPANY_BRAND, COMPANY_SUPPORT_PHONE, COMPANY_SUPPORT_PHONE_DISPLAY, COMPANY_SUPPORT_WHATSAPP_URL, LEGAL_OPERATOR, PRODUCT_NAME } from "../../../lib/brand";
import { customerPortalHref, partnerPortalHref } from "../../../lib/portalLinks";

/** The shared header exposes the same existing page inventories everywhere. */
export { PUBLIC_NAVIGATION as SITE_LINKS } from "./publicNavigation";

const SIGN_IN = customerPortalHref("/login");

function FooterColumn({ title, links }: { title: string; links: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div>
      <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">{title}</h3>
      <ul className="mt-4 space-y-2.5">
        {links.map(([label, href]) => (
          <li key={label}><a href={href} className="text-sm text-white/70 transition-colors hover:text-white">{label}</a></li>
        ))}
      </ul>
    </div>
  );
}

export function SiteFooter() {
  return (
  <footer className="border-t border-white/[0.06] bg-[#0a0a0b] px-4 pb-8 pt-16 text-white sm:px-6 lg:px-8">
    <div className="mx-auto grid max-w-7xl gap-12 md:grid-cols-[1.3fr_2fr]">
      <div>
        <Link href="/" className="inline-flex items-center gap-2">
          <Image src="/brand/nexadly-mark.png" width={30} height={30} alt="" />
          <span className="text-base font-extrabold tracking-tight">{PRODUCT_NAME}</span>
        </Link>
        <p className="mt-4 max-w-sm text-sm leading-6 text-white/55">
          WhatsApp-first inbox, AI agents, chatbots, campaigns and bookings for growing businesses — by {COMPANY_BRAND}.
        </p>
        <p className="mt-4 text-sm text-white/70">
          Support: <a href={`tel:${COMPANY_SUPPORT_PHONE}`} className="rounded-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">{COMPANY_SUPPORT_PHONE_DISPLAY}</a>
          {" · "}<a href={COMPANY_SUPPORT_WHATSAPP_URL} className="rounded-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">WhatsApp</a>
        </p>
      </div>
      <div className="grid gap-10 sm:grid-cols-3">
        <FooterColumn title="Platform" links={[
          ["Shared inbox", "/features/inbox"], ["Campaigns", "/features/campaigns"], ["AI agents", "/features/ai-agents"],
          ["Workflows", "/features/workflows"], ["Channels", "/features/channels"],
          ["Commerce", "/features/commerce"], ["Appointments", "/features/appointments"], ["Pricing", "/pricing"],
        ]} />
        <FooterColumn title="Resources" links={[
          ["Industries", "/industries"], ["WhatsApp cost calculator", "/whatsapp-cost-calculator"], ["Compare options", "/compare"],
          ["Developer docs", "/docs"], ["Android & iPhone", "/mobile"],
        ]} />
        <FooterColumn title="Company & account" links={[
          ["Contact us", "/contact-us"], ...PUBLIC_POLICY_LINKS, ["Partner program", "/partners"],
          ["Create customer account", customerPortalHref("/signup")], ["Customer sign in", SIGN_IN],
          ["Partner portal", partnerPortalHref("/partner/dashboard")],
        ]} />
      </div>
    </div>
    <p className="mx-auto mt-14 max-w-7xl border-t border-white/[0.06] pt-6 text-xs text-white/40">
      © {new Date().getFullYear()} {LEGAL_OPERATOR}. WhatsApp, Instagram and Messenger are trademarks of Meta Platforms, Inc.
    </p>
  </footer>
  );
}

export function SalesChatButton() {
  return (
        <a href={COMPANY_SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer"
          className="fixed bottom-5 end-5 z-40 grid h-14 w-14 place-items-center rounded-full bg-[#22c55e] text-white shadow-[0_14px_34px_rgba(34,197,94,.45)] transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#22c55e]">
          <MessageCircle aria-hidden="true" className="h-6 w-6" />
          <span className="sr-only">Nexadly support on WhatsApp: {COMPANY_SUPPORT_PHONE_DISPLAY}</span>
        </a>
  );
}
