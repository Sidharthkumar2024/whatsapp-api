import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  MessageCircle,
  Smartphone,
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
import { PRODUCT_NAME, PUBLIC_BRAND } from "../src/lib/brand";
import { customerPortalHref } from "../src/lib/portalLinks";

const workflowSteps = [
  "Capture customer conversations",
  "Let AI classify intent and urgency",
  "Route to an agent, campaign, or workflow",
  "Check compliance before sending",
  "Track outcomes in CRM and reports",
];

const faqs = [
  {
    q: "Can I start without adding a card?",
    a: "Yes. Create a workspace, verify your email, and start on the Free plan. You can request a paid upgrade from Billing when you need more capacity.",
  },
  {
    q: "Who bills me for WhatsApp messages?",
    a: `When your number is connected with direct Meta billing, add your payment method in WhatsApp Manager. Meta bills that number’s messaging usage separately from your ${PRODUCT_NAME} plan.`,
  },
  {
    q: `What can I do with ${PRODUCT_NAME}?`,
    a: `${PRODUCT_NAME} brings together a shared inbox, contacts, templates, broadcasts, automations, appointments and developer tools. Availability depends on your plan and connected services.`,
  },
  {
    q: "How do I add another WhatsApp number?",
    a: "A workspace administrator can open WhatsApp Setup and choose Add number. Your plan determines how many numbers you can connect. For direct Meta billing, connect with an authorized Meta account and check the number’s status before sending.",
  },
  {
    q: "How do my agents sign in?",
    a: "Ask your workspace administrator for an invitation and an assigned role. Agents use their own sign-in and see the conversations and tools their role allows.",
  },
  {
    q: "Can I use the inbox on Android or iPhone?",
    a: "Yes. Open the inbox in your phone’s browser and sign in with your existing workspace account. You can add a home-screen shortcut on Android or iPhone.",
  },
  {
    q: "Where do I get help or ask about becoming a partner?",
    a: "Use Workspace support for an account question. The partner program page explains referral, reseller and white-label options and how to request a quote.",
  },
];

export default function LandingPage() {
  const signupHref = customerPortalHref("/signup");
  const loginHref = customerPortalHref("/login");

  return (
    <MarketingPageShell>
      <section className="relative isolate overflow-hidden border-b border-[#e4e4eb] bg-[radial-gradient(ellipse_at_top_right,#e3efcc,transparent_58%),linear-gradient(145deg,#f9fbf4_40%,#f3faf6)]">
        <div className="nx-grid-bg pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-7xl px-4 pb-12 pt-12 sm:px-6 sm:pt-16 lg:px-8 lg:pb-16 lg:pt-20">
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-[#d7e6ca] bg-white/90 px-3 py-1.5 text-xs font-bold text-[#34571b]">
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
                {PUBLIC_BRAND}
              </p>
              <h1 className="nx-display mt-5 max-w-xl text-pretty text-[clamp(2.5rem,4.6vw,4.125rem)] leading-[1.05] text-[#17171f]">
                Sell and support on WhatsApp from <span className="text-[#34571b]">one inbox</span>
              </h1>
              <p className="mt-5 max-w-lg text-base leading-7 text-[#565663] sm:text-lg sm:leading-8">
                Give every conversation an owner, send approved broadcasts, and automate follow-ups your team can take over.
              </p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <a
                  href={signupHref}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white shadow-[0_12px_28px_rgba(52,87,27,.21)] transition hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]"
                >
                  Create free workspace
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </a>
                <Link
                  href="#product"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#d9d9e2] bg-white/90 px-5 py-3 text-sm font-bold text-[#3f3f49] transition hover:border-[#b4cb9e] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]"
                >
                  Explore features
                </Link>
              </div>
              <p className="mt-4 text-sm leading-6 text-[#565663]">
                No card required for the Free plan.{" "}
                <a href={loginHref} className="font-semibold text-[#34571b] underline underline-offset-4">Log in to your workspace</a>
              </p>
            </div>
            <HeroProductMockup />
          </div>

          <div className="mt-10 grid grid-cols-2 gap-4 border-t border-[#dedee7] pt-7 sm:grid-cols-4 lg:mt-14">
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

      <section id="product" className="scroll-mt-24 bg-white px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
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

      <section id="mobile" className="scroll-mt-24 border-y border-[#e4e4eb] bg-white px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-4 md:grid-cols-2">
          <div className="rounded-[20px] border border-[#e4e4eb] bg-[#f7f7fa] p-6 sm:p-8">
            <Smartphone className="h-6 w-6 text-[#1769e0]" />
            <h2 className="nx-display mt-4 text-2xl">Take your inbox with you</h2>
            <p className="mt-2 text-sm leading-6 text-[#63636f]">Open {PRODUCT_NAME} in your phone browser to reply, assign conversations and keep your customer history with you.</p>
            <Link href="/mobile" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#1769e0]">
              View Android &amp; iPhone setup <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="rounded-[20px] border border-[#e4e4eb] bg-[#f7f7fa] p-6 sm:p-8">
            <Users className="h-6 w-6 text-[#5147c3]" />
            <h2 className="nx-display mt-4 text-2xl">Manage client workspaces</h2>
            <p className="mt-2 text-sm leading-6 text-[#63636f]">Partner teams can provision customers, manage their plans and apply their own branding from a dedicated portal.</p>
            <Link href="/partners" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5147c3]">
              Explore the partner program <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section id="solutions" className="relative scroll-mt-24 overflow-hidden border-y border-[#292934] bg-[#12121a] px-4 py-16 text-white sm:px-6 lg:px-8 lg:py-24">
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

      <section id="faq" className="scroll-mt-24 bg-white px-4 py-24 sm:px-6 lg:px-8">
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
          <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm font-semibold text-[#5147c3]">
            <a href={customerPortalHref("/dashboard/support")} className="hover:underline">Workspace support</a>
            <Link href="/contact-us" className="hover:underline">Contact Nexadly</Link>
          </div>
        </div>
      </section>

      <section className="border-t border-[#dce9cf] bg-[#f2f7e8] px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="nx-display text-2xl text-[#17171f] sm:text-3xl">Set up your team’s WhatsApp workspace</h2>
            <p className="mt-2 text-sm leading-6 text-[#565663]">Create a Free workspace and connect your number when you’re ready.</p>
          </div>
          <a href={signupHref} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
            Create free workspace <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>
      </section>
    </MarketingPageShell>
  );
}
