import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, Building2, Check, Layers, Mail, Users } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { PLATFORM_SUPPORT_EMAIL, PRODUCT_NAME, PUBLIC_BRAND } from "../../src/lib/brand";
import { partnerPortalHref } from "../../src/lib/portalLinks";
import { PartnerApplyForm } from "../../src/components/marketing/PartnerApplyForm";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const plans = [
  {
    tierCode: "REFERRAL",
    name: "Referral",
    audience: "For consultants and communities",
    description: "Introduce businesses that want to use WhatsApp with their team and let Nexa Flow handle onboarding.",
    fee: 0,
    term: "platform fee",
    note: "Referral eligibility, attribution and commission terms are agreed separately.",
    cta: "Ask about referrals",
  },
  {
    tierCode: "RESELLER",
    name: "Reseller",
    audience: "For agencies and implementers",
    description: "Set up and manage separate client accounts under the Nexa Flow brand.",
    fee: 0,
    term: "platform fee",
    clientRates: { inbox: 1499, automation: 2299 },
    cta: "Apply for reseller access",
  },
  {
    tierCode: "FREE_WHITE_LABEL",
    name: "White-label Starter",
    audience: "For your first branded client",
    description: "Plan a branded web portal around your first customer account.",
    fee: 0,
    term: "platform fee",
    note: "Start with one paid client account on an annual term.",
    clientRates: { inbox: 1699, automation: 2499 },
    cta: "Enquire about Starter",
  },
  {
    tierCode: "PAID_WHITE_LABEL",
    name: "White-label Growth",
    audience: "For a growing client base",
    description: "Plan a branded portal and a yearly bundle of client accounts.",
    fee: 14999,
    term: "per year",
    included: 10,
    clientRates: { inbox: 1199, automation: 1999 },
    cta: "Request a Growth quote",
  },
  {
    tierCode: "WHITE_LABEL_2_YEAR",
    name: "White-label Scale",
    audience: "For an established client portfolio",
    description: "Plan a larger bundle of branded client accounts on a two-year platform term.",
    fee: 27999,
    term: "per 24 months",
    included: 25,
    clientRates: { inbox: 1199, automation: 1999 },
    cta: "Request a Scale quote",
  },
] as const;

type PartnerPlan = (typeof plans)[number];
const resellerPortal = partnerPortalHref("/partner/dashboard?portal=reseller");

const models = [
  { title: "Refer", description: "Introduce businesses that can benefit from a shared WhatsApp inbox.", Icon: Users },
  { title: "Resell", description: "Manage multiple client accounts from a partner dashboard.", Icon: Layers },
  { title: "White-label", description: "Scope a branded web portal and domain setup for your agency.", Icon: Building2 },
] as const;

const launchSteps = [
  { title: "Create your partner account", description: "Resellers can register and verify their email to get started. For Referral and White-label, apply and use your invitation once approved." },
  { title: "Review your plan and pay", description: "After approval, open Partner plan to review your assigned tier, its confirmed fee and term. Use Buy now to pay a White-label plan fee from your partner wallet." },
  { title: "Onboard your first client", description: "Referral partners can copy their referral link from Partner plan. Resellers can activate accounts in Customers. White-label partners can also connect their own domain." },
] as const;

const questions = [
  {
    question: "What comes with each client account?",
    answer: "Inbox proposals cover a shared inbox, contacts, approved templates and broadcasts. Automation + API proposals can add workflows and scoped API access. The quote confirms the features, agent seats, connected numbers and limits for each account.",
  },
  {
    question: "Who pays for WhatsApp messages?",
    answer: "On verified direct Meta connections, Meta bills the payment method on the customer's WhatsApp Business Account. Nexa Flow software and any optional services are priced separately.",
  },
  {
    question: "How does white-label setup work?",
    answer: "Logo and colour controls are available in the partner portal. Before launch, we review which screens carry your brand and verify your domain's DNS, HTTPS and email sender where relevant. Partner-owned Meta apps and branded native apps need separate scoping and approval.",
  },
  {
    question: "How do included accounts and renewals work?",
    answer: "The Growth and Scale offers propose included Inbox accounts. Additional account rates are annual, including on the 24-month platform term. Your quote confirms allocation, renewals and any upgrades.",
  },
  {
    question: "How are referrals and customer payments handled?",
    answer: "We agree on referral attribution and commission terms before onboarding. Reseller and white-label customer invoicing and any supported payment setup are confirmed in the partner agreement.",
  },
] as const;

function enquiryHref(plan?: string) {
  const subject = plan ? `${PRODUCT_NAME} partner enquiry — ${plan}` : `${PRODUCT_NAME} partner enquiry`;
  const body = [
    "Hello Nexadly team,",
    "",
    "I'd like to discuss the Nexa Flow Partner Program.",
    "",
    ...(plan ? [`Plan of interest: ${plan}`] : []),
    "Company:",
    "Expected number of client accounts:",
    "Branding or custom domain requirements:",
    "",
    "Thank you.",
  ].join("\n");
  return `mailto:${PLATFORM_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function PartnerPlanCard({ plan }: { plan: PartnerPlan }) {
  const included = "included" in plan ? plan.included : null;
  return (
    <article className="flex min-w-0 flex-col rounded-3xl border border-[#e4e4eb] bg-white p-6 shadow-[0_12px_30px_rgba(31,29,73,.05)] sm:p-7">
      <p className="text-xs font-semibold text-[#5147c3]">{plan.audience}</p>
      <h3 className="mt-2 text-xl font-bold tracking-tight text-[#17171f]">{plan.name}</h3>
      <p className="mt-3 text-sm leading-6 text-[#5f5f6b]">{plan.description}</p>
      <div className="mt-6 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-3xl font-semibold tracking-tight text-[#17171f]">{rupees.format(plan.fee)}</span>
        <span className="text-sm text-[#5f5f6b]">{plan.term}</span>
      </div>
      {included && (
        <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-[#285b48]">
          <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
          {included} Inbox accounts included in the proposal
        </p>
      )}
      {"note" in plan && <p className="mt-3 text-sm leading-6 text-[#5f5f6b]">{plan.note}</p>}
      {"clientRates" in plan && (
        <div className="mt-5 rounded-2xl bg-[#f7f7fa] p-4">
          <p className="text-xs font-semibold text-[#5f5f6b]">{included ? "Additional accounts" : "Client accounts"} · per account/year</p>
          <dl className="mt-2 space-y-2 text-sm">
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
              <dt>Inbox</dt>
              <dd className="font-semibold">{rupees.format(plan.clientRates.inbox)}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
              <dt>Automation + API</dt>
              <dd className="font-semibold">{rupees.format(plan.clientRates.automation)}</dd>
            </div>
          </dl>
        </div>
      )}
      <div className="mt-auto space-y-2 pt-6">
        {plan.tierCode === "RESELLER" ? (
          <Link href="/partners/reseller" prefetch={false} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-[#34571b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
            Buy now <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        ) : null}
        <Link href={`/partners?tier=${plan.tierCode}#apply`} prefetch={false} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[#d7d4f5] px-4 py-2 text-sm font-semibold text-[#5147c3] hover:bg-[#f1efff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5147c3]">
          {plan.cta}
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
        </Link>
        {plan.tierCode === "RESELLER" ? (
          <Link href={resellerPortal} prefetch={false} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[#d7d4f5] px-4 py-2 text-sm font-semibold text-[#5147c3] hover:bg-[#f1efff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5147c3]">
            Open reseller portal <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        ) : null}
      </div>
    </article>
  );
}

export const metadata: Metadata = {
  title: "Partner Program",
  description: `Explore ${PRODUCT_NAME} referral, reseller and white-label proposals for agencies, consultants and implementation partners.`,
};

export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ tier?: string | string[] }> }) {
  const { tier } = await searchParams;
  const selectedTier = plans.find((plan) => plan.tierCode === tier)?.tierCode ?? "";
  const resellerApplication = selectedTier === "RESELLER";
  return (
    <MarketingPageShell>
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(circle_at_top_left,#eeedff,transparent_58%),#fbfbfd] px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-14">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#5147c3]">{PUBLIC_BRAND} · Partner Program</p>
            <h1 className="nx-display mt-4 max-w-3xl text-4xl text-[#17171f] sm:text-5xl lg:text-6xl">Bring WhatsApp operations to your clients.</h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#5f5f6b] sm:text-lg">
              Help businesses run their team inbox, campaigns and follow-ups. Choose how much of the customer relationship you want to manage.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#apply" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
                Apply for a partner account <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
              <Link href={partnerPortalHref("/partner/dashboard")} prefetch={false} className="inline-flex min-h-11 items-center rounded-xl border border-[#dedbea] bg-white px-5 py-2.5 text-sm font-semibold text-[#454550] hover:bg-[#f7f7fa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5147c3]">
                Partner sign in
              </Link>
              <a href="#partner-plans" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#dedbea] bg-white px-5 py-2.5 text-sm font-semibold text-[#454550] hover:bg-[#f7f7fa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5147c3]">
                Compare partner plans <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            </div>
          </div>
          <ul aria-label="Ways to partner" className="divide-y divide-white/15 rounded-3xl bg-[#222043] px-5 py-2 text-white shadow-[0_24px_60px_rgba(31,29,73,.2)] sm:px-7">
            {models.map(({ title, description, Icon }) => (
              <li key={title} className="flex items-start gap-4 py-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-[#ded9ff]">
                  <Icon aria-hidden="true" className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-1 text-sm leading-6 text-[#d3d1e6]">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="partner-plans" aria-labelledby="partner-plans-heading" className="scroll-mt-24 px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#5147c3]">Proposed launch pricing</p>
          <h2 id="partner-plans-heading" className="nx-display mt-3 text-3xl text-[#17171f] sm:text-4xl">Choose how you want to partner</h2>
          <p className="mt-3 max-w-3xl text-base leading-7 text-[#5f5f6b]">
            Indicative software rates in INR before applicable taxes. Your written quote confirms prices, included accounts and setup. Pick a plan to apply; we confirm the details with you before activation.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {plans.slice(0, 3).map((plan) => <PartnerPlanCard key={plan.name} plan={plan} />)}
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {plans.slice(3).map((plan) => <PartnerPlanCard key={plan.name} plan={plan} />)}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e4e4eb] bg-[#f7f7fa] px-4 py-3">
            <p className="text-sm leading-6 text-[#5f5f6b]">Already approved for White-label? Your confirmed fee and term are in Partner plan.</p>
            <Link href={partnerPortalHref("/partner/plan")} prefetch={false} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-[#d7d4f5] bg-white px-4 py-2 text-sm font-semibold text-[#5147c3] hover:bg-[#eeedff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5147c3]">
              Open Partner plan <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="partner-launch-heading" className="border-y border-[#e4e4eb] bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 id="partner-launch-heading" className="nx-display text-3xl text-[#17171f] sm:text-4xl">From enquiry to first client</h2>
          <ol className="mt-7 grid gap-6 md:grid-cols-3">
            {launchSteps.map((step, index) => (
              <li key={step.title} className="border-t border-[#dedbea] pt-4">
                <span aria-hidden="true" className="text-sm font-bold text-[#5147c3]">0{index + 1}</span>
                <h3 className="mt-2 text-lg font-bold">{step.title}</h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-[#5f5f6b]">{step.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="apply" aria-labelledby="partner-apply-heading" className="scroll-mt-24 border-b border-[#e4e4eb] bg-[#fbfbfd] px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[0.75fr_1.25fr] lg:gap-14">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#5147c3]">Become a partner</p>
            <h2 id="partner-apply-heading" className="nx-display mt-3 text-3xl text-[#17171f] sm:text-4xl">
              {resellerApplication ? "Apply for reseller access" : "Apply in two minutes"}
            </h2>
            <p className="mt-3 max-w-sm text-base leading-7 text-[#5f5f6b]">
              Tell us about your business. After approval, you’ll receive an email to set your password and sign in to the partner portal.
            </p>
            {resellerApplication && (
              <Link href="/partners/reseller" prefetch={false} className="mr-2 mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
                Create a reseller account <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            )}
            <Link
              href={resellerApplication ? resellerPortal : partnerPortalHref("/partner/dashboard")}
              prefetch={false}
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d7d4f5] bg-white px-4 py-2 text-sm font-semibold text-[#5147c3] hover:bg-[#f1efff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5147c3]"
            >
              {resellerApplication ? "Open reseller portal" : "Sign in to your partner portal"}
              <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
            </Link>
          </div>
          <PartnerApplyForm selectedTier={selectedTier} />
        </div>
      </section>

      <section id="partner-faq" aria-labelledby="partner-faq-heading" className="scroll-mt-24 px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[0.75fr_1.25fr] lg:gap-14">
          <div>
            <h2 id="partner-faq-heading" className="nx-display text-3xl text-[#17171f] sm:text-4xl">Partner questions</h2>
            <p className="mt-3 max-w-sm text-base leading-7 text-[#5f5f6b]">Talk through customer limits, branding and billing before selecting a plan.</p>
            <a href={enquiryHref()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
              <Mail aria-hidden="true" className="h-4 w-4" /> Email partner enquiries
            </a>
            <p className="mt-2 text-sm text-[#5f5f6b]">{PLATFORM_SUPPORT_EMAIL}</p>
          </div>
          <div className="divide-y divide-[#e4e4eb] rounded-3xl border border-[#e4e4eb] bg-white px-5 sm:px-6">
            {questions.map(({ question, answer }) => (
              <details key={question} className="py-4">
                <summary className="cursor-pointer rounded-sm text-sm font-semibold text-[#17171f] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5147c3]">
                  {question}
                </summary>
                <p className="mt-3 text-sm leading-6 text-[#5f5f6b]">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </MarketingPageShell>
  );
}
