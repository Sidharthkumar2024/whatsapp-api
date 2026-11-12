"use client";

// Sales pipeline: Board / List / Reports for each pipeline. Drag deals
// between stages (Lost asks why), filter by owner, status, tag or search,
// open a deal for details and its timeline, and edit stages, pipelines and
// deal fields in Pipeline settings. Agents see their own deals.

import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import { Plus, Settings } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { DealPanel } from "../../src/components/pipeline/DealPanel";
import { PipelineSettings } from "../../src/components/pipeline/PipelineSettings";
import { LOST_REASONS, inr, shortDate, type BoardStage, type DealCard, type DealField, type Member, type Pipeline } from "../../src/components/pipeline/types";

type View = "board" | "list" | "reports";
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
  const [board, setBoard] = useState<Board | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [days, setDays] = useState(90);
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

  const loadBoard = useCallback(async () => {
    if (!pipelineId) return;
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    try {
      setBoard(await api.get<Board>(`/api/v1/pipelines/${pipelineId}/board?${qs}`));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load deals.");
    }
  }, [pipelineId, filters]);
  useEffect(() => { void loadBoard(); }, [loadBoard]);

  useEffect(() => {
    if (view !== "reports" || !pipelineId) return;
    api.get<Report>(`/api/v1/pipelines/${pipelineId}/reports?days=${days}`).then(setReport).catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load reports."));
  }, [view, pipelineId, days]);

  const pipeline = pipelines.find((p) => p.id === pipelineId);
  const allDeals = useMemo(() => board?.stages.flatMap((s) => s.deals) ?? [], [board]);
  const tags = useMemo(() => [...new Set(allDeals.flatMap((d) => d.dealTags))].sort(), [allDeals]);

  async function move(dealId: string, stageId: string, reason?: string) {
    const stage = board?.stages.find((s) => s.id === stageId);
    if (stage?.kind === "LOST" && !reason) { setLostDrop({ dealId, stageId }); setLostReason(""); return; }
    setErr(null);
    try {
      await api.post(`/api/v1/deals/${dealId}/move`, { stageId, ...(reason ? { lostReason: reason } : {}) });
      setLostDrop(null);
      await loadBoard();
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

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-slate-950">Sales pipeline</h1>
          {pipelines.length > 1 && (
            <select aria-label="Pipeline" value={pipelineId} onChange={(e) => setPipelineId(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
              {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
        <div className="flex gap-2">
          {canManage && pipeline && (
            <button type="button" onClick={() => setShowSettings(true)} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700">
              <Settings className="h-4 w-4" /> Pipeline settings
            </button>
          )}
          <button type="button" onClick={() => setNewDealStage(pipeline?.stages.find((s) => s.kind === "OPEN")?.id ?? null)} className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white">
            <Plus className="h-4 w-4" /> New deal
          </button>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1">
          {(["board", "list", "reports"] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} type="button" onClick={() => setView(v)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold capitalize ${view === v ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>{v}</button>
          ))}
        </div>
        {view !== "reports" && (
          <>
            <input type="search" aria-label="Search deals" placeholder="Search deal, contact or number" value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} className="w-56 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            {user.role !== "AGENT" && (
              <select aria-label="Owner" value={filters.ownerId} onChange={(e) => setFilters((f) => ({ ...f, ownerId: e.target.value }))} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                <option value="">All owners</option><option value="none">No owner</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <select aria-label="Status" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">Any status</option><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option>
            </select>
            {tags.length > 0 && (
              <select aria-label="Tag" value={filters.tag} onChange={(e) => setFilters((f) => ({ ...f, tag: e.target.value }))} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                <option value="">Any tag</option>
                {tags.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            )}
          </>
        )}
        {view === "reports" && (
          <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
            <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option>
          </select>
        )}
      </div>

      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {board?.truncated && <p className="mb-3 text-xs text-amber-800">Showing the 1,000 most recently updated deals. Use the filters to narrow it down.</p>}

      {view === "board" && board && (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {board.stages.map((s) => (
            <section key={s.id} aria-label={s.name} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, s.id)}
              className="flex w-72 shrink-0 flex-col rounded-lg border border-slate-200 bg-slate-50">
              <div className="border-b border-slate-200 px-3 py-2" style={{ borderTop: `3px solid ${s.color}` }}>
                <p className="flex items-center justify-between text-sm font-semibold text-slate-900">{s.name}<span className="text-xs font-medium text-slate-500">{s.count}</span></p>
                <p className="text-xs text-slate-500">{inr(s.totalValue)}{s.kind === "OPEN" ? ` · ${s.winPercent}% chance` : ""}</p>
              </div>
              <ul className="flex-1 space-y-2 p-2">
                {s.deals.map((d) => <DealCardView key={d.id} deal={d} onOpen={() => setOpenDeal(d.id)} onDrag={() => setDragId(d.id)} />)}
              </ul>
              {s.kind === "OPEN" && (
                <button type="button" onClick={() => setNewDealStage(s.id)} className="m-2 rounded-md border border-dashed border-slate-300 py-1.5 text-xs text-slate-600 hover:bg-white">+ Add deal</button>
              )}
            </section>
          ))}
        </div>
      )}

      {view === "list" && board && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr><th className="px-3 py-2">Deal</th><th className="px-3 py-2">Contact</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Value</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2">Expected close</th><th className="px-3 py-2">Tags</th></tr>
            </thead>
            <tbody>
              {allDeals.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No deals match.</td></tr>}
              {allDeals.map((d) => {
                const st = board.stages.find((s) => s.id === d.stageId);
                const overdue = d.expectedCloseAt && st?.kind === "OPEN" && new Date(d.expectedCloseAt) < new Date();
                return (
                  <tr key={d.id} onClick={() => setOpenDeal(d.id)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-medium text-slate-900">{d.title}</td>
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

      {view === "reports" && report && <ReportsView report={report} members={members} />}

      {lostDrop && (
        <div role="dialog" aria-modal="true" aria-label="Why was it lost" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5">
            <h2 className="font-semibold text-slate-900">Why was it lost?</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {LOST_REASONS.map((r) => <button key={r} type="button" onClick={() => setLostReason(r)} className={`rounded-full border px-2 py-0.5 text-xs ${lostReason === r ? "border-red-500 bg-red-50 text-red-800" : "border-slate-200"}`}>{r}</button>)}
            </div>
            <input autoFocus value={lostReason} maxLength={200} onChange={(e) => setLostReason(e.target.value)} placeholder="Reason" className="mt-3 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setLostDrop(null)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
              <button type="button" disabled={!lostReason.trim()} onClick={() => void move(lostDrop.dealId, lostDrop.stageId, lostReason.trim())} className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Mark lost</button>
            </div>
          </div>
        </div>
      )}

      {newDealStage && pipeline && (
        <NewDealDialog stageId={newDealStage} pipeline={pipeline} members={members} canAssign={canManage}
          onClose={() => setNewDealStage(null)} onCreated={(id) => { setNewDealStage(null); void loadBoard(); setOpenDeal(id); }} />
      )}
      {openDeal && (
        <DealPanel dealId={openDeal} pipelines={pipelines} fields={fields} members={members} canAssign={canManage}
          onClose={() => setOpenDeal(null)} onChanged={() => void loadBoard()} />
      )}
      {showSettings && pipeline && (
        <PipelineSettings pipeline={pipeline} pipelines={pipelines} fields={fields}
          onClose={() => setShowSettings(false)}
          onSaved={(selectId) => {
            void loadPipelines(selectId);
            api.get<DealField[]>("/api/v1/pipelines/deal-fields").then(setFields).catch(() => undefined);
            void loadBoard();
            setShowSettings(false);
          }} />
      )}
    </DashboardShell>
  );
}

function DealCardView({ deal, onOpen, onDrag }: { deal: DealCard; onOpen: () => void; onDrag: () => void }) {
  const overdue = deal.expectedCloseAt && deal.status !== "CLOSED_WON" && deal.status !== "CLOSED_LOST" && new Date(deal.expectedCloseAt) < new Date();
  return (
    <li draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", deal.id); onDrag(); }}
      className="cursor-grab rounded-md border border-slate-200 bg-white p-2.5 shadow-sm active:cursor-grabbing">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <p className="text-sm font-semibold text-slate-900">{deal.title}</p>
        <p className="text-xs text-slate-600">{deal.contact.name}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          <span className="font-medium text-slate-800">{inr(deal.value)}</span>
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

  const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  return (
    <div role="dialog" aria-modal="true" aria-label="New deal" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-xl bg-white p-5">
        <h2 className="font-semibold text-slate-900">New deal</h2>
        {err && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <label className="block text-xs font-semibold text-slate-600">Title<input required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={input} /></label>
        <label className="block text-xs font-semibold text-slate-600">Contact
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or number" className={input} />
          <select required size={Math.min(5, Math.max(2, contacts.length))} value={contactId} onChange={(e) => setContactId(e.target.value)} className={input}>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phoneNumber}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-semibold text-slate-600">Value (₹)<input type="number" min={0} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className={input} /></label>
          <label className="block text-xs font-semibold text-slate-600">Expected close<input type="date" value={form.expectedCloseAt} onChange={(e) => setForm({ ...form, expectedCloseAt: e.target.value })} className={input} /></label>
          <label className="block text-xs font-semibold text-slate-600">Stage
            <select value={form.stageId} onChange={(e) => setForm({ ...form, stageId: e.target.value })} className={input}>
              {pipeline.stages.filter((s) => s.kind !== "LOST").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {canAssign && (
            <label className="block text-xs font-semibold text-slate-600">Owner
              <select value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })} className={input}>
                <option value="">Me</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <label className="block text-xs font-semibold text-slate-600">Tags (comma)<input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className={input} /></label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" disabled={!contactId || !form.title.trim()} className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Create deal</button>
        </div>
      </form>
    </div>
  );
}

function ReportsView({ report, members }: { report: Report; members: Member[] }) {
  const name = (id: string) => (id === "unassigned" ? "No owner" : report.agents.find((a) => a.id === id)?.name ?? members.find((m) => m.id === id)?.name ?? "Teammate");
  const maxStage = Math.max(1, ...report.byStage.map((s) => s.value));
  const tiles: Array<[string, string]> = [
    ["Open pipeline", inr(report.openValue)],
    ["Weighted value", inr(report.weightedValue)],
    ["Win rate", report.winRate === null ? "—" : `${report.winRate}%`],
    ["Won", `${inr(report.wonValue)} · ${report.wonCount}`],
    ["Avg. days to win", report.avgDaysToWin === null ? "—" : String(report.avgDaysToWin)],
  ];
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([l, v]) => (
          <div key={l} className="rounded-lg border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">{l}</dt><dd className="text-lg font-semibold text-slate-900">{v}</dd></div>
        ))}
      </dl>
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Value by stage</h2>
        <ul className="mt-3 space-y-2">
          {report.byStage.map((s) => (
            <li key={s.stageId} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3 text-sm">
              <span className="truncate">{s.name}</span>
              <span className="h-3 rounded bg-slate-100"><span className="block h-3 rounded bg-slate-700" style={{ width: `${(s.value / maxStage) * 100}%` }} /></span>
              <span className="text-xs text-slate-600">{inr(s.value)} · {s.count} · {s.avgDaysInStage === null ? "—" : `${s.avgDaysInStage} d avg`}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Deals per owner</h2>
          <table className="mt-2 w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1">Owner</th><th>Open</th><th>Won</th><th>Won value</th></tr></thead>
            <tbody>{report.perAgent.map((a) => <tr key={a.assigneeId} className="border-t border-slate-100"><td className="py-1">{name(a.assigneeId)}</td><td>{a.open}</td><td>{a.won}</td><td>{inr(a.wonValue)}</td></tr>)}</tbody>
          </table>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Why deals were lost</h2>
          {report.lostReasons.length === 0 ? <p className="mt-2 text-sm text-slate-500">No lost deals in this period.</p> : (
            <ul className="mt-2 space-y-1 text-sm">{report.lostReasons.map((r) => <li key={r.reason} className="flex justify-between"><span>{r.reason}</span><span className="text-slate-500">{r.count}</span></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
