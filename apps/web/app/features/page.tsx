import { publicPageMetadata } from "../../src/lib/publicSeo";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { FeatureStatusBadge } from "../../src/components/FeatureStatusBadge";
import { featurePages } from "../../src/components/marketing/data";
import { customerPortalHref } from "../../src/lib/portalLinks";

export const metadata: Metadata = publicPageMetadata("/features", "WhatsApp & E-commerce Features", "Explore WhatsApp inbox, AI assistance, campaigns and Shopify or WooCommerce workflows, with clear Beta and Coming soon availability.");

export default function FeaturesPage() {
  return (
    <MarketingPageShell>
      <section className="px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600">For Shopify, WooCommerce &amp; e-commerce teams</p>
          <h1 className="mt-5 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">From a store question to a useful next step.</h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">Bring customer conversations, configured store events and consent-based follow-ups into one team workflow. Explore the details and check availability: Beta has stated limits, and Coming soon tools remain previews.</p>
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
              <div className="mt-5 flex flex-wrap items-center gap-3"><h2 className="text-xl font-semibold text-slate-950">{feature.title}</h2>{feature.status && <FeatureStatusBadge status={feature.status} />}</div>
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
