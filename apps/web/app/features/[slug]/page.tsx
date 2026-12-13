import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
  CheckList,
  MarketingPageShell,
  SectionHeader,
} from "../../../src/components/marketing/MarketingShell";
import { CompactProductPreview } from "../../../src/components/marketing/ProductMockup";
import { featurePages, productPillars } from "../../../src/components/marketing/data";
import { FeatureStatusBadge } from "../../../src/components/FeatureStatusBadge";
import { PRODUCT_NAME } from "../../../src/lib/brand";
import { customerPortalHref } from "../../../src/lib/portalLinks";
import { publicPageMetadata } from "../../../src/lib/publicSeo";
import { PublicBreadcrumbs } from "../../../src/components/marketing/PublicStructuredData";

type FeatureSlug = keyof typeof featurePages;

export function generateStaticParams() {
  return Object.keys(featurePages).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const feature = featurePages[slug as FeatureSlug];
  if (!feature) return {};
  return publicPageMetadata(`/features/${slug}`, feature.title, feature.intro);
}

export default async function FeaturePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const feature = featurePages[slug as FeatureSlug];
  if (!feature) notFound();

  if (feature.status === "coming-soon") return <MarketingPageShell>
    <section className="border-b border-slate-200 bg-white px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <FeatureStatusBadge status="coming-soon" />
        <h1 className="mt-5 text-balance text-4xl font-semibold text-slate-950 sm:text-5xl">{feature.title}</h1>
        <p className="mt-6 max-w-2xl text-pretty text-lg leading-8 text-slate-600">{feature.intro}</p>
      </div>
    </section>
    <section className="bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700">This is a planned-feature preview. Customer access is not available yet. It does not open provider login, connect an account, publish content or start advertising spend. No release date is promised.</p>
        <h2 className="mt-8 text-xl font-semibold text-slate-950">Planned scope</h2>
        <div className="mt-4"><CheckList items={feature.bullets} /></div>
        <Link href="/features" className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-emerald-700">Explore all features<ArrowRight aria-hidden="true" className="size-4" /></Link>
      </div>
    </section>
  </MarketingPageShell>;

  const related = productPillars.filter((item) => item.href !== `/features/${slug}`);

  return (
    <MarketingPageShell>
      <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Platform features", path: "/features" }, { label: feature.title, path: `/features/${slug}` }]} />
      <section className="border-b border-slate-200 bg-white px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
          <div>
            <feature.icon aria-hidden="true" className="h-9 w-9 text-emerald-500" />
            {feature.status && <div className="mt-4"><FeatureStatusBadge status={feature.status} /></div>}
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-slate-950 md:text-6xl">
              {feature.title}
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">
              {feature.intro}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href={customerPortalHref("/signup")}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Get started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                See pricing
              </Link>
            </div>
          </div>
          <CompactProductPreview />
        </div>
      </section>

      <section className="bg-slate-50 px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.9fr_1.1fr]">
          <SectionHeader
            title={slug === "commerce" || slug === "integrations" ? "Connect the store, then choose the workflow" : "Clear controls for your team"}
            description="Review the capabilities and setup requirements below. Availability follows your plan, permissions, connected services and any Meta requirements."
          />
          <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <CheckList items={feature.bullets} />
          </div>
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader
            align="center"
            title={feature.status === "beta" ? "How the Beta works" : "How the workflow works"}
            description={feature.status === "beta" ? "Beta access depends on account eligibility and configuration. Review each step before testing with a real customer." : "Configure the connection, test the steps and review the recorded result. Creating an account does not start a live campaign."}
          />
          <div className="mt-12 grid gap-3 md:grid-cols-5">
            {feature.workflow.map((step, index) => (
              <div
                key={step}
                className="rounded-lg border border-slate-200 bg-white p-5 text-center shadow-sm"
              >
                <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-md bg-emerald-50 text-sm font-semibold text-emerald-700">
                  {index + 1}
                </div>
                <div className="mt-4 text-sm font-semibold text-slate-950">{step}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-950 px-4 py-16 text-white sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">
              Add {feature.title.toLowerCase()} to your WhatsApp stack.
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
              Create your business account, connect the channels you use and invite your team.
            </p>
          </div>
          <Link
            href={customerPortalHref("/signup")}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400"
          >
            Create account
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeader title={`Explore more ${PRODUCT_NAME} modules`} />
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {related.slice(0, 3).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm hover:border-emerald-200 hover:shadow-md"
              >
                <item.icon className="h-5 w-5 text-emerald-500" />
                <div className="mt-4 font-semibold text-slate-950">{item.title}</div>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {item.description}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </MarketingPageShell>
  );
}
