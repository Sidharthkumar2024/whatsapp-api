import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { PartnerRegistrationForm } from "../../../src/components/marketing/PartnerRegistrationForm";
import { partnerPortalHref } from "../../../src/lib/portalLinks";

export const metadata: Metadata = {
  title: "Create a White-label account",
  description: "Verify your work email to open your White-label workspace and set up your branded customer portal.",
};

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
            <Link href="/partners#partner-account" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#34571b]">
              <ArrowLeft aria-hidden="true" size={16} /> Partner account options
            </Link>
            <h1 className="nx-display mt-4 text-4xl text-[#17171f] sm:text-5xl">Create a White-label account</h1>
            <p className="mt-4 max-w-md leading-7 text-[#526053]">
              Choose a plan and verify your work email to set your password. In Partner Portal, add wallet credits, activate the plan and set up your branded customer workspace.
            </p>
            <Link href={partnerPortalHref("/partner/dashboard")} prefetch={false}
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#34571b] underline underline-offset-4">
              Already registered? Open Partner Portal
            </Link>
          </div>
          <PartnerRegistrationForm mode="white-label" requestedTierCode={typeof tier === "string" ? tier : undefined} />
        </div>
      </section>
    </MarketingPageShell>
  );
}
