"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { GripVertical, Plus, X } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";
import { modalProps } from "../../src/lib/modalProps";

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
  status: LeadStatus;
  value: number | null;
  probability: number | null;
  followUpStatus: "RECOMMENDED" | "SCHEDULED" | "SENT" | "DISMISSED" | "FAILED" | null;
  followUpPriority: string | null;
  followUpMessage: string | null;
  followUpReason: string | null;
  followUpDueAt: string | null;
  followUpRecommendedAt: string | null;
  followUpSentAt: string | null;
  followUpLastError: string | null;
  contact: { name: string; phoneNumber: string; optedOut?: boolean };
  assignee: { id: string; name: string } | null;
}

interface ContactOption {
  id: string;
  name: string;
  phoneNumber: string;
}

const EMPTY_LEAD = {
  contactId: "",
  title: "",
  description: "",
  value: "",
};

const COLUMNS: { status: LeadStatus; labelKey: string }[] = [
  { status: "NEW", labelKey: "leads.col.new" },
  { status: "QUALIFIED", labelKey: "leads.col.qualified" },
  { status: "NEGOTIATION", labelKey: "leads.col.negotiation" },
  { status: "PROPOSAL_SENT", labelKey: "leads.col.proposalSent" },
  { status: "NEGOTIATION_FAILED", labelKey: "leads.col.needsRescue" },
  { status: "CLOSED_WON", labelKey: "leads.col.closedWon" },
  { status: "CLOSED_LOST", labelKey: "leads.col.closedLost" },
];

export default function LeadsPage() {
  const { t } = useI18n();
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [board, setBoard] = useState<Record<LeadStatus, Lead[]>>({
    NEW: [],
    QUALIFIED: [],
    NEGOTIATION: [],
    PROPOSAL_SENT: [],
    NEGOTIATION_FAILED: [],
    CLOSED_WON: [],
    CLOSED_LOST: [],
  });
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ id: string; from: LeadStatus } | null>(null);
  const [dropTarget, setDropTarget] = useState<LeadStatus | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [leadForm, setLeadForm] = useState({ ...EMPTY_LEAD });
  const [creating, setCreating] = useState(false);

  const loadBoard = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get<Record<LeadStatus, Lead[]>>("/api/v1/leads");
      setBoard(data);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("leads.loadFailed"));
    }
  }, [t, user]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  async function openCreateLead() {
    setCreateOpen(true);
    setErr(null);
    if (contacts.length > 0) return;
    try {
      const rows = await api.get<ContactOption[]>("/api/v1/contacts?limit=200");
      setContacts(rows);
      setLeadForm((current) => ({ ...current, contactId: current.contactId || rows[0]?.id || "" }));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load contacts.");
    }
  }

  async function createLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!leadForm.contactId || !leadForm.title.trim()) return;
    setCreating(true);
    setErr(null);
    try {
      await api.post("/api/v1/leads", {
        contactId: leadForm.contactId,
        title: leadForm.title.trim(),
        description: leadForm.description.trim() || undefined,
        value: leadForm.value ? Number(leadForm.value) : undefined,
      });
      setLeadForm({ ...EMPTY_LEAD, contactId: contacts[0]?.id || "" });
      setCreateOpen(false);
      setNotice("Lead created in the New column.");
      await loadBoard();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create the lead.");
    } finally {
      setCreating(false);
    }
  }

  async function moveLead(id: string, from: LeadStatus, to: LeadStatus) {
    if (from === to) return;
    const lead = board[from].find((item) => item.id === id);
    if (!lead) return;
    setBoard((current) => ({
      ...current,
      [from]: current[from].filter((item) => item.id !== id),
      [to]: [{ ...lead, status: to }, ...current[to]],
    }));
    setBusyLeadId(id);
    setErr(null);
    try {
      await api.patch(`/api/v1/leads/${id}`, { status: to });
      setNotice(`Lead moved to ${to.replaceAll("_", " ").toLowerCase()}.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to move the lead.");
      await loadBoard();
    } finally {
      setBusyLeadId(null);
    }
  }

  async function recommendFollowUp(leadId: string) {
    setBusyLeadId(leadId);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/leads/${leadId}/follow-up/recommend`, {
        goal: "Move this lead to the next best sales step.",
      });
      setNotice(t("leads.recGenerated"));
      await loadBoard();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("leads.recFailed"));
    } finally {
      setBusyLeadId(null);
    }
  }

  async function updateFollowUp(
    lead: Lead,
    body: {
      followUpStatus?: Lead["followUpStatus"];
      followUpDueAt?: string | null;
      followUpMessage?: string | null;
    },
  ) {
    setBusyLeadId(lead.id);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/leads/${lead.id}/follow-up`, body);
      setNotice(t("leads.updated"));
      await loadBoard();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("leads.updateFailed"));
    } finally {
      setBusyLeadId(null);
    }
  }

  async function scheduleFollowUp(lead: Lead) {
    const current = lead.followUpDueAt
      ? new Date(lead.followUpDueAt).toISOString().slice(0, 16)
      : new Date(
          // The default is computed only after the operator clicks Schedule.
          // eslint-disable-next-line react-hooks/purity
          Date.now() + 24 * 60 * 60 * 1000,
        ).toISOString().slice(0, 16);
    const input = window.prompt(t("leads.schedulePrompt"), current);
    if (!input) return;
    const dueAt = new Date(input).toISOString();
    await updateFollowUp(lead, {
      followUpStatus: "SCHEDULED",
      followUpDueAt: dueAt,
      followUpMessage: lead.followUpMessage,
    });
  }

  async function sendFollowUpNow(lead: Lead) {
    if (!window.confirm(t("leads.sendConfirm"))) {
      return;
    }
    setBusyLeadId(lead.id);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/leads/${lead.id}/follow-up/send`);
      setNotice(t("leads.sent"));
      await loadBoard();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("leads.sendFailed"));
    } finally {
      setBusyLeadId(null);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="nx-mono mb-2 text-[9px] font-semibold text-[#5c52d6]">WhatsApp CRM</p>
          <h1 className="nx-display text-3xl text-[#17171f]">{t("leads.title")}</h1>
          <p className="mt-2 text-sm text-slate-500">{t("leads.subtitle")}</p>
        </div>
        <button type="button" onClick={() => void openCreateLead()} className="nx-button nx-button-primary">
          <Plus className="h-4 w-4" /> New lead
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="flex snap-x gap-4 overflow-x-auto pb-5">
        {COLUMNS.map((col) => (
          <section
            key={col.status}
            onDragOver={(event) => {
              event.preventDefault();
              setDropTarget(col.status);
            }}
            onDragLeave={() => setDropTarget((current) => (current === col.status ? null : current))}
            onDrop={() => {
              if (dragging) void moveLead(dragging.id, dragging.from, col.status);
              setDragging(null);
              setDropTarget(null);
            }}
            className={`w-[min(86vw,19rem)] shrink-0 snap-start rounded-2xl border bg-[#f7f8fb] p-3 transition ${
              dropTarget === col.status
                ? "border-[#6d62e4] ring-2 ring-[#dedcff]"
                : "border-[#e4e4eb]"
            }`}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#6d62e4]" />
                <span className="text-sm font-bold text-[#2b2b35]">{t(col.labelKey)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[#6c6c78]">
                  {board[col.status]?.length ?? 0}
                </span>
                {col.status === "NEW" && (
                  <button
                    type="button"
                    onClick={() => void openCreateLead()}
                    aria-label="Create lead"
                    className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[#5c52d6] shadow-sm hover:bg-[#eeedff]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-2">
              {(board[col.status] ?? []).map((l) => (
                <LeadCard
                  key={l.id}
                  lead={l}
                  busy={busyLeadId === l.id}
                  onDragStart={() => setDragging({ id: l.id, from: col.status })}
                  onDragEnd={() => {
                    setDragging(null);
                    setDropTarget(null);
                  }}
                  onMove={(status) => void moveLead(l.id, col.status, status)}
                  followUpsEnabled={features?.followUpRecommendations !== false}
                  onRecommend={() => void recommendFollowUp(l.id)}
                  onSchedule={() => void scheduleFollowUp(l)}
                  onDismiss={() =>
                    void updateFollowUp(l, {
                      followUpStatus: "DISMISSED",
                    })
                  }
                  onSendNow={() => void sendFollowUpNow(l)}
                />
              ))}
              {(board[col.status] ?? []).length === 0 && (
                <div className="rounded-md border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">
                  {t("leads.empty")}
                </div>
              )}
            </div>
          </section>
        ))}
      </div>

      {createOpen && (
        <div {...modalProps("Create lead", () => setCreateOpen(false))} className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4" onClick={() => setCreateOpen(false)}>
          <form
            onSubmit={createLead}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-3xl border border-[#e4e4eb] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="nx-display text-2xl text-[#17171f]">Create lead</h2>
                <p className="mt-1 text-sm text-[#777783]">Add a contact to the WhatsApp sales pipeline.</p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-[#f4f4f8]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="mt-5 block text-sm font-semibold text-[#454550]">
              Contact
              <select
                required
                value={leadForm.contactId}
                onChange={(event) => setLeadForm({ ...leadForm, contactId: event.target.value })}
                className="nx-input mt-1.5"
              >
                <option value="">Select a contact</option>
                {contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>{contact.name} · {contact.phoneNumber}</option>
                ))}
              </select>
            </label>
            {contacts.length === 0 && (
              <p className="mt-2 text-xs text-amber-700">Create a contact first, then return to the pipeline.</p>
            )}
            <label className="mt-4 block text-sm font-semibold text-[#454550]">
              Opportunity title
              <input required maxLength={200} value={leadForm.title} onChange={(event) => setLeadForm({ ...leadForm, title: event.target.value })} placeholder="e.g. Annual support plan" className="nx-input mt-1.5" />
            </label>
            <label className="mt-4 block text-sm font-semibold text-[#454550]">
              Deal value
              <input type="number" min="0" step="0.01" value={leadForm.value} onChange={(event) => setLeadForm({ ...leadForm, value: event.target.value })} placeholder="0" className="nx-input mt-1.5" />
            </label>
            <label className="mt-4 block text-sm font-semibold text-[#454550]">
              Notes
              <textarea rows={3} maxLength={2000} value={leadForm.description} onChange={(event) => setLeadForm({ ...leadForm, description: event.target.value })} className="nx-input mt-1.5 resize-none" />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="nx-button nx-button-secondary">Cancel</button>
              <button type="submit" disabled={creating || !leadForm.contactId} className="nx-button nx-button-primary disabled:opacity-50">
                {creating ? "Creating…" : "Create lead"}
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardShell>
  );
}

function LeadCard({
  lead,
  busy,
  onDragStart,
  onDragEnd,
  onMove,
  followUpsEnabled,
  onRecommend,
  onSchedule,
  onDismiss,
  onSendNow,
}: {
  lead: Lead;
  busy: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (status: LeadStatus) => void;
  followUpsEnabled: boolean;
  onRecommend: () => void;
  onSchedule: () => void;
  onDismiss: () => void;
  onSendNow: () => void;
}) {
  const { t } = useI18n();
  const hasRecommendation =
    lead.followUpStatus &&
    lead.followUpStatus !== "DISMISSED" &&
    Boolean(lead.followUpMessage);
  return (
    <article
      draggable={!busy}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className="cursor-grab rounded-xl border border-[#e4e4eb] bg-white p-3 text-xs shadow-sm transition hover:border-[#cfcbea] hover:shadow-md active:cursor-grabbing"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="font-bold text-slate-900">{lead.title}</div>
        <GripVertical className="h-4 w-4 shrink-0 text-[#aaaab5]" />
      </div>
      <div className="mt-1 text-slate-600">{lead.contact.name}</div>
      <div className="mt-1 flex flex-wrap gap-1 text-slate-700">
        {lead.value !== null && (
          <span className="rounded-full bg-white px-2 py-0.5">
            ₹{lead.value.toLocaleString()}
          </span>
        )}
        {typeof lead.probability === "number" && (
          <span className="rounded-full bg-white px-2 py-0.5">
            {t("leads.closePct", { pct: Math.round(lead.probability * 100) })}
          </span>
        )}
        {lead.contact.optedOut && (
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">
            {t("leads.optedOut")}
          </span>
        )}
      </div>

      {hasRecommendation && (
        <div className="mt-2 rounded-md border border-emerald-100 bg-white p-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${priorityClass(
                lead.followUpPriority,
              )}`}
            >
              {t(
                lead.followUpPriority === "high"
                  ? "leads.priorityHigh"
                  : lead.followUpPriority === "low"
                    ? "leads.priorityLow"
                    : "leads.priorityMedium",
              )}
            </span>
            <span className="text-[10px] uppercase tracking-wide text-slate-500">
              {lead.followUpStatus}
            </span>
          </div>
          <p className="mt-2 line-clamp-3 text-slate-700">{lead.followUpMessage}</p>
          {lead.followUpDueAt && (
            <p className="mt-2 text-[11px] text-slate-500">
              {t("leads.due", { date: new Date(lead.followUpDueAt).toLocaleString() })}
            </p>
          )}
          {lead.followUpReason && (
            <p className="mt-1 line-clamp-2 text-[11px] italic text-slate-500">
              {lead.followUpReason}
            </p>
          )}
          {lead.followUpLastError && (
            <p className="mt-1 text-[11px] text-red-600">{lead.followUpLastError}</p>
          )}
        </div>
      )}

      {followUpsEnabled && (
        <div className="mt-2 flex flex-wrap gap-1">
          <button
            onClick={onRecommend}
            disabled={busy}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {hasRecommendation ? t("leads.regenerate") : t("leads.aiFollowUp")}
          </button>
          {hasRecommendation && lead.followUpStatus !== "SENT" && (
            <>
              <button
                onClick={onSchedule}
                disabled={busy}
                className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("leads.schedule")}
              </button>
              <button
                onClick={onSendNow}
                disabled={busy || lead.contact.optedOut}
                className="rounded-md border border-slate-900 bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("leads.sendNow")}
              </button>
              <button
                onClick={onDismiss}
                disabled={busy}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("leads.dismiss")}
              </button>
            </>
          )}
        </div>
      )}
      {lead.followUpStatus === "SENT" && lead.followUpSentAt && (
        <div className="mt-2 text-[11px] text-emerald-700">
          {t("leads.sentAt", { date: new Date(lead.followUpSentAt).toLocaleString() })}
        </div>
      )}
      <label className="mt-3 block border-t border-[#eeeef3] pt-2 text-[10px] font-semibold uppercase tracking-wide text-[#9696a3]">
        Move to
        <select
          value={lead.status}
          disabled={busy}
          onChange={(event) => onMove(event.target.value as LeadStatus)}
          className="mt-1 w-full rounded-lg border border-[#e4e4eb] bg-[#fbfbfd] px-2 py-1.5 text-xs font-medium normal-case tracking-normal text-[#555560]"
        >
          {COLUMNS.map((column) => (
            <option key={column.status} value={column.status}>{t(column.labelKey)}</option>
          ))}
        </select>
      </label>
    </article>
  );
}

function priorityClass(priority: string | null) {
  switch (priority) {
    case "high":
      return "bg-red-50 text-red-700";
    case "low":
      return "bg-slate-100 text-slate-600";
    default:
      return "bg-amber-50 text-amber-700";
  }
}
