import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import {
  CheckList,
  MarketingPageShell,
  SectionHeader,
} from "../src/components/marketing/MarketingShell";
import {
  CompactProductPreview,
  HeroProductMockup,
} from "../src/components/marketing/ProductMockup";
import { PricingPlans } from "../src/components/marketing/PricingPlans";
import {
  productPillars,
  proofPoints,
  useCases,
} from "../src/components/marketing/data";

const workflowSteps = [
  "Capture customer conversations",
  "Let AI classify intent and urgency",
  "Route to an agent, campaign, or workflow",
  "Check compliance before sending",
  "Track outcomes back to CRM and wallet",
];

const faqs = [
  {
    q: "Is NexaFlow only for broadcasts?",
    a: "No. Broadcasts are one part of the platform. NexaFlow also covers team inbox, CRM, automations, AI agents, compliance, appointments, webhooks, wallets, and partner operations.",
  },
  {
    q: "Can agents stay in control?",
    a: "Yes. AI can suggest replies, draft content, or run through an approved workflow. Teams can keep human review on for sensitive use cases.",
  },
  {
    q: "Does it support agencies?",
    a: "Yes. The platform includes partner and white-label surfaces, feature flags, client provisioning, wallet controls, and revenue signals.",
  },
];

export default function LandingPage() {
  return (
    <MarketingPageShell>
      <section className="relative overflow-hidden border-b border-[#dcd7ca] bg-[#f7f5ee]">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#1f51350a_1px,transparent_1px),linear-gradient(to_bottom,#1f51350a_1px,transparent_1px)] bg-[size:56px_56px]" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 pb-16 pt-12 sm:px-6 md:pt-16 lg:grid-cols-[0.92fr_1.08fr] lg:px-8 lg:pb-20">
          <div className="flex flex-col justify-center">
            <div className="mb-7 flex flex-wrap items-center gap-3 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#315f47]">
              <span className="rounded-full border border-[#b9cbbf] bg-white/70 px-3 py-1.5">
                Official WhatsApp Business Platform
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#25d366] shadow-[0_0_0_5px_rgba(37,211,102,.12)]" />
                Built for live operations
              </span>
            </div>
            <h1 className="font-serif text-5xl font-medium leading-[0.94] tracking-[-0.045em] text-[#11261a] md:text-6xl lg:text-[4.8rem]">
              Turn every WhatsApp conversation into{" "}
              <em className="font-normal text-[#2f7652]">revenue.</em>
            </h1>
            <p className="mt-7 max-w-2xl text-lg leading-8 text-[#536157]">
              One operating system for WhatsApp sales, support, campaigns,
              AI automation, appointments, team routing, and partner operations.
              Official Meta onboarding included.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/signup"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#174b33] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0f3826]"
              >
                Start your workspace
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/#product"
                className="inline-flex items-center justify-center rounded-full border border-[#cfc9bb] bg-white/75 px-6 py-3 text-sm font-semibold text-[#263b2e] transition hover:bg-white"
              >
                Explore the platform
              </Link>
            </div>
            <div className="mt-10 grid grid-cols-2 gap-4 border-t border-[#dcd7ca] pt-8 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              {proofPoints.map((point) => (
                <div key={point.label}>
                  <div className="font-serif text-2xl font-medium text-[#11261a]">
                    {point.value}
                  </div>
                  <div className="mt-1 text-xs leading-5 text-[#667268]">
                    {point.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <HeroProductMockup />
        </div>
      </section>

      <section className="border-b border-[#dcd7ca] bg-[#10241a]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-4 py-5 text-sm font-medium text-slate-600 sm:px-6 lg:px-8">
          {useCases.map((item) => (
            <span key={item} className="inline-flex items-center gap-2 text-[#dce9df]">
              <CheckCircle2 className="h-4 w-4 text-[#56d982]" />
              {item}
            </span>
          ))}
        </div>
      </section>

      <section id="product" className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader
            align="center"
            title="One workspace for the full WhatsApp revenue loop"
            description="NexaFlow brings the daily operating pieces together: inbox, campaigns, workflows, AI, compliance, analytics, and partner controls."
          />
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {productPillars.map((item) => (
              <Link
                key={item.title}
                href={item.href}
                className="group rounded-lg border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
              >
                <item.icon className="h-6 w-6 text-emerald-500" />
                <h3 className="mt-5 text-lg font-semibold text-slate-950">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {item.description}
                </p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
                  View feature
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
              Move from manual replies to governed automation.
            </h2>
            <p className="mt-4 text-base leading-7 text-slate-300">
              The platform is designed for a practical automation-first rollout:
              start with shared inbox and CRM, add campaigns and flows, then layer
              in AI agents and compliance once the operating rules are clear.
            </p>
            <Link
              href="/features/workflows"
              className="mt-8 inline-flex items-center gap-2 rounded-md bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400"
            >
              See workflows
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <div className="grid gap-3">
              {workflowSteps.map((step, index) => (
                <div
                  key={step}
                  className="flex items-center gap-4 rounded-md border border-slate-800 bg-slate-950 px-4 py-3"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-500/15 text-sm font-semibold text-emerald-300">
                    {index + 1}
                  </span>
                  <span className="text-sm font-medium text-slate-100">{step}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-2 lg:items-center">
          <div>
            <SectionHeader
              title="AI agents that operators can actually configure"
              description="Agents are built around provider presets, model controls, knowledge scope, tools, fallback behavior, and a test panel. Then they can be used directly in the Flow Builder."
            />
            <div className="mt-8">
              <CheckList
                items={[
                  "Publish, disable, archive, set default, and manage auto-reply safely.",
                  "Select knowledge-base categories and tags for grounded answers.",
                  "Use the AI_AGENT workflow node to pass a generated reply into downstream steps.",
                ]}
              />
            </div>
          </div>
          <CompactProductPreview />
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50 px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader
            align="center"
            title="Plans for businesses, teams, and partners"
            description="Start with the core WhatsApp workspace, then unlock AI, compliance, automation, and partner controls as operations scale."
          />
          <div className="mt-12">
            <PricingPlans compact showSourceNote />
          </div>
          <div className="mt-8 text-center">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Compare plans
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <SectionHeader align="center" title="Questions teams ask before launch" />
          <div className="mt-10 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {faqs.map((faq) => (
              <div key={faq.q} className="p-6">
                <h3 className="font-semibold text-slate-950">{faq.q}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </MarketingPageShell>
  );
}
