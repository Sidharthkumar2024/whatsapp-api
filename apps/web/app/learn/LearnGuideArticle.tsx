"use client";

import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronDown, HelpCircle, List, Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { PublicBrandLockup } from "../../src/components/marketing/PublicBrandLockup";
import { PortalAppearance, usePortalAppearance } from "../../src/components/PortalAppearance";
import { platformAppHref } from "../../src/lib/platformOrigins";
import { LEARN_CATEGORIES, LEARN_GUIDES, type Guide } from "./guides";
import { LessonFilm } from "./LessonFilms";
import { LESSON_VIDEOS } from "./lessonVideos";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-live)]";

export function LearnGuideArticle({ guide }: { guide: Guide }) {
  const { dark } = usePortalAppearance();
  const details = guide.details;
  const category = LEARN_CATEGORIES.find((item) => item.guideIds.some((id) => id === guide.id));
  const film = LESSON_VIDEOS.find((item) => item.guideId === guide.id);
  const related = (details?.relatedGuideIds ?? []).flatMap((id) => {
    const match = LEARN_GUIDES.find((item) => item.id === id);
    return match ? [match] : [];
  });
  const sections = [
    { id: "guide-goal", label: "Your goal" },
    ...(details?.availability ? [{ id: "availability", label: "Current availability" }] : []),
    ...(details?.prerequisites?.length ? [{ id: "before-you-start", label: "Before you start" }] : []),
    ...guide.steps.map((_, index) => ({ id: `step-${index + 1}`, label: `Step ${index + 1}`, title: details?.stepTitles?.[index] })),
    ...(details?.checks?.length ? [{ id: "check-your-result", label: "Check your result" }] : []),
    ...(details?.troubleshooting?.length ? [{ id: "troubleshooting", label: "Troubleshooting" }] : []),
    ...(related.length ? [{ id: "related-guides", label: "Next guides" }] : []),
  ];
  const contents = <ol className="mt-3 grid gap-1">
    {sections.map((section) => <li key={section.id}><a href={`#${section.id}`} aria-label={section.label} className={`block rounded-lg px-3 py-2 text-sm text-[var(--nx-muted)] hover:bg-[var(--nx-live-soft)] hover:text-[var(--nx-text)] ${focus}`}>
      <span className="font-medium">{section.label}</span>{"title" in section && section.title && <span className="mt-0.5 block text-xs leading-5">{section.title}</span>}
    </a></li>)}
  </ol>;

  return (
    <div data-portal-appearance={dark ? "dark" : "light"} className="min-h-screen bg-[var(--nx-surface-raised)] text-[var(--nx-text)]">
      <a href="#guide-article" className={`sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[var(--nx-surface)] focus:p-3 ${focus}`}>Skip to guide</a>
      <header className="sticky top-0 z-30 border-b border-[var(--nx-border)] bg-[var(--nx-surface)]">
        <div className="mx-auto flex min-h-16 max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link href="/learn" aria-label="Nexadly Learn home" className={`rounded-xl ${focus}`}><PublicBrandLockup dark={dark} /></Link>
          <div className="flex items-center gap-2">
            <Link href="/learn/search" className="nx-workspace-button min-h-10 px-3"><Search size={16} aria-hidden="true" /><span className="hidden sm:inline">Search guides</span><span className="sm:hidden">Search</span></Link>
            <PortalAppearance />
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1600px] items-start gap-6 px-4 py-6 sm:px-8 lg:grid-cols-[13rem_minmax(0,1fr)] 2xl:grid-cols-[14rem_minmax(0,1fr)_14rem]">
        <aside className="hidden max-h-[calc(100dvh-7rem)] overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 lg:sticky lg:top-24 lg:block">
          <nav aria-label="Learn topics" className="grid gap-1">
            <Link href="/learn" className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold hover:bg-[var(--nx-live-soft)] ${focus}`}><BookOpen size={16} aria-hidden="true" />Learn home</Link>
            {LEARN_CATEGORIES.map((topic) => <details key={topic.id} open={topic.id === category?.id} className="group">
              <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-[var(--nx-live-soft)] [&::-webkit-details-marker]:hidden ${focus}`}>{topic.title}<ChevronDown size={14} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary>
              <ul className="grid gap-1 pb-2 ps-3">
                {LEARN_GUIDES.filter((item) => topic.guideIds.some((id) => id === item.id)).map((item) => <li key={item.id}><Link href={`/learn/guide/${item.id}`} aria-current={guide.id === item.id ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-xs leading-5 ${guide.id === item.id ? "bg-[var(--nx-live-soft)] font-semibold text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)]"} ${focus}`}>{item.title}</Link></li>)}
              </ul>
            </details>)}
          </nav>
        </aside>

        <article id="guide-article" tabIndex={-1} className="min-w-0 scroll-mt-28 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 outline-none sm:p-8">
          <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]"><Link href="/learn" className={`hover:underline ${focus}`}>Learn</Link><span aria-hidden="true">/</span><Link href={`/learn#${guide.id}`} className={`hover:underline ${focus}`}>{category?.title ?? "Guides"}</Link><span aria-hidden="true">/</span><span aria-current="page">{guide.title}</span></nav>
          <div className="mb-4 flex flex-wrap gap-2 text-xs font-medium"><span className="rounded-full bg-[var(--nx-live-soft)] px-3 py-1.5 capitalize text-[var(--ag-green-strong)]">{guide.level ?? "beginner"}</span><span className="rounded-full bg-[var(--nx-surface-raised)] px-3 py-1.5 text-[var(--nx-muted)]">{guide.steps.length} steps</span>{guide.tutorial && <span className="rounded-full bg-[var(--nx-surface-raised)] px-3 py-1.5 text-[var(--nx-muted)]">Walkthrough</span>}</div>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-[var(--nx-text)] sm:text-4xl">{guide.title}</h1>
          <p className="mt-4 text-base leading-7 text-[var(--nx-muted)]">{guide.summary}</p>
          {film && <LessonFilm film={film} />}
          <details className="mt-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] 2xl:hidden">
            <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold hover:bg-[var(--nx-live-soft)] [&::-webkit-details-marker]:hidden ${focus}`}><List size={17} aria-hidden="true" />On this page<ChevronDown size={16} aria-hidden="true" className="ms-auto" /></summary>
            <nav aria-label="On this page" className="border-t border-[var(--nx-border)] px-4 pb-3">{contents}</nav>
          </details>

          <section id="guide-goal" className="mt-7 scroll-mt-32 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] p-5">
            <h2 className="flex items-center gap-2 font-semibold text-[var(--nx-text)]"><CheckCircle2 size={18} aria-hidden="true" className="text-[var(--ag-green-strong)]" />Your goal</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--nx-text)]">{details?.goal ?? guide.summary}</p>
          </section>
          {details?.availability && <section id="availability" className="mt-5 scroll-mt-32 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-warning-soft)] p-5" aria-label="Feature availability">
            <h2 className="font-semibold text-[var(--nx-text)]">{details.availability.title}</h2><p className="mt-2 text-sm leading-6 text-[var(--nx-text)]">{details.availability.description}</p>
          </section>}
          {details?.prerequisites && details.prerequisites.length > 0 && <section id="before-you-start" className="mt-7 scroll-mt-32 border-b border-[var(--nx-border)] pb-7">
            <h2 className="text-xl font-semibold">Before you start</h2>
            <ul className="mt-3 list-disc space-y-2 ps-5 text-sm leading-6 text-[var(--nx-muted)]">{details.prerequisites.map((item) => <li key={item}>{item}</li>)}</ul>
            {details.roles && details.roles.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]"><ShieldCheck size={16} aria-hidden="true" /><span>Who this guide is for</span>{details.roles.map((role) => <span key={role} className="rounded-full border border-[var(--nx-border)] px-2.5 py-1.5 text-[var(--nx-text)]">{role}</span>)}</div>}
          </section>}

          <ol aria-label="Guide steps" className="mt-7 space-y-5">
            {guide.steps.map((step, index) => <li key={`${guide.id}-${index}`} id={`step-${index + 1}`} className="scroll-mt-32 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-5 sm:p-6">
              <h2 className="text-sm font-semibold text-[var(--ag-green-strong)]">Step {index + 1}</h2>
              {details?.stepTitles?.[index] && <h3 className="mt-2 text-lg font-semibold text-[var(--nx-text)]">{details.stepTitles[index]}</h3>}
              <p className="mt-3 text-sm leading-7 text-[var(--nx-text)] sm:text-base">{step}</p>
              {details?.visuals?.filter((visual) => visual.afterStep === index + 1).map((visual) => <figure key={visual.src} className="mt-5 overflow-hidden rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]">
                <img src={visual.src} width={visual.width} height={visual.height} alt={visual.alt} loading="lazy" className="h-auto w-full" />
                <figcaption className="border-t border-[var(--nx-border)] px-4 py-3 text-xs leading-5 text-[var(--nx-muted)]">{visual.caption}</figcaption>
              </figure>)}
            </li>)}
          </ol>
          <div className="mt-6 flex flex-wrap gap-2" aria-label="Workspace shortcuts">
            {guide.links.map(({ href, label }, index) => <Link key={href} href={platformAppHref(href)} className={`nx-workspace-button min-h-10 px-4 ${index === 0 ? "nx-workspace-button-primary" : ""}`}>{label}<ArrowRight size={16} aria-hidden="true" /></Link>)}
          </div>

          {details?.checks && details.checks.length > 0 && <section id="check-your-result" className="mt-8 scroll-mt-32 rounded-xl border border-[var(--nx-border)] p-5">
            <h2 className="text-xl font-semibold">Check your result</h2><ul className="mt-4 space-y-3">{details.checks.map((item) => <li key={item} className="flex gap-3 text-sm leading-6"><CheckCircle2 size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--ag-green-strong)]" /><span>{item}</span></li>)}</ul>
          </section>}
          {details?.troubleshooting && details.troubleshooting.length > 0 && <section id="troubleshooting" className="mt-8 scroll-mt-32">
            <h2 className="text-xl font-semibold">Troubleshooting</h2><div className="mt-4 grid gap-3">{details.troubleshooting.map((item) => <details key={item.issue} className="group rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4"><summary className={`flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden ${focus}`}>{item.issue}<ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary><p className="mt-3 text-sm leading-7 text-[var(--nx-muted)]">{item.resolution}</p></details>)}</div>
          </section>}
          {related.length > 0 && <section id="related-guides" className="mt-8 scroll-mt-32 border-t border-[var(--nx-border)] pt-7">
            <h2 className="text-xl font-semibold">Next guides</h2><div className="mt-4 grid gap-3 sm:grid-cols-2">{related.map((item) => <Link key={item.id} href={`/learn/guide/${item.id}`} className={`flex items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] p-4 text-sm font-medium hover:bg-[var(--nx-live-soft)] ${focus}`}>{item.title}<ArrowRight size={16} aria-hidden="true" className="shrink-0" /></Link>)}</div>
          </section>}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-6"><Link href="/learn" className="nx-workspace-button min-h-10 px-4"><ArrowLeft size={16} aria-hidden="true" />All guides</Link><Link href={platformAppHref("/dashboard/support")} className="nx-workspace-button min-h-10 px-4"><HelpCircle size={16} aria-hidden="true" />Get help with this guide</Link></footer>
        </article>

        <nav aria-label="On this page" className="hidden max-h-[calc(100dvh-7rem)] overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 2xl:sticky 2xl:top-24 2xl:block"><h2 className="flex items-center gap-2 text-sm font-semibold"><List size={16} aria-hidden="true" />On this page</h2>{contents}</nav>
      </main>
    </div>
  );
}
