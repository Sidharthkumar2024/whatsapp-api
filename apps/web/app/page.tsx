import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  MessageCircle,
  Smartphone,
  Sparkles,
  Users,
} from "lucide-react";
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
import { customerPortalHref } from "../src/lib/portalLinks";

const workflowSteps = [
  "Capture customer conversations",
  "Let AI classify intent and urgency",
  "Route to an agent, campaign, or workflow",
  "Check compliance before sending",
  "Track outcomes back to CRM and wallet",
];

const faqs = [
  {
    q: "Can I start without adding a card?",
    a: "Yes. Create a workspace, verify your email, and start on the Free plan. You can request a paid upgrade from Billing when you need more capacity.",
  },
  {
    q: "Who bills me for WhatsApp messages?",
    a: "When your number is connected with direct Meta billing, add your payment method in WhatsApp Manager. Meta bills that number’s messaging usage separately from your NexaFlow plan.",
  },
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
  const signupHref = customerPortalHref("/signup");
  const loginHref = customerPortalHref("/login");

  return (
    <MarketingPageShell>
      <section className="relative overflow-hidden border-b border-[#e4e4eb] bg-[#f7f7fa]">
        <div className="nx-grid-bg pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute left-1/2 top-4 h-[28rem] w-[48rem] -translate-x-1/2 rounded-full bg-[#5c52d6]/10 blur-3xl" />
        <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-14 sm:px-6 md:pt-20 lg:px-8 lg:pb-24">
          <div className="mx-auto max-w-5xl text-center">
            <div className="flex flex-wrap items-center justify-center gap-3">
              <span className="nx-mono inline-flex items-center gap-2 rounded-full border border-[#d8d5ff] bg-white/85 px-3 py-2 text-[9px] font-semibold text-[#5449c9] shadow-sm">
                <Sparkles className="h-3.5 w-3.5" />
                WhatsApp by Nextedly
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#ccecdf] bg-[#f3fbf7] px-3 py-2 text-xs font-semibold text-[#0f7a57]">
                <span className="h-2 w-2 rounded-full bg-[#25d366] shadow-[0_0_0_5px_rgba(37,211,102,.12)]" />
                Built for Meta Cloud API
              </span>
            </div>
            <h1 className="nx-display mx-auto mt-7 max-w-5xl text-5xl leading-[0.98] text-[#17171f] md:text-7xl lg:text-[5rem]">
              Sell, support and follow up on WhatsApp.{" "}
              <span className="bg-gradient-to-r from-[#1769e0] via-[#5c52d6] to-[#159669] bg-clip-text text-transparent">
                Give your team one inbox.
              </span>
            </h1>
            <p className="mx-auto mt-7 max-w-3xl text-lg leading-8 text-[#63636f]">
              Assign conversations, send approved broadcasts, and build chatbots that hand off to your team. Start with the Free workspace and connect WhatsApp when you are ready.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <a
                href={signupHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1769e0] px-6 py-3.5 text-sm font-semibold text-white shadow-[0_14px_34px_rgba(23,105,224,.22)] transition hover:-translate-y-0.5 hover:bg-[#125cc7]"
              >
                Create free workspace
                <ArrowRight className="h-4 w-4" />
              </a>
              <Link
                href="#product"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#d9d9e2] bg-white/85 px-6 py-3.5 text-sm font-semibold text-[#3f3f49] transition hover:border-[#bdb9f2] hover:bg-white"
              >
                <MessageCircle className="h-4 w-4" /> See how it works
              </Link>
            </div>
            <p className="mt-4 text-sm text-[#63636f]">
              No card required for the Free plan. Already have a workspace?{" "}
              <a href={loginHref} className="font-semibold text-[#1769e0] underline-offset-4 hover:underline">Log in</a>
            </p>
          </div>

          <div className="relative mx-auto mt-14 max-w-6xl">
            <div className="pointer-events-none absolute inset-x-16 bottom-0 h-28 bg-[#5c52d6]/20 blur-3xl" />
            <HeroProductMockup />
          </div>

          <div className="mx-auto mt-10 grid max-w-5xl grid-cols-2 gap-4 border-t border-[#dedee7] pt-8 sm:grid-cols-4">
            {proofPoints.map((point) => (
              <div key={point.label} className="text-center">
                <div className="nx-display text-2xl text-[#17171f]">{point.value}</div>
                <div className="mt-1 text-xs leading-5 text-[#777783]">{point.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-[#2d2d38] bg-[#12121a]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-4 py-5 text-sm font-medium sm:px-6 lg:px-8">
          {useCases.map((item) => (
            <span key={item} className="inline-flex items-center gap-2 text-[#d6d6de]">
              <CheckCircle2 className="h-4 w-4 text-[#55d6a3]" />
              {item}
            </span>
          ))}
        </div>
      </section>

      <section id="product" className="bg-white px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader
            align="center"
            title="From the first conversation to the next order"
            description="Bring the inbox, contacts, campaigns and customer workflows together so your team can see what happened and what needs a reply."
          />
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {productPillars.map((item) => (
              <Link
                key={item.title}
                href={item.href}
                className="group rounded-[18px] border border-[#e4e4eb] bg-white p-6 shadow-[0_1px_2px_rgba(18,18,26,.03)] transition hover:-translate-y-1 hover:border-[#cbc8fa] hover:shadow-[0_20px_48px_rgba(35,31,90,.10)]"
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#eeedff] text-[#5c52d6]">
                  <item.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-5 text-lg font-bold text-[#17171f]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-[#6c6c78]">
                  {item.description}
                </p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5147c3]">
                  View feature
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section id="mobile" className="border-y border-[#e4e4eb] bg-white px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-4 md:grid-cols-2">
          <div className="rounded-[20px] border border-[#e4e4eb] bg-[#f7f7fa] p-6 sm:p-8">
            <Smartphone className="h-6 w-6 text-[#1769e0]" />
            <h2 className="nx-display mt-4 text-2xl">Take your inbox with you</h2>
            <p className="mt-2 text-sm leading-6 text-[#63636f]">Open NexaFlow in your phone browser to reply, assign conversations and keep your customer history with you.</p>
            <a href={customerPortalHref("/inbox")} className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#1769e0]">
              Open team inbox <ArrowRight className="h-4 w-4" />
            </a>
          </div>
          <div className="rounded-[20px] border border-[#e4e4eb] bg-[#f7f7fa] p-6 sm:p-8">
            <Users className="h-6 w-6 text-[#5147c3]" />
            <h2 className="nx-display mt-4 text-2xl">Manage client workspaces</h2>
            <p className="mt-2 text-sm leading-6 text-[#63636f]">Partner teams can provision customers, manage their plans and apply their own branding from a dedicated portal.</p>
            <Link href="/partner-portal" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5147c3]">
              Open the Partner Portal <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section id="solutions" className="relative overflow-hidden border-y border-[#292934] bg-[#12121a] px-4 py-24 text-white sm:px-6 lg:px-8">
        <div className="pointer-events-none absolute right-0 top-0 h-80 w-80 rounded-full bg-[#5c52d6]/20 blur-3xl" />
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="relative">
            <span className="nx-mono text-[10px] font-semibold text-[#9b94ff]">Automation that stays accountable</span>
            <h2 className="nx-display mt-4 text-3xl text-white md:text-4xl">
              Move from manual replies to governed automation.
            </h2>
            <p className="mt-4 text-base leading-7 text-[#aaaab6]">
              The platform is designed for a practical automation-first rollout:
              start with shared inbox and CRM, add campaigns and flows, then layer
              in AI agents and compliance once the operating rules are clear.
            </p>
            <Link
              href="/features/workflows"
              className="mt-8 inline-flex items-center gap-2 rounded-xl bg-[#6d62e4] px-5 py-3 text-sm font-semibold text-white hover:bg-[#7b71ed]"
            >
              See workflows
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="relative rounded-[20px] border border-white/10 bg-white/[0.045] p-5 backdrop-blur">
            <div className="grid gap-3">
              {workflowSteps.map((step, index) => (
                <div
                  key={step}
                  className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#191922] px-4 py-3"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#6d62e4]/20 text-sm font-semibold text-[#aaa4ff]">
                    {index + 1}
                  </span>
                  <span className="text-sm font-medium text-slate-100">{step}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white px-4 py-24 sm:px-6 lg:px-8">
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

      <section className="border-y border-[#e4e4eb] bg-[#f7f7fa] px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 overflow-hidden rounded-[24px] border border-[#dedee8] bg-white p-6 shadow-[0_20px_60px_rgba(31,29,73,.08)] md:p-9 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <span className="nx-mono text-[9px] font-semibold text-[#5c52d6]">Developer ready</span>
            <h2 className="nx-display mt-3 text-3xl text-[#17171f]">
              Launch with guided onboarding and real API documentation.
            </h2>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-[#6c6c78]">
              Follow the Meta connection checklist, send a test message, verify
              signed webhooks, and download the tenant-scoped OpenAPI contract
              from the authenticated developer workspace.
            </p>
          </div>
          <Link
            href="/docs"
            className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#17171f] px-5 py-3 text-sm font-semibold text-white hover:bg-[#292934]"
          >
            Open quickstart <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="border-y border-[#e4e4eb] bg-[#f7f7fa] px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader
            align="center"
            title="Plans for businesses, teams, and partners"
            description="Start with the core WhatsApp workspace, then unlock AI, compliance, automation, and partner controls as operations scale."
          />
          <div className="mt-12">
            <PricingPlans compact />
          </div>
          <div className="mt-8 text-center">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#5147c3] hover:text-[#3d349b]"
            >
              Compare plans
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section className="bg-white px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <SectionHeader align="center" title="Questions teams ask before launch" />
          <div className="mt-10 divide-y divide-[#e8e8ee] overflow-hidden rounded-[18px] border border-[#e4e4eb] bg-white shadow-[0_12px_40px_rgba(18,18,26,.05)]">
            {faqs.map((faq) => (
              <details key={faq.q} className="group p-6 open:bg-[#fbfbfd]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-5 font-bold text-[#17171f]">
                  {faq.q}
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#eeedff] text-[#5147c3] transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-[#6c6c78]">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[calc(100%-2rem)] max-w-sm items-center gap-2 rounded-2xl border border-white/20 bg-[#17171f]/95 p-2 shadow-[0_20px_55px_rgba(18,18,26,.3)] backdrop-blur md:hidden">
        <a href={signupHref} className="flex-1 rounded-xl bg-[#1769e0] px-3 py-3 text-center text-xs font-bold text-white">
          Start free
        </a>
        <a href={loginHref} className="flex-1 rounded-xl bg-white px-3 py-3 text-center text-xs font-bold text-[#17171f]">
          Log in
        </a>
      </div>
    </MarketingPageShell>
  );
}
