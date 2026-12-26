"use client";

// CRM home: what needs attention today, and where the money is.
import { useEffect, useState } from "react";
import Link from "next/link";
import { CrmShell } from "../../src/components/crm/CrmShell";
import { inr, shortDate } from "../../src/components/pipeline/types";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface Card { id: string; title: string; value: number | null; updatedAt: string; expectedCloseAt: string | null; contact: { name: string }; assignee: { name: string } | null; stage: { name: string; color: string } | null }
interface Overview {
  scope: "all" | "team" | "own"; open: { count: number; value: number }; won: { count: number; value: number }; lost: number;
  quotes: { count: number; valuePaise: number }; overdueFollowUps: number; openTasks: number;
  stages: Array<{ id: string; name: string; color: string; count: number; value: number }>;
  owners: Array<{ id: string | null; name: string | null; count: number; value: number }>;
  waiting: Card[]; late: Card[];
}

const deals = (count: number) => `${count} deal${count === 1 ? "" : "s"}`;

/** One row per name, drawn against the largest value. */
function Bars({ rows }: { rows: Array<{ key: string; label: string; color?: string; count: number; value: number }> }) {
  const top = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="mt-3 grid gap-3">
      {rows.map((row) => (
        <li key={row.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words text-[var(--nx-text)]">{row.label}</span><span className="shrink-0 tabular-nums text-[var(--nx-muted)]">{deals(row.count)} · {inr(row.value)}</span></div>
          <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--nx-surface-raised)]"><div className="h-full rounded-full" style={{ width: `${Math.max(2, (row.value / top) * 100)}%`, background: row.color ?? "var(--nx-brand, #4f46e5)" }} /></div>
        </li>
      ))}
    </ul>
  );
}

function DealList({ rows, detail, empty }: { rows: Card[]; detail: (row: Card) => string; empty: string }) {
  if (rows.length === 0) return <p className="mt-2 text-sm text-[var(--nx-muted)]">{empty}</p>;
  return (
    <ul className="mt-2 divide-y divide-[var(--nx-border)]">
      {rows.map((row) => (
        <li key={row.id}><Link href={`/deals/${row.id}`} className="flex min-h-14 items-center justify-between gap-3 py-2 text-sm">
          <span className="min-w-0"><span className="block break-words font-medium text-[var(--nx-text)]">{row.title}</span><span className="block break-words text-xs text-[var(--nx-muted)]">{row.contact.name}{row.assignee ? ` · ${row.assignee.name}` : " · No owner"} · {detail(row)}</span></span>
          <span className="shrink-0 tabular-nums text-[var(--nx-text)]">{inr(row.value)}</span>
        </Link></li>
      ))}
    </ul>
  );
}

export default function CrmHomePage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn) return;
    api.get<Overview>("/api/v1/crm/overview").then(setData).catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load the CRM."));
  }, [signedIn]);

  if (loading || !user) return <PortalLoading />;
  const agent = user.role === "AGENT";
  const card = "nx-surface min-w-0 p-4";
  const heading = "text-sm font-semibold text-[var(--nx-text)]";
  const tiles = data ? [
    { label: "Open deals", value: inr(data.open.value), note: deals(data.open.count), href: "/pipelines" },
    { label: "Won this month", value: inr(data.won.value), note: `${deals(data.won.count)}, ${data.lost} lost`, href: "/pipelines" },
    { label: "Quotations waiting", value: inr(Math.round(data.quotes.valuePaise / 100)), note: `${data.quotes.count} with customers`, href: "/quotations" },
    { label: "Overdue follow-ups", value: String(data.overdueFollowUps), note: data.overdueFollowUps ? "Do these first" : "Nothing is late", href: agent ? "/agent/tasks" : "/follow-ups" },
    { label: "Open team tasks", value: String(data.openTasks), note: "Not finished yet", href: agent ? "/agent/tasks" : "/agent-tasks" },
  ] : [];
  return (
    <CrmShell user={user} features={features} signOut={signOut}>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">CRM home</h1>
        {data && <p className="mt-1 text-sm text-[var(--nx-muted)]">{data.scope === "all" ? "Everyone's deals and work." : data.scope === "team" ? "Your deals and your team's." : "Your deals and work."}</p>}
      </div>
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!data ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading…</p> : (
        <div className="grid gap-5">
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {tiles.map((tile) => (
              <li key={tile.label} className="min-w-0 max-lg:last:col-span-2"><Link href={tile.href} className="nx-surface block h-full min-w-0 p-4 hover:bg-[var(--nx-surface-raised)]">
                <span className="block text-xs text-[var(--nx-muted)]">{tile.label}</span>
                <span className="mt-1 block break-words text-xl font-semibold tabular-nums text-[var(--nx-text)]">{tile.value}</span>
                <span className="mt-1 block text-xs text-[var(--nx-muted)]">{tile.note}</span>
              </Link></li>
            ))}
          </ul>
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <section aria-labelledby="crm-waiting" className={card}><h2 id="crm-waiting" className={heading}>No activity for a week</h2><DealList rows={data.waiting} detail={(row) => `last change ${shortDate(row.updatedAt)}`} empty="Every open deal moved this week." /></section>
            <section aria-labelledby="crm-late" className={card}><h2 id="crm-late" className={heading}>Past the expected close date</h2><DealList rows={data.late} detail={(row) => `expected ${shortDate(row.expectedCloseAt)}`} empty="No open deal is past its date." /></section>
            <section aria-labelledby="crm-stages" className={card}><h2 id="crm-stages" className={heading}>Open deals by stage</h2>{data.stages.length ? <Bars rows={data.stages.map((row) => ({ ...row, key: row.id, label: row.name }))} /> : <p className="mt-2 text-sm text-[var(--nx-muted)]">No open deals yet. <Link href="/pipelines" className="underline underline-offset-2">Add the first one</Link>.</p>}</section>
            {data.owners.length > 0 && <section aria-labelledby="crm-owners" className={card}><h2 id="crm-owners" className={heading}>By person: open, and won this month</h2><Bars rows={data.owners.map((row) => ({ ...row, key: row.id ?? "none", label: row.id ? row.name ?? "Former member" : "No owner" }))} /></section>}
          </div>
        </div>
      )}
    </CrmShell>
  );
}
