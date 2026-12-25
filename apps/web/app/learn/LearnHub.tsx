"use client";

import { ArrowRight, BookOpen, Braces, ChevronDown, ExternalLink, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PublicBrandLockup } from "../../src/components/marketing/PublicBrandLockup";
import { PortalAppearance, usePortalAppearance } from "../../src/components/PortalAppearance";
import { platformAppHref } from "../../src/lib/platformOrigins";
import { LEARN_CATEGORIES, LEARN_GUIDES, LEARN_TOPICS } from "./guides";
import { GUIDE_DETAILS } from "./guideDetails";
import { LessonShelf, filmLength } from "./LessonFilms";
import { LESSON_VIDEOS } from "./lessonVideos";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168562]";
const topicLink = `rounded-lg px-3 py-2 text-sm font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-live-soft)] ${focus}`;
const resources = [
  { id: "api-reference", title: "API reference (sign-in required)", summary: "Authenticated account reference for API routes and example requests.", href: "/api-docs" },
  { id: "api-quickstart", title: "Developer documentation", summary: "Quickstart, API keys and webhook examples.", href: "/docs" },
  { id: "channel-workflows", title: "SMS, email, Instagram and YouTube setup", summary: "Channel-specific campaign and chatbot guides, provider prerequisites and the public API boundary.", href: "/docs#channel-workflows" },
  { id: "incoming-webhook", title: "Incoming webhooks", summary: "Start a flow from an external system and deduplicate repeated requests.", href: "/docs#incoming-webhook" },
  { id: "outgoing-webhooks", title: "Outgoing webhooks", summary: "Verify webhook signatures and review delivery attempts.", href: "/api-docs#outgoing-webhooks" },
];

function GuideCard({ guide }: { guide: (typeof LEARN_GUIDES)[number] }) {
  const details = guide.details ?? GUIDE_DETAILS[guide.id];
  const film = LESSON_VIDEOS.find((item) => item.guideId === guide.id);
  return (
    <details id={guide.id} className="group scroll-mt-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] lg:scroll-mt-24">
      <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-[var(--nx-live-soft)] [&::-webkit-details-marker]:hidden ${focus}`}>
        <span>
          <span className="block font-semibold text-[var(--nx-text)]">{guide.title}</span>
          {details?.availability && <span className="mt-1 inline-block rounded-full bg-[var(--nx-warning-soft)] px-2 py-1 text-xs font-medium text-[var(--nx-warning)]">{details.availability.title.replace(/^Current availability:\s*/i, "")}</span>}
          <span className="mt-1 block text-sm leading-5 text-[var(--nx-muted)]">{guide.summary}</span>
        </span>
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)] transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="border-t border-[var(--nx-border)] px-4 py-4">
        <p className="text-sm leading-6 text-[var(--nx-muted)]">{details?.goal ?? guide.summary}</p>
        <p className="mt-2 text-xs font-medium text-[var(--nx-muted)]">{film ? `${filmLength(film.seconds)} film · ` : ""}{guide.steps.length} steps · {guide.level ?? "beginner"}{details?.roles?.length ? ` · ${details.roles[0]}` : ""}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/learn/guide/${guide.id}`} className="nx-workspace-button nx-workspace-button-primary min-h-10">Open step-by-step guide <ArrowRight aria-hidden="true" className="size-4" /></Link>
          {guide.links.map(({ href, label }) => (
            <Link key={href} href={platformAppHref(href)} className={`nx-workspace-button min-h-11 max-w-full px-3 text-center ${focus}`}>
              {label} <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          ))}
        </div>
      </div>
    </details>
  );
}

export function LearnHub({ searchOnly = false }: { searchOnly?: boolean }) {
  const { dark } = usePortalAppearance();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [category, setCategory] = useState("all");
  const [level, setLevel] = useState("all");
  const [tutorialsOnly, setTutorialsOnly] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtering = searchOnly || terms.length > 0;
  const selectedCategory = LEARN_CATEGORIES.find(({ id }) => id === category);
  const categoryGuides = new Set<string>(selectedCategory?.guideIds);
  const matchingGuides = source === "docs" ? [] : LEARN_GUIDES.filter((guide) =>
    (!selectedCategory || categoryGuides.has(guide.id)) && (level === "all" || level === (guide.level ?? "beginner")) && (!tutorialsOnly || guide.tutorial) &&
    terms.every((word) => `${guide.title} ${guide.summary} ${guide.keywords}`.toLowerCase().includes(word)),
  );
  const includeDocs = source !== "learn" && !tutorialsOnly && level !== "beginner" && (category === "all" || category === "developer-api");
  const matchingDocs = includeDocs ? resources.filter((resource) =>
    terms.every((word) => `${resource.title} ${resource.summary}`.toLowerCase().includes(word)),
  ) : [];

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      field.current?.focus();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const guide = document.getElementById(hash);
    if (guide instanceof HTMLDetailsElement) {
      guide.open = true;
      guide.scrollIntoView({ block: "start" });
    }
  }, []);

  return (
    <div className="min-h-screen bg-[var(--nx-surface-raised)] text-[var(--nx-text)]" data-portal-appearance={dark ? "dark" : "light"}>
      <a href="#learn-main" className={`sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[var(--nx-surface)] focus:p-3 ${focus}`}>Skip to guides</a>
      <header className="z-30 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] lg:sticky lg:top-0">
        <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2 lg:px-8">
          <Link href="/learn" className={`rounded-xl ${focus}`} aria-label="Nexadly Learn home"><PublicBrandLockup dark={dark} /></Link>
          <button type="button" onClick={() => field.current?.focus()} className={`hidden min-h-10 min-w-[12rem] items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 text-sm text-[var(--nx-muted)] md:flex ${focus}`}>
            <Search aria-hidden="true" className="size-4" /> Search guides <kbd className="ms-auto rounded border border-[var(--nx-border)] bg-[var(--nx-surface)] px-1 text-xs">Ctrl / ⌘ K</kbd>
          </button>
          <nav aria-label="Learn resources" className="flex flex-wrap items-center gap-0.5">
            <Link href="/learn" className={topicLink}>Learn</Link>
            <Link href="/api-docs" className={topicLink}>API docs</Link>
            <Link href="/learn/search" className={topicLink} aria-current={searchOnly ? "page" : undefined}>Advanced search</Link>
            <Link href={platformAppHref("/dashboard")} className={`${topicLink} inline-flex items-center gap-1`}>Business account <ExternalLink aria-hidden="true" className="size-3.5" /></Link>
            <PortalAppearance className="ms-1" />
          </nav>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1440px] gap-6 px-4 py-6 lg:grid-cols-[228px_minmax(0,1fr)] lg:px-8">
        <aside className="hidden max-h-[calc(100dvh-7rem)] self-start overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 lg:sticky lg:top-24 lg:block">
          <nav aria-label="Learn topics" className="grid gap-1">
            <Link href="/learn" aria-current={!searchOnly ? "page" : undefined} className={`${topicLink} ${!searchOnly ? "bg-[var(--nx-live-soft)]" : ""}`}>Learn home</Link>
            {LEARN_CATEGORIES.map((topic) => (
              <details key={topic.id} open={topic.id === "getting-started"} className="group">
                <summary className={`${topicLink} flex cursor-pointer list-none items-center justify-between gap-1 [&::-webkit-details-marker]:hidden`}>
                  {topic.title} <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
                </summary>
                <ul className="grid gap-1 px-3 py-1">
                  {LEARN_GUIDES.filter((guide) => topic.guideIds.some((id) => id === guide.id)).map((guide) => <li key={guide.id}><Link href={`/learn#${guide.id}`} onClick={() => {
                    const target = document.getElementById(guide.id);
                    if (target instanceof HTMLDetailsElement) target.open = true;
                  }} className={`block rounded px-2 py-1 text-xs text-[var(--nx-muted)] hover:bg-[var(--nx-live-soft)] ${focus}`}>{guide.title}</Link></li>)}
                </ul>
              </details>
            ))}
          </nav>
        </aside>

        <main id="learn-main" className="min-w-0" tabIndex={-1}>
          <section aria-labelledby="learn-title" className="rounded-3xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-4 py-9 text-center sm:px-8 sm:py-12">
            <h1 id="learn-title" className="nx-display text-3xl font-semibold text-[var(--nx-text)] sm:text-5xl">{searchOnly ? "Search Learn and the API docs" : "Nexadly Learn"}</h1>
            {!searchOnly && <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-[var(--nx-muted)] sm:text-base">Connect WhatsApp, help customers from Inbox, and build workflows for your team.</p>}
            <label className="mx-auto mt-6 flex min-h-10 max-w-2xl items-center gap-2 rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3.5 text-[var(--nx-muted)] focus-within:outline-2 focus-within:outline-[var(--ag-green-strong)]">
              <Search aria-hidden="true" className="size-5 shrink-0" />
              <span className="sr-only">Search guides and API docs</span>
              <input ref={field} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search guides and API docs…" className="w-full min-w-0 bg-transparent py-3 text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)]" />
            </label>
            {!filtering && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Link href="#getting-started" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">Quick start <ArrowRight aria-hidden="true" className="size-4" /></Link>
                <Link href="#films" className="nx-workspace-button min-h-10 px-4">Watch short films</Link>
                <Link href="#advanced-workflows" className="nx-workspace-button min-h-10 px-4">Browse workflows</Link>
              </div>
            )}
          </section>

          {!filtering && <nav aria-label="Product workflow guides" className="mt-4 flex flex-wrap gap-2">
            <Link href="/learn/guide/connected-channels" className="nx-workspace-button min-h-10 px-4">Connected channels &amp; Inbox</Link>
            <Link href="/learn/guide/shopify-commerce" className="nx-workspace-button min-h-10 px-4">Shopify setup</Link>
            <Link href="/learn/guide/comment-to-dm" className="nx-workspace-button min-h-10 px-4">Comment to DM</Link>
          </nav>}

          {filtering ? (
            <section aria-labelledby="learn-results" className="mt-7">
              {searchOnly && (
                <div className="mb-5 flex flex-wrap items-center gap-2">
                  <select aria-label="Source" value={source} onChange={(event) => setSource(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 max-w-full">
                    <option value="all">Learn + Docs</option><option value="learn">Learn</option><option value="docs">API docs</option>
                  </select>
                  <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 max-w-full">
                    <option value="all">All categories</option>{LEARN_CATEGORIES.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                  </select>
                  <select aria-label="Level" value={level} onChange={(event) => setLevel(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 max-w-full">
                    <option value="all">All levels</option><option value="beginner">Beginner</option><option value="advanced">Advanced</option>
                  </select>
                  <label className="inline-flex min-h-10 items-center gap-2 px-2 text-sm font-medium text-[var(--nx-text)]">
                    <input type="checkbox" checked={tutorialsOnly} onChange={(event) => setTutorialsOnly(event.target.checked)} className="size-4 accent-[#126749]" /> Tutorials only
                  </label>
                </div>
              )}
              <h2 id="learn-results" className="text-xl font-semibold">Search results</h2>
              <p role="status" className="mt-1 text-sm text-[var(--nx-muted)]">{matchingGuides.length + matchingDocs.length} results</p>
              <div className="mt-3 grid gap-2">
                {matchingGuides.map((guide) => <GuideCard key={guide.id} guide={guide} />)}
                {matchingDocs.map(({ id, href, title, summary }) => <Link key={id} href={href} className={`flex items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 hover:bg-[var(--nx-live-soft)] ${focus}`}><span><span className="block font-semibold">{title}</span><span className="mt-1 block text-sm text-[var(--nx-muted)]">{summary}</span></span><ArrowRight aria-hidden="true" className="size-4 shrink-0" /></Link>)}
                {!matchingGuides.length && !matchingDocs.length && <p className="nx-card p-4 text-sm text-[var(--nx-muted)]">No guides match this search. Try a feature name or choose another category.</p>}
              </div>
            </section>
          ) : (
            <>
              <LessonShelf />
              <nav aria-label="Browse by topic" className="mt-6 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {LEARN_TOPICS.map((topic) => {
                  const Icon = topic.id === "developer-api" ? Braces : BookOpen;
                  return <Link key={topic.id} href={`#${topic.id}`} className={`flex min-h-14 items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 font-semibold hover:bg-[var(--nx-live-soft)] ${focus}`}><Icon aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />{topic.title}<ArrowRight aria-hidden="true" className="ms-auto size-4 shrink-0" /></Link>;
                })}
              </nav>
              {LEARN_TOPICS.map((topic) => (
                <section key={topic.id} id={topic.id} aria-labelledby={`${topic.id}-heading`} className="mt-8 scroll-mt-6 lg:scroll-mt-28">
                  <h2 id={`${topic.id}-heading`} className="text-xl font-semibold">{topic.title}</h2>
                  <p className="mt-1 text-sm text-[var(--nx-muted)]">{topic.description}</p>
                  <div className="mt-3 grid gap-2">{topic.guides.map((guide) => <GuideCard key={guide.id} guide={guide} />)}</div>
                </section>
              ))}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
