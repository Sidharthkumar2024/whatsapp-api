// Shared header and footer for every public page (landing v3 look): the
// header sits clear over each page's dark top band and turns white on scroll;
// the footer is dark with three link columns.

import Image from "next/image";
import Link from "next/link";
import { PublicAppLinks } from "../PublicAppLinks";
import { PublicLiveChat } from "../PublicLiveChat";
import { COMPANY_BRAND, LEGAL_OPERATOR, PRODUCT_NAME } from "../../../lib/brand";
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
        <div className="mt-6"><PublicAppLinks /></div>
      </div>
      <div className="grid gap-10 sm:grid-cols-3">
        <FooterColumn title="Platform" links={[
          ["Shared inbox", "/features/inbox"], ["Campaigns", "/features/campaigns"], ["AI agents", "/features/ai-agents"],
          ["Workflows", "/features/workflows"], ["Channels", "/features/channels"],
          ["Commerce", "/features/commerce"], ["Appointments", "/features/appointments"], ["Pricing", "/pricing"],
        ]} />
        <FooterColumn title="Resources" links={[
          ["Industries", "/industries"], ["WhatsApp cost calculator", "/whatsapp-cost-calculator"], ["Compare options", "/compare"],
          ["Journal", "/blog"], ["Product tour", "/product-tour"], ["Developer docs", "/docs"], ["Android & iPhone", "/mobile"],
        ]} />
        <FooterColumn title="Company & account" links={[
          ["Contact us", "/contact-us"], ["Privacy policy", "/privacy-policy"], ["Partner program", "/partners"],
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

export function SalesChatButton() { return <PublicLiveChat />; }
