import { publicPageMetadata } from "../../src/lib/publicSeo";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, Building2, Check, Layers, Mail, Users } from "lucide-react";
import { z } from "zod";
import { resolveApiBase } from "../../src/lib/apiBase";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { PRODUCT_NAME, PUBLIC_BRAND } from "../../src/lib/brand";
import { partnerPortalHref } from "../../src/lib/portalLinks";
import { ScrollStory } from "../../src/components/marketing/motion/ScrollStory";
import { EarningsPlanner } from "../../src/components/marketing/pages/EarningsPlanner";
import { ScreenWall } from "../../src/components/marketing/pages/Screens";
import partner from "../../src/components/marketing/pages/partner.module.css";
import stage from "../../src/components/marketing/v3/stage.module.css";
import { PartnerApplyForm } from "../../src/components/marketing/PartnerApplyForm";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  trailingZeroDisplay: "stripIfInteger",
} as Intl.NumberFormatOptions);

const plans = [
  {
    tierCode: "REFERRAL",
    name: "Referral",
    audience: "For consultants and communities",
    description: "Introduce businesses that want to use WhatsApp with their team and let Nexadly handle onboarding.",
    note: "We confirm eligibility and payout terms before you start.",
    cta: "Ask about referrals",
  },
  {
    tierCode: "RESELLER",
    name: "Reseller",
    audience: "For agencies and implementers",
    description: "Set up and manage separate client accounts under the Nexadly brand.",
    cta: "Apply for reseller access",
  },
  {
    tierCode: "FREE_WHITE_LABEL",
    name: "White-label Starter",
    audience: "For your first branded client",
    description: "Plan a branded web portal around your first customer account.",
    note: "Review the annual client account rate before activation.",
    cta: "Enquire about Starter",
  },
  {
    tierCode: "PAID_WHITE_LABEL",
    name: "White-label Growth",
    audience: "For a growing client base",
    description: "Set up a branded portal and manage your included client accounts.",
    cta: "Request a Growth quote",
  },
  {
    tierCode: "WHITE_LABEL_2_YEAR",
    name: "White-label Scale",
    audience: "For an established client portfolio",
    description: "Manage a larger branded client portfolio from one portal.",
    cta: "Request a Scale quote",
  },
] as const;

type PartnerPlan = (typeof plans)[number];
const tierTermsSchema = z.object({
  code: z.string(),
  feePaise: z.number().int().nonnegative(),
  termMonths: z.number().int().positive(),
  freeAccounts: z.number().int().nonnegative(),
  includedFullAccounts: z.number().int().nonnegative(),
  basicPricePaise: z.number().int().nonnegative().optional(),
  fullPricePaise: z.number().int().nonnegative().optional(),
  referralPercent: z.number().int().nonnegative().optional(),
  referralMonths: z.number().int().positive().optional(),
});
type TierTerms = z.infer<typeof tierTermsSchema>;

async function loadPartnerTierTerms() {
  try {
    const apiOrigin = process.env.API_URL?.trim().replace(/\/+$/, "") || resolveApiBase();
    const response = await fetch(`${apiOrigin}/api/v1/pricing/partner-tiers`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const data = z.object({ success: z.literal(true), data: z.array(tierTermsSchema) }).parse(await response.json()).data;
    return new Map(data.map(item => [item.code, item]));
  } catch {
    return null;
  }
}

const resellerPortal = partnerPortalHref("/partner/dashboard?portal=reseller");

const models = [
  { title: "Referral", description: "Introduce businesses that can benefit from a shared WhatsApp inbox.", Icon: Users, action: null },
  { title: "Reseller account", description: "Create a partner account and manage client accounts under the Nexadly brand.", Icon: Layers, action: { label: "Create a reseller account", href: "/partners/reseller" } },
  { title: "White-label account", description: "Set up a customer portal on your own brand and domain.", Icon: Building2, action: { label: "Create a White-label account", href: "/partners/white-label" } },
] as const;

const launchSteps = [
  { title: "Create your partner account", description: "Reseller and eligible White-label owners can register and verify their work email. Referral enquiries use the application form." },
  { title: "Review your plan and pay", description: "Open Partner plan to review your assigned tier, fee and term. Use Buy now to pay the White-label plan fee from your partner wallet." },
  { title: "Onboard your first client", description: "Referral partners can copy their referral link from Partner plan. Resellers can activate accounts in Customers. White-label partners can also connect their own domain." },
] as const;

const roles = [
  ["Who the client sees", "Nexadly", "Nexadly", "Your brand"],
  ["Client accounts", "We set them up", "You manage them", "You manage them"],
  ["Your own domain", "No", "No", "Yes"],
  ["Prices your clients pay", "Our plans", "Agreed with you", "You decide"],
  ["Best for", "Introducing a business", "Agencies running accounts", "Building your own product"],
] as const;

const journey = [
  { key: "invite", label: "Create", title: "Open an account for your client.", text: "Add the business, choose a plan and send the invitation from Partner Portal.", icon: <Building2 size={18} aria-hidden="true" />, lines: [["card", "New client · Asha Clinic"], ["card", "Plan chosen · invitation sent"]] },
  { key: "connect", label: "Connect", title: "They connect their own number.", text: "The client signs in with Meta and keeps ownership of the number. You can see what is still to do.", icon: <Layers size={18} aria-hidden="true" />, lines: [["card", "WhatsApp number connected"], ["in", "Is this the clinic?"], ["out", "Yes! How can we help?"]] },
  { key: "grow", label: "Support", title: "Help them get value every month.", text: "Watch account health, renewals and support tickets for all your clients in one place.", icon: <Users size={18} aria-hidden="true" />, lines: [["card", "Asha Clinic · renewal in 30 days"], ["card", "Support ticket answered"]] },
] as const;

const questions = [
  {
    question: "What comes with each client account?",
    answer: "Inbox proposals cover a shared inbox, contacts, approved templates and broadcasts. Automation + API proposals can add workflows and scoped API access. The quote confirms the features, agent seats, connected numbers and limits for each account.",
  },
  {
    question: "Who pays for WhatsApp messages?",
    answer: "On verified direct Meta connections, Meta bills the payment method on the customer's WhatsApp Business Account. Nexadly software and any optional services are priced separately.",
  },
  {
    question: "How does white-label setup work?",
    answer: "White-label Setup manages branding, domain verification and your email sender. Eligible owners can buy the Android APK separately in Partner Portal. Once the checkout is available and payment is verified, the system runs the build and publishes the signed app to your branded domain.",
  },
  {
    question: "How do included accounts and renewals work?",
    answer: "Your Partner plan shows included accounts, renewals and upgrades. Additional account rates are annual, including on the 24-month platform term.",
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
    "I'd like to discuss the Nexadly Partner Program.",
    "",
    ...(plan ? [`Plan of interest: ${plan}`] : []),
    "Company:",
    "Expected number of client accounts:",
    "Branding or custom domain requirements:",
    "",
    "Thank you.",
  ].join("\n");
  return `mailto:${"hello@nexadly.com"}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function PartnerPlanCard({ plan, terms, termsLoaded }: { plan: PartnerPlan; terms?: TierTerms; termsLoaded: boolean }) {
  const included = [
    ...(terms?.freeAccounts ? [`${terms.freeAccounts} Inbox`] : []),
    ...(terms?.includedFullAccounts ? [`${terms.includedFullAccounts} Full`] : []),
  ];
  return (
    <article className="flex min-w-0 flex-col rounded-3xl border border-[#e4e4eb] bg-white p-6 shadow-[0_12px_30px_rgba(20,83,45,.05)] sm:p-7">
      <p className="text-xs font-semibold text-[#166534]">{plan.audience}</p>
      <h3 className="mt-2 text-xl font-bold tracking-tight text-[#17171f]">{plan.name}</h3>
      <p className="mt-3 text-sm leading-6 text-[#5f5f6b]">{plan.description}</p>
      {terms ? (
        <div className="mt-6 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-3xl font-semibold tracking-tight text-[#17171f]">{rupees.format(terms.feePaise / 100)}</span>
          <span className="text-sm text-[#5f5f6b]">
            {terms.feePaise === 0 ? "platform fee" : terms.termMonths === 12 ? "per year" : `per ${terms.termMonths} months`}
          </span>
        </div>
      ) : (
        <p className="mt-6 text-sm text-[#5f5f6b]">Ask about current pricing and availability.</p>
      )}
      {included.length > 0 && (
        <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-[#285b48]">
          <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
          {included.join(" and ")} accounts included per term
        </p>
      )}
      {terms?.referralPercent ? (
        <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-[#285b48]">
          <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
          Earn {terms.referralPercent}% of what they pay us for {terms.referralMonths ?? 12} months
        </p>
      ) : null}
      {terms?.basicPricePaise && terms.fullPricePaise ? (
        <dl className="mt-4 space-y-1 text-sm text-[#5f5f6b]">
          <div className="flex justify-between gap-3"><dt>Inbox account</dt><dd className="font-semibold text-[#17171f]">{rupees.format(terms.basicPricePaise / 100)} / year</dd></div>
          <div className="flex justify-between gap-3"><dt>Full account</dt><dd className="font-semibold text-[#17171f]">{rupees.format(terms.fullPricePaise / 100)} / year</dd></div>
        </dl>
      ) : null}
      {"note" in plan && <p className="mt-3 text-sm leading-6 text-[#5f5f6b]">{plan.note}</p>}
      <div className="mt-auto space-y-2 pt-6">
        {plan.tierCode === "RESELLER" && (!termsLoaded || terms?.feePaise === 0) && (
          <Link href="/partners/reseller" prefetch={false} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-[#34571b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
            Buy now <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        )}
        {(plan.tierCode === "PAID_WHITE_LABEL" || plan.tierCode === "WHITE_LABEL_2_YEAR") &&
          (!termsLoaded || (terms?.feePaise ?? 0) > 0) && (
          <Link href={`/partners/white-label?tier=${plan.tierCode}`} prefetch={false}
            className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-[#34571b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
            Choose {plan.name} <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        )}
        <Link href={`/partners?tier=${plan.tierCode}#apply`} prefetch={false} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[#bfdcc8] px-4 py-2 text-sm font-semibold text-[#166534] hover:bg-[#eefaf2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534]">
          {plan.cta}
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
        </Link>
        {plan.tierCode === "RESELLER" ? (
          <Link href={resellerPortal} prefetch={false} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[#bfdcc8] px-4 py-2 text-sm font-semibold text-[#166534] hover:bg-[#eefaf2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534]">
            Open reseller portal <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        ) : null}
      </div>
    </article>
  );
}

export const metadata: Metadata = publicPageMetadata("/partners", "Partner Program", `Explore ${PRODUCT_NAME} referral, reseller and white-label proposals for agencies, consultants and implementation partners.`);

export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ tier?: string | string[] }> }) {
  const [{ tier }, tierTerms] = await Promise.all([searchParams, loadPartnerTierTerms()]);
  const selectedTier = plans.find((plan) => plan.tierCode === tier)?.tierCode ?? "";
  const resellerApplication = selectedTier === "RESELLER";
  return (
    <MarketingPageShell>
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(circle_at_top_left,#e4f7e9,transparent_58%),#fbfbfd] px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-14">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#166534]">{PUBLIC_BRAND} · Partner Program</p>
            <h1 className="nx-display mt-4 max-w-3xl text-4xl text-[#17171f] sm:text-5xl lg:text-6xl">Bring WhatsApp operations to your clients.</h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#5f5f6b] sm:text-lg">
              Help businesses run their team inbox, campaigns and follow-ups. Choose how much of the customer relationship you want to manage.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#partner-account" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
                Create a partner account <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
              <Link href={partnerPortalHref("/partner/dashboard")} prefetch={false} className="inline-flex min-h-11 items-center rounded-xl border border-[#d3e0d8] bg-white px-5 py-2.5 text-sm font-semibold text-[#454550] hover:bg-[#f7f7fa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534]">
                Partner sign in
              </Link>
              <a href="#partner-plans" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d3e0d8] bg-white px-5 py-2.5 text-sm font-semibold text-[#454550] hover:bg-[#f7f7fa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534]">
                Compare partner plans <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            </div>
          </div>
          <ul id="partner-account" aria-label="Partner account options" className="scroll-mt-36 divide-y divide-white/15 rounded-3xl bg-[#0c2b22] px-5 py-2 text-white shadow-[0_24px_60px_rgba(20,83,45,.2)] sm:px-7">
            {models.map(({ title, description, Icon, action }) => (
              <li key={title} className="flex items-start gap-4 py-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-[#86efac]">
                  <Icon aria-hidden="true" className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-1 text-sm leading-6 text-[#c6d5cc]">{description}</p>
                  {action && (
                    <Link href={action.href} prefetch={false} className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                      {action.label} <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="partner-plans" aria-labelledby="partner-plans-heading" className="scroll-mt-36 lg:scroll-mt-24 px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#166534]">Partner plans</p>
          <h2 id="partner-plans-heading" className="nx-display mt-3 text-3xl text-[#17171f] sm:text-4xl">Choose how you want to partner</h2>
          <p className="mt-3 max-w-3xl text-base leading-7 text-[#5f5f6b]">
            You pay a yearly rate for each client account and set your own selling price. Pro and Pro Plus accounts have their own rate, shown in Partner Portal. Prices are before GST.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {plans.slice(0, 3).map((plan) => <PartnerPlanCard key={plan.tierCode} plan={plan} terms={tierTerms?.get(plan.tierCode)} termsLoaded={tierTerms !== null} />)}
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {plans.slice(3).map((plan) => <PartnerPlanCard key={plan.tierCode} plan={plan} terms={tierTerms?.get(plan.tierCode)} termsLoaded={tierTerms !== null} />)}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e4e4eb] bg-[#f7f7fa] px-4 py-3">
            <p className="text-sm leading-6 text-[#5f5f6b]">Already have a White-label account? Your confirmed fee and term are in Partner plan.</p>
            <Link href={partnerPortalHref("/partner/plan")} prefetch={false} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-[#bfdcc8] bg-white px-4 py-2 text-sm font-semibold text-[#166534] hover:bg-[#e4f7e9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534]">
              Open Partner plan <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="partner-roles-heading" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
        <div className={stage.head}><h2 id="partner-roles-heading">Who does <em>what</em></h2></div>
        <div className={partner.table} role="region" aria-labelledby="partner-roles-heading" tabIndex={0}><table>
          <thead><tr><td />{["Referral", "Reseller", "White label"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{roles.map(([label, ...cells]) => <tr key={label}><th scope="row">{label}</th>{cells.map((text, index) => <td key={index}>{text}</td>)}</tr>)}</tbody>
        </table></div>
      </div></section>

      <section aria-labelledby="partner-journey-heading" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="partner-journey-heading">Your client, <em>from day one</em></h2><p>Scroll to see what you handle at each stage.</p></div>
        <ScrollStory steps={journey} label="Client journey" business="Partner Portal" />
      </div></section>

      <section aria-labelledby="partner-clients-heading" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="partner-clients-heading">What your <em>clients work with</em></h2><p>Real screens, with a sample shop. Nothing for you to build.</p></div><ScreenWall ids={["inbox", "chatbot", "campaigns", "orders", "reports"]} />
      </div></section>

      <section id="earnings" aria-labelledby="partner-earnings-heading" className={`${stage.section} ${stage.tint} scroll-mt-16`}><div className={stage.inner}>
        <div className={stage.head}><h2 id="partner-earnings-heading">Plan <em>your margin</em></h2><p>Use your own prices and costs. This is a calculator, not an earnings promise.</p></div>
        <EarningsPlanner />
      </div></section>

      <section aria-labelledby="partner-launch-heading" className="border-y border-[#e4e4eb] bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 id="partner-launch-heading" className="nx-display text-3xl text-[#17171f] sm:text-4xl">From enquiry to first client</h2>
          <ol className="mt-7 grid gap-6 md:grid-cols-3">
            {launchSteps.map((step, index) => (
              <li key={step.title} className="border-t border-[#d3e0d8] pt-4">
                <span aria-hidden="true" className="text-sm font-bold text-[#166534]">0{index + 1}</span>
                <h3 className="mt-2 text-lg font-bold">{step.title}</h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-[#5f5f6b]">{step.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="apply" aria-labelledby="partner-apply-heading" className="scroll-mt-36 lg:scroll-mt-24 border-b border-[#e4e4eb] bg-[#fbfbfd] px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[0.75fr_1.25fr] lg:gap-14">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#166534]">Become a partner</p>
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
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#bfdcc8] bg-white px-4 py-2 text-sm font-semibold text-[#166534] hover:bg-[#eefaf2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534]"
            >
              {resellerApplication ? "Open reseller portal" : "Sign in to your partner portal"}
              <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
            </Link>
          </div>
          <PartnerApplyForm selectedTier={selectedTier} />
        </div>
      </section>

      <section id="partner-faq" aria-labelledby="partner-faq-heading" className="scroll-mt-36 lg:scroll-mt-24 px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[0.75fr_1.25fr] lg:gap-14">
          <div>
            <h2 id="partner-faq-heading" className="nx-display text-3xl text-[#17171f] sm:text-4xl">Partner questions</h2>
            <p className="mt-3 max-w-sm text-base leading-7 text-[#5f5f6b]">Talk through customer limits, branding and billing before selecting a plan.</p>
            <a href={enquiryHref()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
              <Mail aria-hidden="true" className="h-4 w-4" /> Email partner enquiries
            </a>
            <p className="mt-2 text-sm text-[#5f5f6b]">{"hello@nexadly.com"}</p>
          </div>
          <div className="divide-y divide-[#e4e4eb] rounded-3xl border border-[#e4e4eb] bg-white px-5 sm:px-6">
            {questions.map(({ question, answer }) => (
              <details key={question} className="py-4">
                <summary className="cursor-pointer rounded-sm text-sm font-semibold text-[#17171f] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#166534]">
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
