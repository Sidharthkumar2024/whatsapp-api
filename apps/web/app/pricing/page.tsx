import { PricingPlans } from "../../src/components/marketing/PricingPlans";
import { PricingCards } from "../../src/components/marketing/v3/PricingCards";
import { publicPageMetadata } from "../../src/lib/publicSeo";
import Link from "next/link";
import { CreditCard, MessageCircle, Send } from "lucide-react";
import { Points, Questions } from "../../src/components/marketing/pages/parts";
import { DemoBand } from "../../src/components/marketing/pages/Screens";
import stage from "../../src/components/marketing/v3/stage.module.css";
import pages from "../../src/components/marketing/pages/pages.module.css";
import {
  MarketingPageShell,
  SectionHeader,
} from "../../src/components/marketing/MarketingShell";
import { PlanFeatureList } from "../../src/components/marketing/PlanFeatureList";
import { VendorComparison } from "../../src/components/marketing/VendorComparison";
import { PricingComparison } from "../../src/components/marketing/PricingComparison";

import { PublicPricingCatalog } from "../../src/components/marketing/PublicPricingCatalog";
import { CustomerAddOns } from "../../src/components/marketing/CustomerAddOns";
import { PublicChannelCapabilities } from "../../src/components/marketing/PublicChannelCapabilities";
import { PRODUCT_NAME } from "../../src/lib/brand";

const questions = [
  {
    q: "When does my paid plan start?",
    a: "Your account opens on Free after email verification. Your selected paid plan is carried into Billing, where you review the price and tax. Paid access starts after payment is confirmed.",
  },
  {
    q: "Can I connect more than one number?",
    a: "Each plan lists how many numbers it supports. An account administrator can add another number in WhatsApp Setup while capacity is available.",
  },
  {
    q: "Do you add anything to Meta's message charges?",
    a: "No. On a direct connection you pay Meta yourself, at Meta's own rates. Our subscription is a separate line.",
  },
  {
    q: "Do cheaper plans leave features out?",
    a: "No. Chatbots, broadcasts, AI tools, integrations and the API come with every paid plan. Plans differ in numbers, people, contacts and campaigns.",
  },
  {
    q: "Where do I buy a reseller or White-label plan?",
    a: "Open the partner program to compare the available terms and create your Partner account. Your Partner plan shows the activation fee, included accounts and wallet balance before you pay.",
  },
];

const billingItems = [
  { Icon: CreditCard, title: "Account subscription", description: "Choose a plan for your team, connected numbers and tools. Billing shows your plan, payment total and renewal date." },
  { Icon: MessageCircle, title: "WhatsApp messaging from Meta", description: "For eligible direct connections, add your own payment method in WhatsApp Manager. Meta bills your messaging usage directly." },
  { Icon: Send, title: "Template delivery fee", description: `When enabled, ${PRODUCT_NAME} charges ₹0.08 for each eligible template confirmed delivered. Your Billing page shows the rate and recorded deliveries.` },
];

const WORDS = [
  { title: "Connected number", text: "A WhatsApp number your team uses here. Each plan says how many you can add." },
  { title: "Template message", text: "A message you start. Meta approves the wording first and charges by type and country." },
  { title: "24-hour reply window", text: "After a customer writes, you can answer in your own words for 24 hours." },
  { title: "Agent seat", text: "One person who signs in to answer chats. Each plan includes a set number." },
  { title: "GST", text: "Added to the plan price at checkout. You see the full total before you pay." },
  { title: "Billing period", text: "The time you pay for in advance: a month, three months or a year." },
];

export const metadata = publicPageMetadata("/pricing", "WhatsApp Plans for E-commerce Teams", `Compare ${PRODUCT_NAME} plans for Shopify, WooCommerce and e-commerce teams. Review connected numbers, team capacity, configured tax and payment totals in Billing.`);

export default function PricingPage() {
  return (
    <MarketingPageShell>
      <section className="border-b border-slate-200 bg-white px-4 py-10 text-center sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <span className="nx-mono text-[10px] font-semibold text-[#166534]">
            Direct Meta billing on eligible numbers
          </span>
          <h1 className="nx-display mt-4 text-4xl text-slate-950 md:text-6xl">
            Start free. Upgrade when your team needs more.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-slate-600">
            Start your Shopify, WooCommerce or e-commerce team on Free without adding a card. Every paid plan comes with every feature. You pay more only when you add people, numbers or contacts.
          </p>
        </div>
      </section>

      <PublicPricingCatalog>
        <section className="bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <PricingCards enterprise={false} />
            <CustomerAddOns />
          </div>
        </section>

        <section aria-labelledby="billing-breakdown" className={stage.section}><div className={stage.inner}>
          <div className={stage.head}><h2 id="billing-breakdown">What you <em>pay for</em></h2><p>Three separate lines, so nothing on the bill is a surprise.</p></div>
          <ul className={pages.points}>{billingItems.map(({ Icon, title, description }) => <li key={title}><i aria-hidden="true"><Icon size={18} /></i><h3>{title}</h3><p>{description}</p></li>)}</ul>
          <p className="mt-8 text-center text-[#4b5563]">Want a number for Meta&apos;s side?{" "}<Link href="/whatsapp-cost-calculator" className="font-semibold text-[#166534] underline underline-offset-4">Estimate your monthly WhatsApp charges</Link>.</p>
        </div></section>

        <section className="bg-white px-4 py-10 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeader
              align="center"
              title="Compare plan sizes"
              description="Compare connected numbers, team capacity and tools across the current plans."
            />
            <div className="mt-10">
              <PricingComparison />
            </div>
          </div>
        </section>

        <section aria-labelledby="every-feature" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
          <div className={stage.head}><h2 id="every-feature">Everything in <em>every paid plan</em></h2><p>Solo gets the same tools as Pro Plus. Bigger plans add numbers, people, contacts and campaigns.</p></div>
          <PlanFeatureList />
        </div></section>

        <section aria-labelledby="other-platforms" className="bg-white px-4 py-16 sm:px-6 lg:px-8"><div className="mx-auto max-w-7xl">
          <div className={stage.head}><h2 id="other-platforms">Compared with <em>other platforms</em></h2><p>What Interakt, Wati and AiSensy publish about their own plans.</p></div>
          <VendorComparison />
          <p className="mt-3 text-sm"><Link href="/compare" className="font-semibold text-[#166534] underline underline-offset-4">See every comparison</Link></p>
        </div></section>

        <section aria-label="Enterprise" className="bg-white px-4 pb-16 sm:px-6 lg:px-8"><div className="mx-auto max-w-7xl"><PricingPlans segment="services" /></div></section>
      </PublicPricingCatalog>

      <PublicChannelCapabilities />

      <section aria-labelledby="words-title" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="words-title">Words you&apos;ll see <em>on the bill</em></h2></div><Points items={WORDS} />
      </div></section>
      <section aria-labelledby="pricing-questions" className={`${stage.section} ${stage.tint}`}><div className={`${stage.inner} ${stage.split}`} style={{ alignItems: "start" }}>
        <div><h2 id="pricing-questions">Pricing <em>questions</em></h2><p>Selling to your own clients? <Link href="/partners" className="font-semibold text-[#166534] underline underline-offset-4">View partner program</Link></p></div>
        <Questions items={questions} />
      </div>
      <div className="mt-16"><DemoBand title="Ready to set up WhatsApp?" text="Start with the free account and your team inbox. Add a paid plan when you need more." /></div></section>
    </MarketingPageShell>
  );
}
