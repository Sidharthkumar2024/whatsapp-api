// Shared header and footer for every public page (landing v3 look): the
// header sits clear over each page's dark top band and turns white on scroll;
// the footer is dark with three link columns.

import { PublicBrandLockup } from "../PublicBrandLockup";
import Link from "next/link";
import { INDUSTRIES } from "../industries";
import { SOLUTIONS } from "../../../content/solutions";
import { PUBLIC_PRODUCTS } from "../../../content/products";
import { COMPARISONS } from "../../../content/comparisons";
import { PublicAppLinks } from "../PublicAppLinks";
import { PublicLiveChat } from "../PublicLiveChat";
import { COMPANY_BRAND, LEGAL_OPERATOR, PRODUCT_NAME, COMPANY_SALES_PHONE, COMPANY_SALES_PHONE_DISPLAY, COMPANY_SALES_WHATSAPP_URL, COMPANY_SUPPORT_PHONE, COMPANY_SUPPORT_PHONE_DISPLAY, COMPANY_SUPPORT_WHATSAPP_URL } from "../../../lib/brand";
import { customerPortalHref, partnerPortalHref } from "../../../lib/portalLinks";

/** The shared header exposes the same existing page inventories everywhere. */
export { PUBLIC_NAVIGATION as SITE_LINKS } from "./publicNavigation";

const SIGN_IN = customerPortalHref("/login");

function FooterColumn({ title, links }: { title: string; links: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div>
      <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/60">{title}</h3>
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
  <footer className="border-t border-white/[0.06] bg-[#0a0a0b] px-4 pb-24 pt-16 text-white sm:px-6 sm:pb-8 lg:px-8">
    <div className="mx-auto max-w-7xl">
      <div className="mb-9 flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-white p-5 text-sm font-semibold text-[#172920]">
        <span className="text-xs uppercase tracking-widest text-[#456455]">Technology platforms</span>
        {[["integrations/meta","Meta"],["integrations/jio","Jio"],["ai-providers/openai","OpenAI"],["integrations/googlecloud","Google Cloud"],["integrations/shopify","Shopify Partner"]].map(([src,label])=><span className="inline-flex items-center gap-2" key={src}><img src={`/${src}.svg`} alt="" width="26" height="26" className="h-7 w-7 object-contain"/>{label}</span>)}
      </div>
      <div className="flex flex-col justify-between gap-8 border-b border-white/10 pb-10 lg:flex-row lg:items-end"><div><Link href="/" className="inline-flex items-center gap-3"><PublicBrandLockup dark/></Link><p className="mt-4 max-w-xl text-sm leading-7 text-white/65">WhatsApp marketing, customer conversations and AI-assisted workflows, by {COMPANY_BRAND}.</p><p className="mt-4 text-sm text-white/75">Sales and support: <a href={`tel:${COMPANY_SALES_PHONE}`} className="font-semibold text-white underline underline-offset-4">{COMPANY_SALES_PHONE_DISPLAY}</a> · <a href={COMPANY_SALES_WHATSAPP_URL} className="underline underline-offset-4">WhatsApp</a></p><p className="mt-2 text-sm text-white/75">Product support: <a href={`tel:${COMPANY_SUPPORT_PHONE}`} className="underline underline-offset-4">{COMPANY_SUPPORT_PHONE_DISPLAY}</a> · <a href={COMPANY_SUPPORT_WHATSAPP_URL} className="underline underline-offset-4">WhatsApp</a></p></div><PublicAppLinks/></div>
      <div className="grid gap-9 pt-10 sm:grid-cols-2 lg:grid-cols-5">
        <FooterColumn title="Products" links={PUBLIC_PRODUCTS.map(p=>[p.title,`/platform-products/${p.slug}`] as const)}/>
        <FooterColumn title="Features" links={[["Shared inbox","/features/inbox"],["Campaigns","/features/campaigns"],["AI agents","/features/ai-agents"],["Chatbot builder","/features/workflows"],["WhatsApp forms","/features/forms"],["Templates","/features/templates"],["Commerce","/features/commerce"],["Calling Beta","/features/calling"],["All platform features","/features"]]}/>
        <FooterColumn title="Learn & explore" links={[["Blog & guides","/blog"],["Template library","/template-library"],["Product tour","/product-tour"],["Integrations","/integration-library"],["WhatsApp for e-commerce","/whatsapp-for-ecommerce"],["Developer docs","/docs"],["Cost calculator","/whatsapp-cost-calculator"],["Android app","/mobile"],["Help centre","/learn"]]}/>
        <FooterColumn title="Compare platforms" links={[...COMPARISONS.map(c=>[`Nexadly vs ${c.name}`,`/compare/${c.slug}`] as const),["Compare setup options","/compare"],["Plans & pricing","/pricing"]]}/>
        <FooterColumn title="Company & account" links={[["Nexadly website","https://nexadly.com/"],["Contact us","/contact-us"],["Partner program","/partners"],["Customer sign in",SIGN_IN],["Create account",customerPortalHref("/signup")],["Partner portal",partnerPortalHref("/partner/dashboard")]]}/>
      </div>
      <div className="mt-10 border-t border-white/10 pt-7"><h3 className="text-[11px] font-bold uppercase tracking-widest text-white/55">Solutions by goal</h3><div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">{SOLUTIONS.map(item=><Link key={item.slug} href={`/solutions/${item.slug}`} className="text-sm text-white/70 hover:text-white">{item.name}</Link>)}</div></div>
      <div className="mt-8 border-t border-white/10 pt-7"><h3 className="text-[11px] font-bold uppercase tracking-widest text-white/55">Solutions by industry</h3><div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">{INDUSTRIES.map(i=><Link key={i.slug} href={`/industries/${i.slug}`} className="text-sm text-white/70 hover:text-white">{i.name}</Link>)}</div></div>
      <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 border-t border-white/10 pt-7 text-xs text-white/65"><Link href="/privacy-policy">Privacy policy</Link><a href="https://whatsapp.nexadly.com/terms-and-conditions">Terms & conditions</a><a href="https://whatsapp.nexadly.com/refund-cancellation">Refund & cancellation</a><a href="https://whatsapp.nexadly.com/data-deletion">Data deletion</a><span>WhatsApp Cloud API connection · role-based workspace access</span></div>
    </div>
    <div className="mx-auto mt-14 max-w-7xl border-t border-white/[0.06] pt-6">
      <p className="text-base text-white/85">
        Proudly made with{" "}
        <svg role="img" aria-label="love" viewBox="0 0 24 24" className="mx-0.5 inline-block h-[1.15em] w-[1.15em] align-[-0.2em] text-[#e5484d]" fill="currentColor"><path d="M12 21.2 10.5 19.8C5.2 15 2 12.1 2 8.5 2 5.6 4.3 3.3 7.2 3.3c1.8 0 3.6.9 4.8 2.3 1.2-1.4 3-2.3 4.8-2.3 2.9 0 5.2 2.3 5.2 5.2 0 3.6-3.2 6.5-8.5 11.3L12 21.2Z"/></svg>{" "}
        in India
      </p>
      <p className="mt-3 text-xs text-white/60">
        © {new Date().getFullYear()} {LEGAL_OPERATOR}. WhatsApp, Instagram and Messenger are trademarks of Meta Platforms, Inc.
      </p>
    </div>
  </footer>
  );
}

export function SalesChatButton() { return <PublicLiveChat />; }
