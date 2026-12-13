import { publicPageMetadata } from "../../src/lib/publicSeo";
import Link from "next/link";
import { ArrowRight, BadgePercent, KeyRound, MessageCircle, Receipt } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { CostCalculator } from "../../src/components/marketing/CostCalculator";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { customerPortalHref } from "../../src/lib/portalLinks";

export const metadata = publicPageMetadata("/whatsapp-cost-calculator", "WhatsApp cost calculator", "Estimate your monthly WhatsApp Business API charges by country and message type, using the same rates we bill from.");

const kinds = [
  { Icon: BadgePercent, title: "Marketing", text: "Anything that promotes: offers, new stock, festive greetings, reminders to come back. The highest rate in most countries." },
  { Icon: Receipt, title: "Utility", text: "Updates about something the customer already did: order confirmed, appointment tomorrow, payment received. Free while their 24-hour window is open." },
  { Icon: KeyRound, title: "Authentication", text: "One-time passwords for sign-in or checkout. Uses Meta's approved code templates." },
  { Icon: MessageCircle, title: "Service replies", text: "Your replies after a customer messages you, sent within 24 hours. Meta currently doesn't charge for these." },
];

export default function CostCalculatorPage() {
  return (
    <MarketingPageShell>
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(ellipse_at_top_right,#e3efcc,transparent_58%),linear-gradient(145deg,#f9fbf4_40%,#f3faf6)] px-4 pb-10 pt-12 sm:px-6 lg:px-8 lg:pt-16">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#34571b]">WhatsApp cost calculator</p>
          <h1 className="nx-display mt-3 max-w-3xl text-[clamp(2rem,4vw,3.25rem)] leading-[1.08] text-[#17171f]">What will WhatsApp messages cost you each month?</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[#565663]">
            Meta charges for each message by type and by the country of the person you message. Pick a country, enter a typical month,
            and see the estimate — worked out from the same rate card we bill from.
          </p>
        </div>
      </section>

      <section className="px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <div className="mx-auto max-w-7xl">
          <CostCalculator />
        </div>
      </section>

      <section aria-labelledby="kinds-heading" className="border-y border-[#e4e4eb] bg-white px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 id="kinds-heading" className="nx-display text-3xl text-[#17171f]">Which type is my message?</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#565663]">Meta decides the type when it approves a template, and {PRODUCT_NAME} shows it next to every template you have.</p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kinds.map(({ Icon, title, text }) => (
              <li key={title} className="rounded-2xl border border-[#e4e4eb] p-5">
                <Icon aria-hidden="true" className="h-5 w-5 text-[#34571b]" />
                <h3 className="mt-3 font-bold text-[#17171f]">{title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-[#565663]">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="notes-heading" className="bg-[#f7f7fa] px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-6 md:grid-cols-3">
          <h2 id="notes-heading" className="sr-only">Good to know</h2>
          <div>
            <h3 className="font-bold text-[#17171f]">Your plan is separate</h3>
            <p className="mt-1.5 text-sm leading-6 text-[#565663]">This page covers WhatsApp&apos;s message charges only. Your {PRODUCT_NAME} plan has its own fixed price. <Link className="font-semibold text-[#34571b] underline underline-offset-4" href="/pricing">See plans</Link></p>
          </div>
          <div>
            <h3 className="font-bold text-[#17171f]">Rates change</h3>
            <p className="mt-1.5 text-sm leading-6 text-[#565663]">Meta reviews its prices from time to time and offers lower utility and authentication rates at very high volumes. The estimate uses today&apos;s published rates.</p>
          </div>
          <div>
            <h3 className="font-bold text-[#17171f]">Joined through a partner?</h3>
            <p className="mt-1.5 text-sm leading-6 text-[#565663]">Your partner sets your prices. Sign in to see the exact rates on your account.</p>
          </div>
        </div>
      </section>

      <section className="border-t border-[#dce9cf] bg-[#f2f7e8] px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-5 md:flex-row md:items-center">
          <div>
            <h2 className="nx-display text-2xl text-[#17171f]">Send your first campaign on the official API</h2>
            <p className="mt-2 text-sm leading-6 text-[#565663]">Create a free account; connect your number when you&apos;re ready.</p>
          </div>
          <a href={customerPortalHref("/signup")} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white hover:bg-[#274313]">
            Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>
      </section>
    </MarketingPageShell>
  );
}
