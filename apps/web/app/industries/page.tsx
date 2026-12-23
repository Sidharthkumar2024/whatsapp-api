import { ClosingBand } from "../../src/components/marketing/v3/ClosingBand";
import { IndustryDirectory } from "../../src/components/marketing/experience/IndustryDirectory";
import { publicPageMetadata } from "../../src/lib/publicSeo";
import Link from "next/link";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { INDUSTRIES } from "../../src/components/marketing/industries";
import { TEMPLATE_STARTERS } from "../templates/templateStarters";

export const metadata = publicPageMetadata("/industries", "WhatsApp for your industry", "How clinics, salons, schools, online stores, restaurants and more use the WhatsApp Business API for bookings, reminders, orders and payments.");

export default function IndustriesPage() {
  return (
    <MarketingPageShell light>
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(ellipse_at_top_right,#e3efcc,transparent_58%),linear-gradient(145deg,#f9fbf4_40%,#f3faf6)] px-4 pb-12 pt-12 sm:px-6 lg:px-8 lg:pt-16">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#34571b]">Industries</p>
          <h1 className="nx-display mt-3 max-w-3xl text-[clamp(2rem,4vw,3.25rem)] leading-[1.08] text-[#17171f]">WhatsApp, set up for the way your business works</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[#565663]">
            Pick your trade to see the chats, reminders and ready message templates that fit it. Everything runs on the official WhatsApp API.
          </p>
        </div>
      </section>
      <section className="px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <IndustryDirectory items={INDUSTRIES.map(({slug,name,short,starterKey})=>({slug,name,short,templates:TEMPLATE_STARTERS.filter(t=>t.industry===starterKey).length}))}/>
        <p className="mx-auto mt-8 max-w-7xl text-sm text-[#565663]">
          Don&apos;t see yours? The same chatbots, reminders and campaigns work for any business. <Link href="/contact-us" className="font-semibold text-[#34571b] underline underline-offset-4">Tell us what you need</Link>.
        </p>
      </section>
    <ClosingBand /></MarketingPageShell>
  );
}
