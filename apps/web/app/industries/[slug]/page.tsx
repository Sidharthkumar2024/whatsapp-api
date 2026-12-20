import { FeatureDemo } from "../../../src/components/marketing/experience/FeatureDemo";
import experience from "../../../src/components/marketing/experience/experience.module.css";
import { IndustryJourney } from "../../../src/components/marketing/experience/IndustryJourney";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Bell, CheckCircle2 } from "lucide-react";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { INDUSTRIES, industryBySlug } from "../../../src/components/marketing/industries";
import { TEMPLATE_STARTERS, STARTER_LANGUAGES } from "../../templates/templateStarters";
import { customerPortalHref } from "../../../src/lib/portalLinks";
import { publicPageMetadata } from "../../../src/lib/publicSeo";
import { PublicBreadcrumbs } from "../../../src/components/marketing/PublicStructuredData";

export function generateStaticParams() {
  return INDUSTRIES.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const industry = industryBySlug(slug);
  if (!industry) return {};
  return publicPageMetadata(`/industries/${slug}`, `WhatsApp for ${industry.name.toLowerCase()}`, industry.intro);
}

/** A template body with its sample values filled in, as the customer would see it. */
function preview(body: string, samples: Record<string, string>) {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => samples[n] ?? `{{${n}}}`);
}

export default async function IndustryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const industry = industryBySlug(slug);
  if (!industry) notFound();
  const { name, headline, intro, icon: Icon, useCases, chat, reminders, questions, starterKey } = industry;
  const templates = TEMPLATE_STARTERS.filter((t) => t.industry === starterKey);
  const others = INDUSTRIES.filter((i) => i.slug !== slug);
  const signupHref = customerPortalHref("/signup");

  return (
    <MarketingPageShell light>
      <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Industries", path: "/industries" }, { label: name, path: `/industries/${slug}` }]} />
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(ellipse_at_top_right,#e3efcc,transparent_58%),linear-gradient(145deg,#f9fbf4_40%,#f3faf6)] px-4 pb-12 pt-10 sm:px-6 lg:px-8 lg:pt-14">
        <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center">
          <div>
            <nav aria-label="Breadcrumb" className="text-sm text-[#565663]">
              <Link href="/industries" className="hover:underline">Industries</Link> <span aria-hidden="true">/</span> {name}
            </nav>
            <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#d7e6ca] bg-white/90 px-3 py-1.5 text-xs font-bold text-[#34571b]">
              <Icon aria-hidden="true" className="h-4 w-4" /> WhatsApp for {name.toLowerCase()}
            </p>
            <h1 className="nx-display mt-4 max-w-2xl text-[clamp(2rem,4vw,3.25rem)] leading-[1.08] text-[#17171f]">{headline}</h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-[#565663]">{intro}</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <a href={signupHref} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white hover:bg-[#274313]">
                Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
              <Link href="/whatsapp-cost-calculator" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#d9d9e2] bg-white/90 px-5 py-3 text-sm font-bold text-[#3f3f49] hover:border-[#b4cb9e]">
                Estimate message costs
              </Link>
            </div>
          </div>
          <figure className="rounded-[24px] border border-[#dfe8d5] bg-[#efe9e0] p-4 shadow-[0_24px_60px_rgba(31,29,73,.10)]">
            <figcaption className="mb-4 text-xs font-semibold uppercase tracking-wide text-[#4c6c52]">Illustrative customer conversation</figcaption>
            <ul className="space-y-2.5">
              {chat.map((m, i) => (
                <li key={i} className={`flex ${m.from === "business" ? "justify-end" : "justify-start"}`}>
                  <p className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-6 shadow-sm ${m.from === "business" ? "rounded-br-md bg-[#d9fdd3] text-[#17171f]" : "rounded-bl-md bg-white text-[#17171f]"}`}>
                    <span className="sr-only">{m.from === "business" ? "Business: " : "Customer: "}</span>{m.text}
                  </p>
                </li>
              ))}
            </ul>
          </figure>
        </div>
      </section>

      <IndustryJourney slug={industry.slug} name={industry.name} />

      <section aria-labelledby="use-cases" className="bg-white px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-7xl">
          <h2 id="use-cases" className="nx-display text-3xl text-[#17171f]">What it does for you</h2>
          <div className="mt-8">
            {useCases.map((u,index) => (
              <div key={u.title} className={`${experience.split} ${experience.storyRow}`}>
                <div className={experience.storyCopy}><span>USE CASE {String(index+1).padStart(2,"0")}</span><h3>{u.title}</h3><p>{u.text}</p><Link href={u.href}>{u.link}<ArrowRight size={16} aria-hidden="true"/></Link></div>
                <FeatureDemo compact slug={u.href.includes("campaign")?"campaigns":u.href.includes("analytics")?"analytics":u.href.includes("appointment")?"appointments":u.href.includes("integrations")?"commerce":u.href.includes("workflow")?"workflows":"inbox"}/>
              </div>
            ))}
          </div>
        </div>
      </section>

      {templates.length > 0 && (
        <section aria-labelledby="templates" className="border-y border-[#e4e4eb] bg-[#f7f7fa] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="mx-auto max-w-7xl">
            <h2 id="templates" className="nx-display text-3xl text-[#17171f]">Message templates ready to send to Meta</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#565663]">These come with your account. Edit the words, then submit them for approval in a couple of clicks.</p>
            <ul className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {templates.map((t) => (
                <li key={t.id} className="flex flex-col rounded-2xl border border-[#e4e4eb] bg-white p-5">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#17171f]">{t.title}</span>
                    <span className="rounded-full bg-[#eef3e6] px-2 py-0.5 text-[11px] font-semibold text-[#34571b]">{t.category === "MARKETING" ? "Marketing" : "Utility"}</span>
                    {t.language !== "en_US" && <span className="rounded-full bg-[#f2f2f6] px-2 py-0.5 text-[11px] font-semibold text-[#565663]">{STARTER_LANGUAGES[t.language]}</span>}
                  </p>
                  <p className="mt-3 flex-1 rounded-xl bg-[#f6faef] p-3 text-sm leading-6 text-[#3f3f49]">{preview(t.body, t.samples)}</p>
                  {t.quickReplies?.length ? (
                    <p className="mt-2 flex flex-wrap gap-1.5">{t.quickReplies.map((q) => <span key={q} className="rounded-lg border border-[#dfe8d5] px-2 py-0.5 text-xs text-[#34571b]">{q}</span>)}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section aria-labelledby="reminders" className="bg-white px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-2">
          <div>
            <h2 id="reminders" className="nx-display text-3xl text-[#17171f]">Reminders that fit</h2>
            <p className="mt-2 text-sm leading-6 text-[#565663]">Pick a recipe, choose an approved template, and reminders send on time — inside your quiet hours, with a daily limit per customer, and never to anyone who opted out.</p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {reminders.map((r) => <li key={r} className="flex items-center gap-1.5 rounded-full bg-[#f2f2f6] px-3 py-1.5 text-sm font-medium text-[#3f3f49]"><Bell aria-hidden="true" className="h-3.5 w-3.5 text-[#34571b]" />{r}</li>)}
            </ul>
          </div>
          <div>
            <h2 className="nx-display text-3xl text-[#17171f]">Questions</h2>
            <dl className="mt-5 space-y-4">
              {questions.map((q) => (
                <div key={q.q}>
                  <dt className="font-bold text-[#17171f]">{q.q}</dt>
                  <dd className="mt-1 text-sm leading-6 text-[#565663]">{q.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section aria-labelledby="more-industries" className="border-t border-[#e4e4eb] bg-[#fbfcf8] px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 id="more-industries" className="text-base font-bold text-[#17171f]">Other industries</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {others.map((o) => (
              <li key={o.slug}><Link href={`/industries/${o.slug}`} className="inline-flex rounded-full border border-[#dfe8d5] bg-white px-3.5 py-2 text-sm font-semibold text-[#2e4a1b] hover:border-[#b4cb9e]">{o.name}</Link></li>
            ))}
          </ul>
        </div>
      </section>
    </MarketingPageShell>
  );
}
