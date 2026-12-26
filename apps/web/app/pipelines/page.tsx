"use client";

// Sales pipeline: Board / List / Reports for each pipeline. Drag deals
// between stages (Lost asks why), filter by owner, status, tag or search,
// open a deal for details and its timeline, and edit stages, pipelines and
// deal fields in Pipeline settings. Agents see their own deals.

import { phoneLabel } from "../../src/lib/contactIdentity";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { BarChart3, Columns, List, Plus, Search, Settings } from "lucide-react";
import { CrmShell } from "../../src/components/crm/CrmShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { modalProps } from "../../src/lib/modalProps";
import { DealPanel } from "../../src/components/pipeline/DealPanel";
import { SavedViews } from "../../src/components/pipeline/SavedViews";
import { PipelineSettings } from "../../src/components/pipeline/PipelineSettings";
import { LOST_REASONS, inr, shortDate, type BoardStage, type DealCard, type DealField, type Member, type Pipeline } from "../../src/components/pipeline/types";
import { KpiRow } from "../../src/components/console/KpiCard";
import { pipelineKpis } from "../../src/lib/pipelineKpis";

type View = "board" | "list" | "reports";
const VIEWS = [
  { id: "board", label: "Board", icon: Columns },
  { id: "list", label: "List", icon: List },
  { id: "reports", label: "Reports", icon: BarChart3 },
] as const;
const selectClass = "nx-workspace-field nx-workspace-select min-h-11 max-w-full";
interface Board { pipeline: { id: string; name: string }; stages: BoardStage[]; truncated: boolean }
interface Report {
  days: number; openValue: number; weightedValue: number; wonValue: number; wonCount: number; lostCount: number;
  winRate: number | null; avgDaysToWin: number | null;
  byStage: Array<{ stageId: string; name: string; kind: string; count: number; value: number; avgDaysInStage: number | null }>;
  perAgent: Array<{ assigneeId: string; open: number; won: number; wonValue: number }>;
  lostReasons: Array<{ reason: string; count: number }>;
  agents: Member[];
}

export default function PipelinesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const canManage = user?.role === "BUSINESS_ADMIN" || user?.role === "TEAM_LEAD";
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [pipelineId, setPipelineId] = useState<string>("");
  const [view, setView] = useState<View>("board");
  const [boardResult, setBoard] = useState<Board | null>(null);
  const [reportResult, setReport] = useState<{ pipelineId: string; data: Report } | null>(null);
  const [days, setDays] = useState(90);
  const [reportRevision, setReportRevision] = useState(0);
  const [boardLoading, setBoardLoading] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [fields, setFields] = useState<DealField[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [filters, setFilters] = useState({ search: "", ownerId: "", status: "", tag: "" });
  const [openDeal, setOpenDeal] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [newDealStage, setNewDealStage] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [lostDrop, setLostDrop] = useState<{ dealId: string; stageId: string } | null>(null);
  const [lostReason, setLostReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const viewTabs = useRef<HTMLDivElement>(null);
  const board = boardResult?.pipeline.id === pipelineId ? boardResult : null;
  const report = reportResult?.pipelineId === pipelineId && reportResult.data.days === days ? reportResult.data : null;

  const loadPipelines = useCallback(async (selectId?: string) => {
    try {
      const list = await api.get<Pipeline[]>("/api/v1/pipelines");
      setPipelines(list);
      setPipelineId((cur) => selectId ?? (list.some((p) => p.id === cur) ? cur : list.find((p) => p.isDefault)?.id ?? list[0]?.id ?? ""));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load pipelines.");
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadPipelines();
    api.get<DealField[]>("/api/v1/pipelines/deal-fields").then(setFields).catch(() => setFields([]));
    if (user.role !== "AGENT") {
      api.get<{ members: Member[] }>("/api/v1/teams/members").then((r) => setMembers(r.members)).catch(() => setMembers([]));
    }
  }, [user, loadPipelines]);

  const boardRequest = useRef<AbortController | null>(null);
  const loadBoard = useCallback(async () => {
    if (!pipelineId) return;
    boardRequest.current?.abort();
    const controller = new AbortController();
    boardRequest.current = controller;
    setBoardLoading(true);
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    try {
      const data = await api.get<Board>(`/api/v1/pipelines/${pipelineId}/board?${qs}`, { signal: controller.signal });
      if (!controller.signal.aborted) setBoard(data);
    } catch (e) {
      if (!controller.signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load deals.");
    } finally {
      if (!controller.signal.aborted) setBoardLoading(false);
    }
  }, [pipelineId, filters]);
  useEffect(() => {
    void loadBoard();
    return () => boardRequest.current?.abort();
  }, [loadBoard]);

  useEffect(() => {
    if (view !== "reports" || !pipelineId) return;
    const controller = new AbortController();
    setReportLoading(true);
    void api.get<Report>(`/api/v1/pipelines/${pipelineId}/reports?days=${days}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setReport({ pipelineId, data }); })
      .catch((error) => { if (!controller.signal.aborted) setErr(error instanceof ApiClientError ? error.message : "Unable to load reports."); })
      .finally(() => { if (!controller.signal.aborted) setReportLoading(false); });
    return () => controller.abort();
  }, [view, pipelineId, days, reportRevision]);

  const pipeline = pipelines.find((p) => p.id === pipelineId);
  const allDeals = useMemo(() => board?.stages.flatMap((s) => s.deals) ?? [], [board]);
  const tags = useMemo(() => [...new Set([...allDeals.flatMap((d) => d.dealTags), ...(filters.tag ? [filters.tag] : [])])].sort(), [allDeals, filters.tag]);

  function refreshDealViews() {
    void loadBoard();
    setReportRevision((revision) => revision + 1);
  }

  async function move(dealId: string, stageId: string, reason?: string) {
    const stage = board?.stages.find((s) => s.id === stageId);
    if (stage?.kind === "LOST" && !reason) { setLostDrop({ dealId, stageId }); setLostReason(""); return; }
    setErr(null);
    try {
      await api.post(`/api/v1/deals/${dealId}/move`, { stageId, ...(reason ? { lostReason: reason } : {}) });
      setLostDrop(null);
      refreshDealViews();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to move the deal.");
    }
  }

  function onDrop(e: DragEvent, stageId: string) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragId;
    setDragId(null);
    const deal = allDeals.find((d) => d.id === id);
    if (deal && deal.stageId !== stageId) void move(deal.id, stageId);
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <CrmShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Sales pipeline</h1>
          {pipeline && <p className="mt-1 text-sm text-[var(--nx-muted)]">{pipeline.name}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && pipeline && (
            <button type="button" aria-haspopup="dialog" aria-expanded={showSettings} onClick={() => setShowSettings(true)} className="nx-workspace-button min-h-10 rounded-xl px-3.5">
              <Settings aria-hidden="true" className="h-4 w-4" /> Pipeline settings
            </button>
          )}
          <button type="button" aria-haspopup="dialog" disabled={!pipeline?.stages.some((stage) => stage.kind === "OPEN")} onClick={() => setNewDealStage(pipeline?.stages.find((s) => s.kind === "OPEN")?.id ?? null)} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-3.5">
            <Plus aria-hidden="true" className="h-4 w-4" /> New deal
          </button>
        </div>
      </header>

      {board && view !== "reports" && (() => {
        const k = pipelineKpis(board.stages);
        return (
          <KpiRow label="Pipeline summary" items={[
            { label: "Open pipeline", value: inr(k.openValue), note: "Value of open deals", series: k.openValueByStage },
            { label: "Weighted value", value: inr(k.weightedValue), note: "Open value × stage win %" },
            { label: "Active deals", value: String(k.openDeals), note: "Deals in open stages", series: k.dealsByStage },
            { label: "Won", value: inr(k.wonValue), note: `${k.wonDeals} deal${k.wonDeals === 1 ? "" : "s"} won`, accentLast: true },
            { label: "Win rate", value: k.winRate === null ? "—" : `${k.winRate}%`, note: "Won ÷ closed deals" },
          ]} />
        );
      })()}

      <div className="nx-surface mb-4 flex flex-wrap items-center gap-2 p-2.5 sm:p-3">
        <div ref={viewTabs} role="tablist" aria-label="Pipeline view" className="nx-workspace-tabs"
          onKeyDown={(event) => {
            const index = VIEWS.findIndex(({ id }) => id === view);
            const next = event.key === "ArrowRight" ? (index + 1) % VIEWS.length
              : event.key === "ArrowLeft" ? (index + VIEWS.length - 1) % VIEWS.length
                : event.key === "Home" ? 0 : event.key === "End" ? VIEWS.length - 1 : null;
            if (next === null) return;
            event.preventDefault();
            setView(VIEWS[next].id);
            viewTabs.current?.querySelectorAll("button")[next]?.focus();
          }}>
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button key={id} id={`pipeline-${id}-tab`} role="tab" aria-controls="pipeline-view-content" aria-selected={view === id} tabIndex={view === id ? 0 : -1} type="button" onClick={() => setView(id)}
              className="nx-workspace-tab min-h-8 px-2.5"><Icon aria-hidden="true" size={15} />{label}</button>
          ))}
        </div>
        {pipelines.length > 1 && (
          <select aria-label="Pipeline" value={pipelineId} onChange={(e) => { setBoard(null); setErr(null); setPipelineId(e.target.value); }} className={selectClass}>
            {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {view !== "reports" && (
          <>
            <label className="relative min-w-40 flex-1 sm:max-w-64">
              <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-3 size-4 text-[var(--nx-muted)]" />
              <input type="search" aria-label="Search deals" placeholder="Search deals" value={filters.search} maxLength={80}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} className="nx-workspace-field min-h-10 w-full rounded-xl ps-9" />
            </label>
            {user.role !== "AGENT" && (
              <select aria-label="Owner" value={filters.ownerId} onChange={(e) => setFilters((f) => ({ ...f, ownerId: e.target.value }))} className={selectClass}>
                <option value="">All owners</option><option value="none">No owner</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <select aria-label="Status" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} className={selectClass}>
              <option value="">Any status</option><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option>
            </select>
            {tags.length > 0 && (
              <select aria-label="Tag" value={filters.tag} onChange={(e) => setFilters((f) => ({ ...f, tag: e.target.value }))} className={selectClass}>
                <option value="">Any tag</option>
                {tags.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            )}
          </>
        )}
        {view === "reports" && (
          <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className={selectClass}>
            <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option>
          </select>
        )}
      </div>

      {view !== "reports" && <SavedViews filters={filters} pipelineId={pipelineId} role={user.role} onError={setErr}
        onApply={(next, nextPipeline) => { setFilters(next); if (nextPipeline && nextPipeline !== pipelineId && pipelines.some((p) => p.id === nextPipeline)) { setBoard(null); setPipelineId(nextPipeline); } }} />}

      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      <div id="pipeline-view-content" role="tabpanel" aria-labelledby={`pipeline-${view}-tab`} aria-busy={view === "reports" ? reportLoading : boardLoading} className="min-w-0">
      {view !== "reports" && board?.truncated && <p className="mb-3 text-xs text-amber-800">Showing the 1,000 most recently updated deals. Use the filters to narrow it down.</p>}
      {view !== "reports" && boardLoading && !board && <p role="status" className="nx-surface p-4 text-sm text-[var(--nx-muted)]">Loading deals…</p>}
      {view === "reports" && reportLoading && !report && <p role="status" className="nx-surface p-4 text-sm text-[var(--nx-muted)]">Loading reports…</p>}

      {view === "board" && board && (
        <div aria-label="Deal board" className="flex gap-3 overflow-x-auto pb-4">
          {board.stages.map((s) => (
            <section key={s.id} aria-label={s.name} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, s.id)}
              className="flex min-h-64 w-[17rem] min-w-[15rem] flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
              <div className="border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-3.5 py-3" style={{ borderTop: `3px solid ${s.color}`, backgroundImage: `linear-gradient(180deg, color-mix(in srgb, ${s.color} 14%, transparent), transparent)` }}>
                <h2 className="flex items-center justify-between gap-2 text-sm font-semibold text-[var(--nx-text)]">{s.name}<span className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs font-medium text-[var(--nx-muted)]" aria-label={`${s.count} deals`}>{s.count}</span></h2>
                <p className="mt-1 text-xs text-[var(--nx-muted)]">{inr(s.totalValue)}{s.kind === "OPEN" ? ` · ${s.winPercent}% win probability` : ""}</p>
              </div>
              <ul className="flex-1 space-y-2 p-2">
                {s.deals.map((d) => <DealCardView key={d.id} deal={d} onOpen={() => setOpenDeal(d.id)} onDrag={() => setDragId(d.id)} />)}
                {!s.deals.length && <li className="p-2 text-xs text-[var(--nx-muted)]">No deals in this stage.</li>}
              </ul>
              {s.kind === "OPEN" && (
                <button type="button" aria-label={`Add deal to ${s.name}`} onClick={() => setNewDealStage(s.id)} className="m-2 inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--nx-border-strong)] px-2 text-xs font-semibold nx-action-positive hover:bg-[var(--nx-surface)]"><Plus aria-hidden="true" size={14} /> Add deal</button>
              )}
            </section>
          ))}
        </div>
      )}

      {view === "list" && board && (
        <div className="nx-surface overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm" aria-label="Deal list">
            <thead className="bg-[var(--nx-surface-raised)] text-start text-xs text-[var(--nx-muted)]">
              <tr>{["Deal", "Contact", "Stage", "Value", "Owner", "Expected close", "Tags"].map((heading) => <th scope="col" key={heading} className="px-4 py-3 text-start font-semibold">{heading}</th>)}</tr>
            </thead>
            <tbody>
              {allDeals.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No deals match.</td></tr>}
              {allDeals.map((d) => {
                const st = board.stages.find((s) => s.id === d.stageId);
                const overdue = d.expectedCloseAt && st?.kind === "OPEN" && new Date(d.expectedCloseAt) < new Date();
                return (
                  <tr key={d.id} onClick={() => setOpenDeal(d.id)} className="cursor-pointer border-t border-[var(--nx-border)] hover:bg-[var(--nx-surface-raised)]">
                    <td className="px-4 py-2"><button type="button" onClick={(event) => { event.stopPropagation(); setOpenDeal(d.id); }} className="min-h-9 text-start font-semibold text-[var(--ag-green-strong)] hover:underline">{d.title}</button></td>
                    <td className="px-3 py-2">{d.contact.name}</td>
                    <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: st?.color }} />{st?.name}</span></td>
                    <td className="px-3 py-2">{inr(d.value)}</td>
                    <td className="px-3 py-2">{d.assignee?.name ?? "—"}</td>
                    <td className={`px-3 py-2 ${overdue ? "font-semibold text-red-700" : ""}`}>{shortDate(d.expectedCloseAt) || "—"}</td>
                    <td className="px-3 py-2 text-xs text-slate-600">{d.dealTags.join(", ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {view === "reports" && report && <ReportsView report={report} members={members} stages={pipeline?.stages ?? []} />}
      </div>

      {lostDrop && (
        <div {...modalProps("Why was it lost", () => setLostDrop(null))} className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5">
            <h2 className="font-semibold text-slate-900">Why was it lost?</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {LOST_REASONS.map((r) => <button key={r} type="button" onClick={() => setLostReason(r)} className={`rounded-full border px-2 py-0.5 text-xs ${lostReason === r ? "border-red-500 bg-red-50 text-red-800" : "border-slate-200"}`}>{r}</button>)}
            </div>
            <input autoFocus value={lostReason} maxLength={200} onChange={(e) => setLostReason(e.target.value)} placeholder="Reason" className="mt-3 w-full rounded-xl border border-slate-300 px-2 py-1.5 text-sm" />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setLostDrop(null)} className="nx-workspace-button min-h-10 rounded-xl px-4">Cancel</button>
              <button type="button" disabled={!lostReason.trim()} onClick={() => void move(lostDrop.dealId, lostDrop.stageId, lostReason.trim())} className="rounded-xl bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Mark lost</button>
            </div>
          </div>
        </div>
      )}

      {newDealStage && pipeline && (
        <NewDealDialog stageId={newDealStage} pipeline={pipeline} members={members} canAssign={canManage}
          onClose={() => setNewDealStage(null)} onCreated={(id) => { setNewDealStage(null); refreshDealViews(); setOpenDeal(id); }} />
      )}
      {openDeal && (
        <DealPanel dealId={openDeal} pipelines={pipelines} fields={fields} members={members} canAssign={canManage}
          onClose={() => setOpenDeal(null)} onChanged={refreshDealViews} />
      )}
      {showSettings && pipeline && (
        <PipelineSettings pipeline={pipeline} pipelines={pipelines} fields={fields}
          onClose={() => setShowSettings(false)}
          onSaved={(selectId) => {
            void loadPipelines(selectId);
            api.get<DealField[]>("/api/v1/pipelines/deal-fields").then(setFields).catch(() => undefined);
            refreshDealViews();
            setShowSettings(false);
          }} />
      )}
    </CrmShell>
  );
}

function DealCardView({ deal, onOpen, onDrag }: { deal: DealCard; onOpen: () => void; onDrag: () => void }) {
  const overdue = deal.expectedCloseAt && deal.status !== "CLOSED_WON" && deal.status !== "CLOSED_LOST" && new Date(deal.expectedCloseAt) < new Date();
  return (
    <li draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", deal.id); onDrag(); }}
      className="cursor-grab rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2.5 shadow-sm active:cursor-grabbing">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <p className="text-sm font-semibold text-[var(--nx-text)]">{deal.title}</p>
        <p className="text-xs text-[var(--nx-muted)]">{deal.contact.name}{deal.company ? ` · ${deal.company.name}` : ""}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[var(--nx-muted)]">
          <span className="font-medium text-[var(--nx-text)]">{inr(deal.value)}</span>
          {deal.expectedCloseAt && <span className={overdue ? "font-semibold text-red-700" : ""}>{shortDate(deal.expectedCloseAt)}</span>}
          {deal.assignee && <span>{deal.assignee.name}</span>}
        </p>
        {deal.lostReason && <p className="mt-1 text-xs text-red-700">{deal.lostReason}</p>}
        {deal.dealTags.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-1">{deal.dealTags.map((t) => <span key={t} className="rounded bg-slate-100 px-1.5 text-[10px] text-slate-600">{t}</span>)}</p>
        )}
      </button>
    </li>
  );
}

function NewDealDialog({ stageId, pipeline, members, canAssign, onClose, onCreated }: {
  stageId: string; pipeline: Pipeline; members: Member[]; canAssign: boolean; onClose: () => void; onCreated: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [contacts, setContacts] = useState<Array<{ id: string; name: string; phoneNumber: string }>>([]);
  const [contactId, setContactId] = useState("");
  const [form, setForm] = useState({ title: "", value: "", expectedCloseAt: "", assigneeId: "", stageId, tags: "" });
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      api.get<unknown>(`/api/v1/contacts?limit=10${q ? `&search=${encodeURIComponent(q)}` : ""}`)
        .then((d) => setContacts((Array.isArray(d) ? d : (d as { items?: [] }).items ?? []) as typeof contacts))
        .catch(() => setContacts([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const d = await api.post<{ id: string }>("/api/v1/deals", {
        title: form.title.trim(), contactId, stageId: form.stageId,
        value: form.value ? Number(form.value) : null,
        expectedCloseAt: form.expectedCloseAt || null,
        dealTags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
        ...(canAssign && form.assigneeId ? { assigneeId: form.assigneeId } : {}),
      });
      onCreated(d.id);
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to create the deal.");
    }
  }

  const input = "mt-1 w-full rounded-xl border border-slate-300 px-2 py-1.5 text-sm";
  return (
    <div {...modalProps("New deal", onClose)} className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-xl bg-white p-5">
        <h2 className="font-semibold text-slate-900">New deal</h2>
        {err && <p role="alert" className="rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <label className="block text-xs font-semibold text-slate-600">Title<input required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={input} /></label>
        <label className="block text-xs font-semibold text-slate-600">Contact
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or number" className={input} />
          <select required size={Math.min(5, Math.max(2, contacts.length))} value={contactId} onChange={(e) => setContactId(e.target.value)} className={input}>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.name} · {phoneLabel(c.phoneNumber)}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-semibold text-slate-600">Value (₹)<input type="number" min={0} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className={input} /></label>
          <label className="block text-xs font-semibold text-slate-600">Expected close<input type="date" value={form.expectedCloseAt} onChange={(e) => setForm({ ...form, expectedCloseAt: e.target.value })} className={input} /></label>
          <label className="block text-xs font-semibold text-slate-600">Stage
            <select value={form.stageId} onChange={(e) => setForm({ ...form, stageId: e.target.value })} className="nx-workspace-field nx-workspace-select mt-2 min-h-10 w-full rounded-xl">
              {pipeline.stages.filter((s) => s.kind !== "LOST").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {canAssign && (
            <label className="block text-xs font-semibold text-slate-600">Owner
              <select value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })} className="nx-workspace-field nx-workspace-select mt-2 min-h-10 w-full rounded-xl">
                <option value="">Me</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <label className="block text-xs font-semibold text-slate-600">Tags (comma)<input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className={input} /></label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="nx-workspace-button min-h-10 rounded-xl px-4">Cancel</button>
          <button type="submit" disabled={!contactId || !form.title.trim()} className="nx-workspace-button nx-workspace-button-primary rounded-xl px-4 text-sm disabled:opacity-50">Create deal</button>
        </div>
      </form>
    </div>
  );
}

function ReportsView({ report, members, stages }: { report: Report; members: Member[]; stages: Pipeline["stages"] }) {
  const name = (id: string) => (id === "unassigned" ? "No owner" : report.agents.find((a) => a.id === id)?.name ?? members.find((m) => m.id === id)?.name ?? "Teammate");
  const stageColors = new Map(stages.map((stage) => [stage.id, stage.color]));
  const maxStage = Math.max(1, ...report.byStage.map((s) => s.value));
  const tiles: Array<[string, string]> = [
    ["Open pipeline", inr(report.openValue)],
    ["Weighted value", inr(report.weightedValue)],
    ["Win rate", report.winRate === null ? "—" : `${report.winRate}%`],
    ["Won", `${inr(report.wonValue)} · ${report.wonCount}`],
    ["Lost deals", report.lostCount.toLocaleString("en-IN")],
    ["Avg. days to win", report.avgDaysToWin === null ? "—" : String(report.avgDaysToWin)],
  ];
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {tiles.map(([l, v]) => (
          <div key={l} className="nx-surface min-w-0 p-3.5"><dt className="text-xs text-[var(--nx-muted)]">{l}</dt><dd className="mt-1 break-words text-lg font-semibold tabular-nums text-[var(--nx-text)]">{v}</dd></div>
        ))}
      </dl>
      <section className="nx-surface p-4">
        <h2 className="text-sm font-semibold text-slate-900">Value by stage</h2>
        <ul className="mt-3 space-y-3">
          {report.byStage.map((s) => (
            <li key={s.stageId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm sm:grid-cols-[minmax(6rem,0.35fr)_minmax(0,1fr)_auto]">
              <span className="min-w-0 break-words font-medium text-[var(--nx-text)]">{s.name}</span>
              <span aria-hidden="true" className="order-last col-span-2 h-2.5 rounded-full bg-[var(--nx-surface-raised)] sm:order-none sm:col-span-1"><span className="block h-full rounded-full" style={{ background: stageColors.get(s.stageId) ?? "var(--ag-green-strong)", width: `${(s.value / maxStage) * 100}%` }} /></span>
              <span className="text-right text-xs tabular-nums text-[var(--nx-muted)]">{inr(s.value)} · {s.count} {s.count === 1 ? "deal" : "deals"}{s.avgDaysInStage === null ? "" : ` · ${s.avgDaysInStage} d avg`}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="nx-surface min-w-0 overflow-x-auto p-4">
          <h2 className="text-sm font-semibold text-slate-900">Deals per owner</h2>
          <table className="mt-2 w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1">Owner</th><th>Open</th><th>Won</th><th>Won value</th></tr></thead>
            <tbody>
              {report.perAgent.length === 0 && <tr><td colSpan={4} className="py-2 text-xs text-[var(--nx-muted)]">No deals in this period.</td></tr>}
              {report.perAgent.map((a) => <tr key={a.assigneeId} className="border-t border-[var(--nx-border)]"><td className="py-1.5">{name(a.assigneeId)}</td><td>{a.open}</td><td>{a.won}</td><td>{inr(a.wonValue)}</td></tr>)}
            </tbody>
          </table>
        </section>
        <section className="nx-surface p-4">
          <h2 className="text-sm font-semibold text-slate-900">Why deals were lost</h2>
          {report.lostReasons.length === 0 ? <p className="mt-2 text-sm text-slate-500">No lost deals in this period.</p> : (
            <ul className="mt-2 space-y-1 text-sm">{report.lostReasons.map((r) => <li key={r.reason} className="flex justify-between"><span>{r.reason}</span><span className="text-slate-500">{r.count}</span></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
