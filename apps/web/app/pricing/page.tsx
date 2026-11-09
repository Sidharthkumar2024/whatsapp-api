import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  MarketingPageShell,
  SectionHeader,
} from "../../src/components/marketing/MarketingShell";
import { PricingComparison } from "../../src/components/marketing/PricingComparison";
import { PricingPlans } from "../../src/components/marketing/PricingPlans";
import { customerPortalHref } from "../../src/lib/portalLinks";

const questions = [
  {
    q: "Can SuperAdmin change these plans?",
    a: "Yes. These public cards are synced from the SuperAdmin plan catalog, so prices, limits, and descriptions can be updated without changing the website code.",
  },
  {
    q: "Are WhatsApp and AI usage included?",
    a: "If you connect through Meta, Meta charges the payment method on your WhatsApp Business Account. Manage it in WhatsApp Manager. Your NexaFlow subscription and optional wallet services are billed separately.",
  },
  {
    q: "Do you support partners and white-label agencies?",
    a: "Yes. Partner Basic, Growth, and Enterprise packages give agencies customer provisioning, wallet monitoring, margin controls, white-label branding, and support operations.",
  },
];

export const metadata = {
  title: "Pricing | NexaFlow AI",
  description: "NexaFlow AI pricing for WhatsApp CRM, campaigns, AI agents, workflows, compliance, and partner operations.",
};

export default function PricingPage() {
  const signupHref = customerPortalHref("/signup");
  return (
    <MarketingPageShell>
      <section className="border-b border-slate-200 bg-white px-4 py-16 text-center sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <span className="nx-mono text-[10px] font-semibold text-[#1769e0]">
            0% platform markup on Meta messaging rates
          </span>
          <h1 className="nx-display mt-4 text-4xl text-slate-950 md:text-6xl">
            Simple WhatsApp plans. No hidden platform fee.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-slate-600">
            Start free, add team inbox and campaigns when you are ready, then
            move to advanced automation, APIs, or managed operations.
          </p>
        </div>
      </section>

      <section className="bg-slate-50 px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <PricingPlans showSourceNote segment="primary" />
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader
            align="center"
            title="Compare core capabilities"
            description="This table is driven by the same SuperAdmin plan catalog as the pricing cards, so limits and feature flags stay aligned."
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
            description="Choose a tailored enterprise workspace or let our specialists plan, execute, and report your WhatsApp campaigns."
          />
          <div className="mx-auto mt-10 max-w-5xl">
            <PricingPlans segment="services" />
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-950 px-4 py-16 text-white sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">
              Ready to launch your first WhatsApp workspace?
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
              Start with one pilot tenant, validate the inbox and campaign loop,
              then add automation and AI where the workflow is ready.
            </p>
          </div>
          <Link
            href={signupHref}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400"
          >
            Create account
            <ArrowRight className="h-4 w-4" />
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
        </div>
      </section>
    </MarketingPageShell>
  );
}
