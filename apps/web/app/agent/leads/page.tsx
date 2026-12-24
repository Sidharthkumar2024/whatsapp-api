"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { IndianRupee, Search, Target, Trophy } from "lucide-react";
import { AgentShell } from "../../../src/components/AgentShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { ApiClientError } from "../../../src/lib/api";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";
import { platformActorUiKey } from "../../../src/lib/platformNavigation";

type LeadStatus =
  | "NEW"
  | "QUALIFIED"
  | "NEGOTIATION"
  | "PROPOSAL_SENT"
  | "NEGOTIATION_FAILED"
  | "CLOSED_WON"
  | "CLOSED_LOST";

interface Lead {
  id: string;
  title: string;
  description: string | null;
  status: LeadStatus;
  value: number | null;
  probability: number | null;
  updatedAt: string;
  contact: { name: string; phoneNumber: string };
}

const STATUSES: LeadStatus[] = [
  "NEW",
  "QUALIFIED",
  "NEGOTIATION",
  "PROPOSAL_SENT",
  "NEGOTIATION_FAILED",
  "CLOSED_WON",
  "CLOSED_LOST",
];

const STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: "New",
  QUALIFIED: "Qualified",
  NEGOTIATION: "Negotiation",
  PROPOSAL_SENT: "Proposal sent",
  NEGOTIATION_FAILED: "Negotiation failed",
  CLOSED_WON: "Won",
  CLOSED_LOST: "Lost",
};

const STATUS_TONE: Record<LeadStatus, string> = {
  NEW: "bg-sky-50 text-sky-700",
  QUALIFIED: "bg-violet-50 text-violet-700",
  NEGOTIATION: "bg-amber-50 text-amber-700",
  PROPOSAL_SENT: "bg-cyan-50 text-cyan-800",
  NEGOTIATION_FAILED: "bg-orange-50 text-orange-700",
  CLOSED_WON: "bg-emerald-50 text-emerald-700",
  CLOSED_LOST: "bg-slate-100 text-slate-600",
};

function currency(value: number | null): string {
  if (value === null) return "No value";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

export default function AgentLeadsPage() {
  const auth = useAuth({ required: true, roles: ["AGENT"] });
  if (auth.loading || !auth.user) return <PortalLoading />;
  return <AgentLeadsWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} user={auth.user} signOut={auth.signOut} />;
}

function AgentLeadsWorkspace({ user, signOut }: { user: NonNullable<ReturnType<typeof useAuth>["user"]>; signOut: () => void }) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [board, setBoard] = useState<Partial<Record<LeadStatus, Lead[]>>>({});
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const statusPending = useRef(false);
  const [readState, setReadState] = useState<"loading" | "loaded" | "error">("loading");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setReadState("loading"); setError(null);
    void api.get<Record<LeadStatus, Lead[]>>("/api/v1/leads", { signal: controller.signal }).then(data => {
      if (controller.signal.aborted || !isCurrent()) return;
      if (!data || typeof data !== "object" || Array.isArray(data) || Object.values(data).some(rows => !Array.isArray(rows))) throw new Error("Invalid lead response");
      setBoard(data); setReadState("loaded");
    }).catch(error => {
      if (controller.signal.aborted || !isCurrent()) return;
      setError(error instanceof ApiClientError ? error.message : "Unable to load your leads."); setReadState("error");
    });
    return () => controller.abort();
  }, [api, isCurrent, revision]);

  const allLeads = useMemo(
    () => STATUSES.flatMap((status) => board[status] ?? []),
    [board],
  );
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return board;
    const next: Partial<Record<LeadStatus, Lead[]>> = {};
    for (const status of STATUSES) {
      next[status] = (board[status] ?? []).filter((lead) =>
        [lead.title, lead.contact.name, lead.contact.phoneNumber]
          .join(" ")
          .toLowerCase()
          .includes(query),
      );
    }
    return next;
  }, [board, search]);

  const pipelineValue = allLeads.reduce((sum, lead) => sum + (lead.value ?? 0), 0);
  const wonCount = board.CLOSED_WON?.length ?? 0;

  async function changeStatus(lead: Lead, status: LeadStatus) {
    if (lead.status === status || statusPending.current || readState !== "loaded" || !isCurrent()) return;
    statusPending.current = true;
    setBusyId(lead.id);
    setError(null);
    const previous = board;
    setBoard((current) => {
      const next = { ...current };
      next[lead.status] = (next[lead.status] ?? []).filter((row) => row.id !== lead.id);
      next[status] = [{ ...lead, status }, ...(next[status] ?? [])];
      return next;
    });
    try {
      await api.patch(`/api/v1/leads/${lead.id}`, { status });
    } catch (error) {
      if (!isCurrent()) return;
      setBoard(previous);
      setError(error instanceof ApiClientError ? error.message : "Unable to move the lead.");
    } finally {
      statusPending.current = false;
      if (isCurrent()) setBusyId(null);
    }
  }

  if (invalidated) return <p role="status" className="p-6">The browser account changed. Reopen My leads to continue.</p>;

  return (
    <AgentShell user={user} signOut={signOut}>
      <header className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--ag-green-strong)]">Personal pipeline</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-950">My leads</h1>
          <p className="mt-1 text-sm text-slate-500">Only leads assigned to you are visible here.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2"><button type="button" disabled={readState === "loading" || busyId !== null} onClick={() => setRevision(value => value + 1)} className="nx-workspace-button min-h-10">{readState === "loading" ? "Refreshing…" : "Refresh leads"}</button><label className="relative block flex-1 sm:w-72">
          <span className="sr-only">Search leads</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search leads…"
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
          />
        </label></div>
      </header>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Metric icon={Target} label="Assigned leads" value={readState === "loaded" ? allLeads.length : "—"} />
        <Metric icon={IndianRupee} label="Pipeline value" value={readState === "loaded" ? currency(pipelineValue) : "—"} compact />
        <Metric icon={Trophy} label="Won" value={readState === "loaded" ? wonCount : "—"} />
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]">
          <p>{error}</p>{readState === "error" && <button type="button" onClick={() => setRevision(value => value + 1)} className="nx-workspace-button min-h-10">Retry leads</button>}
        </div>
      )}

      {readState === "loading" && <p role="status" className="py-8 text-center text-sm text-[var(--nx-muted)]">Loading your leads…</p>}
      {readState === "error" && <p className="py-8 text-center text-sm text-[var(--nx-muted)]">Lead details are unavailable. Retry to check your pipeline.</p>}
      <div className="grid gap-4 xl:grid-cols-4">
        {readState === "loaded" && STATUSES.map((status) => {
          const leads = filtered[status] ?? [];
          return (
            <section key={status} className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
              <header className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--nx-text)]">{STATUS_LABEL[status]}</h2>
                <span className="rounded-full bg-[var(--nx-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--nx-muted)]">{leads.length}</span>
              </header>
              <div className="space-y-3">
                {leads.map((lead) => (
                  <article key={lead.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-950">{lead.title}</h3>
                        <p className="truncate text-xs text-slate-500">{lead.contact.name}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_TONE[status]}`}>
                        {STATUS_LABEL[status]}
                      </span>
                    </div>
                    {lead.description && <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{lead.description}</p>}
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                      <span className="text-xs font-semibold text-slate-700">{currency(lead.value)}</span>
                      {lead.probability !== null && <span className="text-[10px] text-slate-400">{Math.round(lead.probability * 100)}% chance</span>}
                    </div>
                    <label className="mt-3 block">
                      <span className="sr-only">Move {lead.title}</span>
                      <select
                        value={lead.status}
                        disabled={busyId !== null}
                        onChange={(event) => void changeStatus(lead, event.target.value as LeadStatus)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-primary-500 disabled:opacity-50"
                      >
                        {STATUSES.map((option) => <option key={option} value={option}>Move to {STATUS_LABEL[option]}</option>)}
                      </select>
                    </label>
                  </article>
                ))}
                {leads.length === 0 && <div className="rounded-lg border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-6 text-center text-xs text-[var(--nx-muted)]">No leads</div>}
              </div>
            </section>
          );
        })}
      </div>
    </AgentShell>
  );
}

function Metric({ icon: Icon, label, value, compact = false }: { icon: typeof Target; label: string; value: string | number; compact?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
        <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
      </div>
      <div className={`mt-2 font-semibold text-slate-950 ${compact ? "text-xl" : "text-2xl"}`}>{value}</div>
    </div>
  );
}
