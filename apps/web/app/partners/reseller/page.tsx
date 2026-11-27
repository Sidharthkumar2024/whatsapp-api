import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { partnerPortalHref } from "../../../src/lib/portalLinks";
import { PartnerRegistrationForm } from "../../../src/components/marketing/PartnerRegistrationForm";

export const metadata: Metadata = {
  title: "Create a reseller account",
  description: "Start a Nexa Flow reseller workspace with no platform fee.",
};

export default function ResellerRegistrationPage() {
  const portal = partnerPortalHref("/partner/dashboard?portal=reseller");
  return (
    <MarketingPageShell>
      <section className="bg-[#f7f8f4] px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-2 lg:gap-14">
          <div>
            <Link href="/partners#partner-plans" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#34571b]">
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
            <Link href={portal} prefetch={false} className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#34571b] underline underline-offset-4">
              Already registered? Open reseller portal
            </Link>
          </div>
          <PartnerRegistrationForm mode="reseller" />
        </div>
      </section>
    </MarketingPageShell>
  );
}
