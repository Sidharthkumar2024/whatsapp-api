import { publicPageMetadata } from "../../src/lib/publicSeo";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { featurePages } from "../../src/components/marketing/data";
import { customerPortalHref } from "../../src/lib/portalLinks";

export const metadata: Metadata = publicPageMetadata("/features", "Platform features", "Explore Nexadly inbox, AI, automation, channels, campaigns, commerce, bookings and team tools.");

export default function FeaturesPage() {
  return (
    <MarketingPageShell light>
      <section className="px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-500">Nexadly platform</p>
          <h1 className="mt-5 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">From the first message to the next customer.</h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">Explore the tools your team uses to answer conversations, automate follow-ups, manage orders and keep work moving.</p>
          <Link href={customerPortalHref("/signup")} className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white">
            Create your account <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </section>
      <section aria-label="Platform feature directory" className="bg-slate-50 px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Object.entries(featurePages).map(([slug, feature]) => (
            <article key={slug} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6">
              <feature.icon aria-hidden="true" className="h-7 w-7 text-emerald-600" />
              <h2 className="mt-5 text-xl font-semibold text-slate-950">{feature.title}{feature.status && <span className="block mt-2 text-xs text-emerald-800">{feature.status === "coming-soon" ? "Coming soon" : "Beta"}</span>}</h2>
              <p className="mt-3 flex-1 text-sm leading-6 text-slate-600">{feature.intro}</p>
              <Link href={`/features/${slug}`} className="mt-5 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-4">
                Explore {feature.title.toLowerCase()} <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </article>
          ))}
        </div>
      </section>
    </MarketingPageShell>
  );
}
