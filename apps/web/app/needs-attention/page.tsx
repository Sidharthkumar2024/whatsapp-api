"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, RefreshCw } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AgentShell } from "../../src/components/AgentShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

interface Section {
  status: "ready" | "unavailable" | "error";
  count?: number;
  relatedCount?: number;
  note: string;
  href?: string;
  items: Array<{ label: string; detail: string; href: string }>;
}
interface Attention {
  generatedAt: string;
  campaignPeriod: { from: string; through: string };
  unread: Section;
  campaigns: Section;
  subscription: Section;
  numbers: Section;
  connection?: Section;
}
const cards = [
  { key: "connection", title: "Live WhatsApp connection checks", action: "Review WhatsApp numbers" },
  { key: "unread", title: "Unread WhatsApp chats", action: "Open WhatsApp Inbox" },
  { key: "campaigns", title: "Failed campaign attempts", action: "Open Campaigns" },
  { key: "subscription", title: "Software plan expiry", action: "Open Billing" },
  { key: "numbers", title: "WhatsApp numbers requiring action", action: "Review WhatsApp setup" },
] as const;

export default function NeedsAttentionPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Attention; error?: string } | null>(null);
  const scope = user ? `${user.tenantId}:${user.id}:${user.role}` : "";
  const key = `${scope}:${attempt}`;
  const current = result?.key === key ? result : null;
  const busy = !!user && !current;

  useEffect(() => {
    if (!scope) return;
    const request = new AbortController();
    const session = captureBrowserSession();
    void api.get<Attention>("/api/v1/needs-attention", { signal: request.signal })
      .then(data => { if (!request.signal.aborted && browserSessionIsCurrent(session)) setResult({ key, data }); })
      .catch(error => {
        if (!request.signal.aborted && browserSessionIsCurrent(session)) setResult({ key, error: error instanceof ApiClientError ? error.message : "Could not load items requiring attention. Try again." });
      });
    return () => request.abort();
  }, [scope, key]);

  if (loading || !user) return <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading workspace…</p>;
  const Shell = user.role === "AGENT" ? AgentShell : DashboardShell;
  return <Shell user={user} signOut={signOut} features={features}>
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 text-[var(--nx-text)] sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Needs attention</h1><p className="mt-2 max-w-2xl text-sm text-[var(--nx-muted)]">Review saved activity and account warnings available to your role. Each category keeps its own count.</p></div>
        <button type="button" onClick={() => setAttempt(value => value + 1)} disabled={busy} className="nx-workspace-button inline-flex min-h-11 items-center gap-2 px-4 disabled:opacity-60"><RefreshCw aria-hidden="true" className={`size-4 ${busy ? "animate-spin motion-reduce:animate-none" : ""}`} />Refresh</button>
      </header>
      {busy && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking activity and WhatsApp health…</p>}
      {current?.error && <div role="alert" className="nx-surface space-y-3 border border-[var(--nx-danger-border)] p-5"><p>{current.error}</p><button type="button" className="nx-workspace-button min-h-11 px-4" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>}
      {current?.data && <>
        <p className="text-xs text-[var(--nx-muted)]">Updated {new Date(current.data.generatedAt).toLocaleString()}. Campaign attempt period: {new Date(current.data.campaignPeriod.from).toLocaleDateString()} – {new Date(current.data.campaignPeriod.through).toLocaleDateString()}.</p>
        <div className="grid gap-4 md:grid-cols-2" aria-busy={busy}>
          {cards.map(card => {
            const section = current.data![card.key];
            if (!section) return null;
            const ready = section.status === "ready";
            return <section key={card.key} aria-labelledby={`attention-${card.key}`} className="nx-surface min-w-0 space-y-4 rounded-2xl p-5">
              <div className="flex items-start justify-between gap-3"><h2 id={`attention-${card.key}`} className="text-base font-semibold">{card.title}</h2>{ready && (section.count ?? 0) > 0 && <AlertCircle aria-label="Requires review" className="size-5 shrink-0 text-[var(--nx-danger-text)]" />}</div>
              {ready ? <p className="text-3xl font-semibold tabular-nums">{section.count}</p> : <p className="font-medium text-[var(--nx-muted)]">{section.status === "error" ? "Could not load" : "Unavailable for this account"}</p>}
              {ready && section.relatedCount !== undefined && <p className="text-sm text-[var(--nx-muted)]">Across {section.relatedCount} campaigns</p>}
              <p role={section.status === "error" ? "alert" : undefined} className="break-words text-sm leading-6 text-[var(--nx-muted)]">{section.note}</p>
              {section.items.length > 0 && <ul className="space-y-2">{section.items.map((item, index) => <li key={`${item.href}:${index}`}><Link href={item.href} className="block min-h-11 rounded-xl border border-[var(--nx-border)] p-3 hover:bg-[var(--nx-control-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]"><span className="block break-words text-sm font-medium">{item.label}</span><span className="mt-1 block break-words text-xs text-[var(--nx-muted)]">{item.detail}</span></Link></li>)}</ul>}
              {section.href && ready && <Link href={section.href} className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium underline-offset-4 hover:underline">{card.action}<ArrowRight aria-hidden="true" className="size-4 shrink-0" /></Link>}
              {section.status === "error" && <button type="button" className="nx-workspace-button min-h-11 px-4" onClick={() => setAttempt(value => value + 1)}>Retry {card.title}</button>}
            </section>;
          })}
        </div>
      </>}
    </div>
  </Shell>;
}
