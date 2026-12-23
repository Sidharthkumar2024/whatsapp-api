"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, Phone } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { FEATURE_DISCOVERY, featureDiscoveryStatus, featurePreviewHref } from "../lib/featureDiscovery";
import { DashboardShell } from "./DashboardShell";
import { PartnerShell } from "./PartnerShell";
import { FeatureStatusBadge } from "./FeatureStatusBadge";

/** Static product information. No provider SDK, API request or connect action. */
export function FeaturePreviewWorkspace({ slug }: { slug?: string }) {
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  if (loading || !user) return <div className="p-6 text-sm text-slate-500">Loading feature preview…</div>;
  const items = slug ? FEATURE_DISCOVERY.filter((item) => item.slug === slug) : FEATURE_DISCOVERY;
  const Shell = user.role === "WHITE_LABEL_ADMIN" ? PartnerShell : DashboardShell;
  return <Shell user={user} features={features} products={products} signOut={signOut}>
    <div data-feature-preview className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      {slug && <Link href={featurePreviewHref()} className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-[var(--nx-muted)]"><ArrowLeft aria-hidden="true" className="size-4" />All feature previews</Link>}
      <header className="space-y-3">
        <p className="flex items-center gap-2 text-sm font-medium text-[var(--nx-muted)]"><Eye aria-hidden="true" className="size-4" />Feature preview</p>
        <h1 className="text-balance text-3xl font-semibold text-[var(--nx-text)]">{items.length === 1 ? items[0].title : "What’s next for your workspace"}</h1>
        <p className="max-w-2xl text-pretty text-sm leading-6 text-[var(--nx-muted)]">Explore Beta and upcoming tools. A preview does not activate a feature, change your plan or grant provider access.</p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item) => <article key={item.slug} className="flex flex-col rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--nx-text)]">{item.slug === "calling" && <Phone aria-hidden="true" className="size-5" />}{item.title}</h2><FeatureStatusBadge status={featureDiscoveryStatus(item.slug) ?? item.status} /></div>
          <p className="mt-4 text-pretty text-sm leading-6 text-[var(--nx-muted)]">{item.summary}</p>
          <ul className="mt-4 list-disc space-y-2 ps-5 text-sm leading-6 text-[var(--nx-muted)]">{item.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>
          {!slug && <Link href={featurePreviewHref(item.slug)} className="mt-5 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-[var(--nx-text)]">View scope<ArrowRight aria-hidden="true" className="size-4" /></Link>}
        </article>)}
      </div>
      <p className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm leading-6 text-[var(--nx-muted)]">Existing connections, saved records and workspace permissions keep their current access rules. Beta availability must be checked for your account; no release date is promised for upcoming tools.</p>
    </div>
  </Shell>;
}
