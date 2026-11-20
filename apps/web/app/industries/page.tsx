import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { INDUSTRIES } from "../../src/components/marketing/industries";
import { TEMPLATE_STARTERS } from "../templates/templateStarters";

export const metadata = {
  title: "WhatsApp for your industry",
  description: "How clinics, salons, schools, online stores, restaurants and more use the WhatsApp Business API for bookings, reminders, orders and payments.",
};

export default function IndustriesPage() {
  return (
    <MarketingPageShell>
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
        <ul className="mx-auto grid max-w-7xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {INDUSTRIES.map(({ slug, name, short, icon: Icon, starterKey }) => {
            const templates = TEMPLATE_STARTERS.filter((t) => t.industry === starterKey).length;
            return (
              <li key={slug}>
                <Link href={`/industries/${slug}`} className="group flex h-full flex-col rounded-2xl border border-[#e4e4eb] bg-white p-5 transition hover:border-[#b4cb9e] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
                  <Icon aria-hidden="true" className="h-6 w-6 text-[#34571b]" />
                  <h2 className="mt-3 text-lg font-bold text-[#17171f]">{name}</h2>
                  <p className="mt-1.5 flex-1 text-sm leading-6 text-[#565663]">{short}</p>
                  <p className="mt-4 flex items-center justify-between text-xs font-semibold text-[#34571b]">
                    <span>{templates} ready templates</span>
                    <ArrowRight aria-hidden="true" className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mx-auto mt-8 flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[#565663]">
          <span>Don&apos;t see yours? The same chatbots, reminders and campaigns work for any business.</span>
          <Link href="/contact-us" className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-lg bg-[#34571b] px-4 py-2 font-semibold text-white transition hover:bg-[#294616] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
            Tell us what you need
            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        </p>
      </section>
    </MarketingPageShell>
  );
}
