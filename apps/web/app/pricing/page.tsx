import Link from "next/link";
import { ArrowRight, Calculator } from "lucide-react";
import {
  MarketingPageShell,
  SectionHeader,
  marketingSecondaryAction,
} from "../../src/components/marketing/MarketingShell";
import { PricingComparison } from "../../src/components/marketing/PricingComparison";
import { PricingPlans } from "../../src/components/marketing/PricingPlans";
import { PublicPricingCatalog } from "../../src/components/marketing/PublicPricingCatalog";
import { CustomerAddOns } from "../../src/components/marketing/CustomerAddOns";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { customerPortalHref } from "../../src/lib/portalLinks";

const questions = [
  {
    q: "When does my paid plan start?",
    a: "You start on Free after email verification. If you select a paid plan, open Subscription in your account to review and submit your upgrade request.",
  },
  {
    q: "Can I connect more than one number?",
    a: "Each plan lists how many numbers it supports. An account administrator can add another number in WhatsApp Setup while capacity is available.",
  },
  {
    q: "How do I get a reseller or white-label quote?",
    a: "Open the partner program to compare the options and send an enquiry for the plan that fits your business.",
  },
];

const billingItems = [
  { title: "Account subscription", description: "Choose a plan for your team, connected numbers, and tools. Start free and request an upgrade when you need it." },
  { title: "WhatsApp messaging from Meta", description: "For eligible direct connections, add your own payment method in WhatsApp Manager. Meta bills your messaging usage directly." },
  { title: "Template delivery fee", description: `When enabled, ${PRODUCT_NAME} charges ₹0.08 for each eligible template confirmed delivered. Your Billing page shows the rate and recorded deliveries.` },
];

export const metadata = {
  title: "Pricing",
  description: `${PRODUCT_NAME} pricing for WhatsApp CRM, campaigns, AI agents, workflows, compliance, and partner operations.`,
};

export default function PricingPage() {
  const signupHref = customerPortalHref("/signup");
  return (
    <MarketingPageShell>
      <section className="border-b border-slate-200 bg-white px-4 py-16 text-center sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <span className="nx-mono text-[10px] font-semibold text-[#1769e0]">
            Direct Meta billing on eligible numbers
          </span>
          <h1 className="nx-display mt-4 text-4xl text-slate-950 md:text-6xl">
            Start free. Upgrade when your team needs more.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-slate-600">
            Create an account without adding a card. Use Billing after signup to request a plan with more team capacity, automation or API access.
          </p>
        </div>
      </section>

      <section aria-labelledby="billing-breakdown" className="border-b border-slate-200 bg-white px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 id="billing-breakdown" className="nx-display text-3xl text-slate-950">What you pay for</h2>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {billingItems.map((item) => (
              <article key={item.title} className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <h3 className="font-semibold text-slate-950">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{item.description}</p>
              </article>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-600">Want a number for Meta&apos;s side?</p>
            <Link href="/whatsapp-cost-calculator" className={marketingSecondaryAction}>
              <Calculator aria-hidden="true" className="h-4 w-4 shrink-0" />
              Estimate your monthly WhatsApp charges
            </Link>
          </div>
        </div>
      </section>

      <PublicPricingCatalog>
        <section className="bg-slate-50 px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <PricingPlans />
            <CustomerAddOns />
          </div>
        </section>

        <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeader
              align="center"
              title="Compare core capabilities"
              description="Compare connected numbers, team capacity and tools across the current plans."
            />
            <div className="mt-10">
              <PricingComparison />
            </div>
          </div>
        </section>

        <section className="bg-slate-50 px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeader
              align="center"
              title="Enterprise and managed operations"
              description="Choose a tailored enterprise account or let our specialists plan, execute, and report your WhatsApp campaigns."
            />
            <div className="mx-auto mt-10 max-w-5xl">
              <PricingPlans segment="services" />
            </div>
          </div>
        </section>
      </PublicPricingCatalog>

      <section className="border-y border-slate-200 bg-slate-950 px-4 py-16 text-white sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">
              Ready to set up WhatsApp for your business?
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
              Start with one pilot tenant, validate the inbox and campaign loop,
              then add automation and AI where the workflow is ready.
            </p>
          </div>
          <Link
            href={signupHref}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#eef4e9] px-5 py-3 text-sm font-semibold text-[#233c15] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Create account
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <SectionHeader align="center" title="Pricing FAQ" />
          <div className="mt-10 divide-y divide-slate-200 rounded-lg border border-slate-200">
            {questions.map((item) => (
              <div key={item.q} className="p-6">
                <h3 className="font-semibold text-slate-950">{item.q}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{item.a}</p>
              </div>
            ))}
          </div>
          <Link href="/partners" className={`mt-5 ${marketingSecondaryAction}`}>
            View partner program
            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        </div>
      </section>
    </MarketingPageShell>
  );
}
