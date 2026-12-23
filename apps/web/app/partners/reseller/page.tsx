import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { EarningsPlanner } from "../../../src/components/marketing/pages/EarningsPlanner";
import { Points, Questions } from "../../../src/components/marketing/pages/parts";
import { ScreenWall } from "../../../src/components/marketing/pages/Screens";
import stage from "../../../src/components/marketing/v3/stage.module.css";
import { publicPageMetadata } from "../../../src/lib/publicSeo";
import { partnerPortalHref } from "../../../src/lib/portalLinks";
import { PartnerRegistrationForm } from "../../../src/components/marketing/PartnerRegistrationForm";

export const metadata: Metadata = publicPageMetadata("/partners/reseller", "Become a WhatsApp platform reseller", "Create a reseller account with no platform fee. Set up client accounts, manage plans and renewals, and plan your own margin.");

const TASKS = [
  { title: "Set up clients", text: "Create each business, choose a plan and invite its owner." },
  { title: "Look after renewals", text: "See what is due and renew from your partner wallet." },
  { title: "Help when asked", text: "Answer tickets and see which accounts need attention." },
];

const QUESTIONS = [
  { q: "Which brand do my clients see?", a: "Nexadly. If you want your own name, logo and domain, choose a White-label account." },
  { q: "What do I pay for a client?", a: "The portal shows the charge before you activate each client account. There is no platform fee for the reseller account itself." },
  { q: "Can one client see another client's chats?", a: "No. Every client has a separate account with its own team, contacts and numbers." },
];

export default function ResellerRegistrationPage() {
  const portal = partnerPortalHref("/partner/dashboard?portal=reseller");
  return (
    <MarketingPageShell>
      <section className="bg-[#f7f8f4] px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-2 lg:gap-14">
          <div>
            <Link href="/partners#partner-plans" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#86efac] hover:underline">
              <ArrowLeft aria-hidden="true" size={16} /> Partner plans
            </Link>
            <h1 className="nx-display mt-4 text-4xl text-[#17171f] sm:text-5xl">Create a reseller account</h1>
            <p className="mt-4 max-w-md leading-7 text-[#526053]">
              Manage client workspaces, plans and renewals from your reseller portal. Verify your work email to set a password and open the portal.
            </p>
            <dl className="mt-6 max-w-md rounded-2xl border border-[#d7e6ca] bg-white p-5">
              <div className="flex items-center justify-between gap-4">
                <dt className="font-semibold text-[#2b2b35]">Reseller platform fee</dt>
                <dd className="text-2xl font-bold text-[#34571b]">₹0</dd>
              </div>
              <div className="mt-3 border-t border-[#e4e4eb] pt-3 text-sm leading-6 text-[#526053]">
                <dt className="sr-only">Client account charges</dt>
                <dd>Any client plan charges are quoted in the portal before you activate a client account.</dd>
              </div>
            </dl>
            <Link href={portal} prefetch={false} className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#86efac] underline underline-offset-4">
              Already registered? Open reseller portal
            </Link>
          </div>
          <PartnerRegistrationForm mode="reseller" />
        </div>
      </section>
      <section aria-labelledby="reseller-title" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="reseller-title">What you do <em>in the portal</em></h2></div><Points items={TASKS} />
      </div></section>
      <section aria-labelledby="margin-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
        <div className={stage.head}><h2 id="margin-title">Plan <em>your margin</em></h2><p>Use your own prices and costs. This is a calculator, not an earnings promise.</p></div><EarningsPlanner />
      </div></section>
      <section aria-labelledby="clients-title" className={`${stage.section}`}><div className={stage.inner}>
        <div className={stage.head}><h2 id="clients-title">What your <em>clients get</em></h2><p>Real screens, with a sample shop.</p></div><ScreenWall ids={["inbox", "chatbot", "campaigns"]} />
      </div></section>
      <section aria-labelledby="ask-title" className={`${stage.section} ${stage.tint}`}><div className={`${stage.inner} ${stage.split}`} style={{ alignItems: "start" }}>
        <div><h2 id="ask-title">Common <em>questions</em></h2><p>Compare every option on the <Link href="/partners" className="font-semibold text-[#166534] underline underline-offset-4">partner page</Link>.</p></div><Questions items={QUESTIONS} />
      </div></section>
    </MarketingPageShell>
  );
}
