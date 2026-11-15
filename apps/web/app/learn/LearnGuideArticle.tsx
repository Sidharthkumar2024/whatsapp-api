"use client";

import { ArrowLeft, ArrowRight, BookOpen, Search } from "lucide-react";
import Link from "next/link";
import { PortalAppearance, usePortalAppearance } from "../../src/components/PortalAppearance";
import { platformAppHref } from "../../src/lib/platformOrigins";
import type { LEARN_GUIDES } from "./guides";

export function LearnGuideArticle({ guide }: { guide: (typeof LEARN_GUIDES)[number] }) {
  const { dark } = usePortalAppearance();
  return (
    <div data-portal-appearance={dark ? "dark" : "light"} className="min-h-screen bg-[var(--nx-surface-raised)] text-[var(--nx-text)]">
      <header className="sticky top-0 z-30 border-b border-[var(--nx-border)] bg-[var(--nx-surface)]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-8">
          <Link href="/learn" className="nx-workspace-button min-h-11"><ArrowLeft size={16} aria-hidden="true" /><BookOpen size={17} aria-hidden="true" /> Nexa Flow Learn</Link>
          <div className="flex items-center gap-2">
            <Link href="/learn/search" className="nx-workspace-button min-h-11"><Search size={16} aria-hidden="true" /> Search guides</Link>
            <PortalAppearance />
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-[1360px] items-start gap-5 px-4 py-7 sm:px-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
        <article className="min-w-0 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 sm:p-8">
          <p className="mb-3 text-sm font-medium capitalize text-[var(--nx-muted)]">{guide.level ?? "beginner"} · {guide.steps.length} steps</p>
          <h1 className="text-3xl font-semibold sm:text-4xl">{guide.title}</h1>
          <p className="mt-3 text-base leading-7 text-[var(--nx-muted)]">{guide.summary}</p>
          <ol aria-label="Guide steps" className="mt-7 space-y-3">
            {guide.steps.map((step, index) => (
              <li key={step} id={`step-${index + 1}`} className="scroll-mt-24 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 sm:p-5">
                <h2 className="text-sm font-semibold text-[var(--ag-green-strong)]">Step {index + 1}</h2>
                <p className="mt-2 leading-7">{step}</p>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap gap-2">
            {guide.links.map(({ href, label }, index) => (
              <Link key={href} href={platformAppHref(href)} className={`nx-workspace-button min-h-11 ${index === 0 ? "nx-workspace-button-primary" : ""}`}>
                {label} <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </article>
        <nav aria-label="On this page" className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 lg:sticky lg:top-24 lg:order-last">
          <h2 className="font-semibold">On this page</h2>
          <ol className="mt-2 flex flex-wrap gap-2 lg:grid">
            {guide.steps.map((_, index) => <li key={index}><a href={`#step-${index + 1}`} className="nx-workspace-button min-h-10 w-full justify-start">Step {index + 1}</a></li>)}
          </ol>
        </nav>
      </main>
    </div>
  );
}
