import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { PartnerRegistrationForm } from "../../../src/components/marketing/PartnerRegistrationForm";
import { IconField } from "../../../src/components/marketing/v3/IconField";
import { ScreenWall } from "../../../src/components/marketing/pages/Screens";
import stage from "../../../src/components/marketing/v3/stage.module.css";
import { BrandPreview } from "../../../src/components/marketing/pages/BrandPreview";
import { Points, Questions } from "../../../src/components/marketing/pages/parts";
import pages from "../../../src/components/marketing/pages/pages.module.css";
import { publicPageMetadata } from "../../../src/lib/publicSeo";
import { partnerPortalHref } from "../../../src/lib/portalLinks";

export const metadata: Metadata = publicPageMetadata("/partners/white-label", "White-label WhatsApp platform", "Offer a WhatsApp inbox under your own brand and domain. Try your brand on a sample portal, then verify your work email to create a White-label account.");

const CONTROLS = [
  { title: "Brand", text: "Your name, logo and colours on the customer portal." },
  { title: "Domain", text: "Your own web address, checked and secured before it goes live." },
  { title: "Prices", text: "Set what your clients pay, with your own plans and coupons." },
  { title: "Email", text: "Send account emails from your own verified sender." },
  { title: "Menu", text: "Choose which tools your clients see, within their plan." },
  { title: "Team", text: "Give your staff access to the accounts they look after." },
];
const STEPS = ["Create your account and verify your email.", "Add wallet credit and activate your plan.", "Upload your logo and choose colours.", "Add two DNS records for your domain.", "Create your first client account."];

const QUESTIONS = [
  { q: "When does my domain go live?", a: "After both DNS records and the security certificate are checked. Until then, customers can't open it by mistake." },
  { q: "Can I choose which tools clients see?", a: "Yes. You choose the menu for your clients, within what their plan includes." },
  { q: "What happens after I sign up?", a: "You verify your email, add wallet credit and activate the plan. Then you add your brand and first client." },
];

export default async function WhiteLabelRegistrationPage({
  searchParams,
}: {
  searchParams: Promise<{ tier?: string | string[] }>;
}) {
  const { tier } = await searchParams;
  return (
    <MarketingPageShell>
      <section className="bg-[#f7f8f4] px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-2 lg:gap-14">
          <div>
            <Link href="/partners#partner-account" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#86efac] hover:underline">
              <ArrowLeft aria-hidden="true" size={16} /> Partner account options
            </Link>
            <h1 className="nx-display mt-4 text-4xl text-[#17171f] sm:text-5xl">Create a White-label account</h1>
            <p className="mt-4 max-w-md leading-7 text-[#526053]">
              Choose a plan and verify your work email to set your password. In Partner Portal, add wallet credits, activate the plan and set up your branded customer workspace.
            </p>
            <Link href={partnerPortalHref("/partner/dashboard")} prefetch={false}
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#86efac] underline underline-offset-4">
              Already registered? Open Partner Portal
            </Link>
          </div>
          <PartnerRegistrationForm mode="white-label" requestedTierCode={typeof tier === "string" ? tier : undefined} />
        </div>
      </section>
      <section aria-labelledby="brand-title" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="brand-title">See it with <em>your name on it</em></h2><p>Type a name and pick a colour.</p></div>
        <BrandPreview />
      </div></section>
      <section aria-labelledby="control-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
        <div className={stage.head}><h2 id="control-title">What you <em>control</em></h2></div><Points items={CONTROLS} />
      </div></section>
      <section aria-labelledby="order-title" className={`${stage.dark} ${stage.section}`}><IconField /><div className={stage.inner}>
        <div className={stage.teamHead}><h2 id="order-title">From sign-up to <em>your own portal</em></h2></div>
        <ol className={pages.steps}>{STEPS.map((text) => <li key={text}>{text}</li>)}</ol>
        <p className={pages.need}>Your domain goes live only after both DNS records and the certificate are checked.</p>
      </div></section>
      <section aria-labelledby="clients-title" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="clients-title">What your <em>clients get</em></h2><p>Real screens with a sample shop. Your clients see your brand instead.</p></div><ScreenWall ids={["inbox", "chatbot", "campaigns"]} />
      </div></section>
      <section aria-labelledby="ask-title" className={`${stage.section} ${stage.tint}`}><div className={`${stage.inner} ${stage.split}`} style={{ alignItems: "start" }}>
        <div><h2 id="ask-title">Common <em>questions</em></h2><p>Compare every option on the <Link href="/partners" className="font-semibold text-[#166534] underline underline-offset-4">partner page</Link>.</p></div><Questions items={QUESTIONS} />
      </div></section>
    </MarketingPageShell>
  );
}
