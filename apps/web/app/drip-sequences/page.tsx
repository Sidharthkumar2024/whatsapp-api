"use client";

// Drip sequences dashboard. Lists this tenant's sequences, lets operators
// create + edit them, and surfaces enrollment counts. The detail view
// (enrollments per sequence) is reachable from the row "View" action which
// inlines an expandable enrollments panel.

import { phoneLabel } from "../../src/lib/contactIdentity";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ChevronDown, Clock3, ListEnd, Plus, RotateCcw, Search, Workflow } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { CreateDripModal, EnrollDripModal } from "./CreateDripModal";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

type Status = "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
type Trigger = "MANUAL" | "CONTACT_CREATED" | "TAG_ADDED";
type EnrollmentStatus = "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED";

interface DripStep {
  delayHours: number;
  templateId: string;
  languageCode?: string;
  bodyParams?: string[];
}

interface DripSequence {
  id: string;
  name: string;
  description: string | null;
  status: Status;
  trigger: Trigger;
  triggerTag: string | null;
  steps: DripStep[];
  createdAt: string;
  updatedAt: string;
  _count: { enrollments: number };
}

interface Template {
  id: string;
  name: string;
  language: string;
  status: string;
}

interface Enrollment {
  id: string;
  sequenceId: string;
  currentStep: number;
  status: EnrollmentStatus;
  nextStepAt: string | null;
  lastStepAt: string | null;
  sentCount: number;
  failedCount: number;
  lastError: string | null;
  contact: { id: string; name: string; phoneNumber: string };
  createdAt: string;
}

function statusBadge(s: Status): string {
  switch (s) {
    case "ACTIVE":
      return "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
    case "DRAFT":
      return "bg-slate-100 text-slate-700";
    case "PAUSED":
      return "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
    case "ARCHIVED":
      return "bg-slate-100 text-slate-500";
  }
}

function enrollmentBadge(s: EnrollmentStatus): string {
  switch (s) {
    case "RUNNING":
      return "bg-emerald-100 text-emerald-800";
    case "COMPLETED":
      return "bg-[var(--nx-live-soft)] nx-action-positive";
    case "CANCELLED":
      return "bg-slate-200 text-slate-600";
    case "FAILED":
      return "bg-red-100 text-red-700";
  }
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DripSequencesPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });

  const router = useRouter();
  const [sequences, setSequences] = useState<DripSequence[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [busy, setBusy] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [enrolling, setEnrolling] = useState<DripSequence | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | Status>("ALL");
  const [enrollmentsById, setEnrollmentsById] = useState<
    Record<string, Enrollment[]>
  >({});
  const canManage = Boolean(user && RolePermissions[user.role].includes(Permissions.DRIP_SEQUENCE_MANAGE) &&
    (!access || access.permissions.includes(Permissions.DRIP_SEQUENCE_MANAGE)));

  async function refresh() {
    setBusy(true);
    setErr(null);
    try {
      const [seqs, tmpls] = await Promise.all([
        api.get<DripSequence[]>("/api/v1/drip-sequences"),
        api.get<Template[]>("/api/v1/templates"),
      ]);
      setSequences(seqs);
      setTemplates(tmpls);
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to load: ${e.message}`
          : "Failed to load drip sequences.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (canManage) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  async function loadEnrollments(sequenceId: string) {
    try {
      const rows = await api.get<Enrollment[]>(
        `/api/v1/drip-sequences/${sequenceId}/enrollments`,
      );
      setEnrollmentsById((prev) => ({ ...prev, [sequenceId]: rows }));
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to load enrollments: ${e.message}`
          : "Failed to load enrollments.",
      );
    }
  }

  function toggleExpand(sequenceId: string) {
    if (expandedId === sequenceId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(sequenceId);
    if (!enrollmentsById[sequenceId]) {
      void loadEnrollments(sequenceId);
    }
  }

  async function patchStatus(id: string, status: Status) {
    if (updatingId) return;
    setUpdatingId(id);
    setErr(null);
    try {
      await api.patch(`/api/v1/drip-sequences/${id}`, { status });
      await refresh();
      if (status === "DRAFT") setNotice("Sequence restored to drafts.");
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Failed to update sequence status.",
      );
    } finally {
      setUpdatingId(null);
    }
  }

  async function cancelEnrollment(sequenceId: string, enrollmentId: string) {
    try {
      await api.delete(`/api/v1/drip-sequences/enrollments/${enrollmentId}`);
      await loadEnrollments(sequenceId);
      await refresh();
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Failed to cancel enrollment.",
      );
    }
  }

  function archiveSequence(id: string) {
    if (!window.confirm("Archive this sequence? Its enrollment history stays available and future messages stop.")) return;
    void patchStatus(id, "ARCHIVED");
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  const q = search.trim().toLowerCase();
  const visible = sequences.filter((s) => (statusFilter === "ALL" || s.status === statusFilter) &&
    (!q || [s.name, s.description, s.triggerTag].some((value) => value?.toLowerCase().includes(q))));

  if (!canManage) return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <h1 className="text-2xl font-semibold">Drip sequences</h1>
      <p className="mt-2 text-sm text-slate-600">Your workspace role cannot manage drip sequences.</p>
    </DashboardShell>
  );

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Drip sequences
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-600">Send timed WhatsApp follow-ups after a contact joins a sequence.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="nx-workspace-button nx-workspace-button-primary rounded-xl"
        >
          <Plus size={16} aria-hidden="true" /> Create sequence
        </button>
      </header>

      <div className="mb-5 flex flex-wrap items-start gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--nx-live-soft)] nx-action-positive"><Workflow size={18} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--nx-text)]">How a sequence works</p>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose how contacts enroll, then set the delay and approved template for each message. For example, welcome a new lead today and follow up two days later.</p>
        </div>
      </div>

      {err && (
        <div role="alert" className="mb-4 flex flex-wrap justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
          <button type="button" onClick={() => void refresh()} className="nx-workspace-button rounded-lg">Refresh sequences</button>
        </div>
      )}

      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-40 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-3 text-slate-500" size={16} aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search drip sequences"
            placeholder="Search sequences…" className="nx-workspace-field h-10 w-full rounded-lg pl-9" />
        </label>
        <select aria-label="Sequence status" className="nx-workspace-field nx-workspace-select h-10 w-auto min-w-32 rounded-lg" value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
          <option value="ALL">All statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="ACTIVE">Active</option>
          <option value="PAUSED">Paused</option>
          <option value="ARCHIVED">Archived</option>
        </select>
      </div>

      <section className="nx-table-shell">
        <div className="hidden grid-cols-[minmax(0,1fr)_6rem_7rem_6rem_19rem] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600 lg:grid">
          <span>Sequence</span>
          <span className="text-center">Steps</span>
          <span className="text-center">Enrollments</span>
          <span className="text-center">Status</span>
          <span className="text-center">Actions</span>
        </div>
        {busy && <p role="status" className="p-6 text-center text-sm text-slate-600">Loading drip sequences…</p>}
        {visible.length === 0 && !busy && !err && (
          <div className="px-4 py-10 text-center text-sm text-slate-600">
            {q || statusFilter !== "ALL" ? "No sequences match these filters." : "No drip sequences yet. Create a draft to add the first message."}
          </div>
        )}
        {visible.length > 0 && (
          <div className="divide-y divide-slate-100">
            {visible.map((seq) => {
              const expanded = expandedId === seq.id;
              const enrollments = enrollmentsById[seq.id];
              return (
                <article key={seq.id} className="px-4 py-3">
                  <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] items-center gap-3 lg:grid-cols-[minmax(0,1fr)_6rem_7rem_6rem_19rem]">
                    <div className="col-span-3 flex min-w-0 gap-3 lg:col-span-1">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><Workflow size={17} aria-hidden="true" /></span>
                      <div className="min-w-0">
                      <button type="button" aria-expanded={expanded} onClick={() => toggleExpand(seq.id)}
                        className="nx-workspace-button min-h-9 max-w-full justify-between gap-2 rounded-lg px-2.5 text-left font-semibold">
                        <span className="truncate">{seq.name}</span> <ChevronDown size={14} aria-hidden="true" className={`shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
                      </button>
                      <p className="mt-1 break-words text-xs text-slate-600">
                        {seq.trigger === "TAG_ADDED" ? `Tag added: ${seq.triggerTag}` : seq.trigger === "CONTACT_CREATED" ? "Contact created" : "Manual enrollment"}
                      </p>
                      </div>
                    </div>
                    <div className="text-sm text-slate-700 lg:text-center">
                      <span className="inline-flex items-center gap-1 tabular-nums"><ListEnd size={14} aria-hidden="true" className="text-slate-500 lg:hidden" /> {seq.steps.length}</span> <span className="text-xs lg:hidden">steps</span>
                    </div>
                    <div className="text-sm text-slate-700 lg:text-center">
                      <span className="tabular-nums">{seq._count.enrollments}</span> <span className="text-xs lg:hidden">enrolled</span>
                    </div>
                    <div className="flex lg:justify-center">
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold capitalize ${statusBadge(seq.status)}`}>{seq.status.toLowerCase()}</span>
                    </div>
                    <div className="col-span-3 flex flex-wrap items-center justify-start gap-1.5 lg:col-span-1 lg:justify-center">
                      {seq.status === "ARCHIVED" ? (
                        <button type="button" disabled={updatingId !== null}
                          onClick={() => void patchStatus(seq.id, "DRAFT")}
                          className="nx-workspace-button nx-action-positive min-h-8 rounded-lg px-2 text-xs">
                          <RotateCcw size={14} aria-hidden="true" /> {updatingId === seq.id ? "Restoring…" : "Unarchive"}
                        </button>
                      ) : <>
                      <button
                        type="button"
                        onClick={() =>
                          void patchStatus(seq.id, seq.status === "ACTIVE" ? "PAUSED" : "ACTIVE")
                        }
                        disabled={updatingId !== null || (seq.status !== "ACTIVE" && seq.steps.length === 0)}
                        title={seq.steps.length === 0 ? "Add a message step before activating" : undefined}
                        className="nx-workspace-button rounded-lg min-h-8 px-2 py-1 text-xs"
                      >
                        {updatingId === seq.id ? "Saving…" : seq.status === "ACTIVE" ? "Pause" : seq.status === "PAUSED" ? "Resume" : "Activate"}
                      </button>
                      <Link
                        href={`/drip-sequences/${seq.id}/edit`}
                        className="nx-workspace-button rounded-lg min-h-8 px-2 py-1 text-xs"
                      >
                        Edit steps
                      </Link>
                      {seq.status === "ACTIVE" && seq.trigger === "MANUAL" && seq.steps.length > 0 && (
                        <button type="button" onClick={() => setEnrolling(seq)}
                          className="nx-workspace-button nx-workspace-button-primary rounded-lg min-h-8 px-2 py-1 text-xs">
                          Enroll contacts
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => archiveSequence(seq.id)}
                        disabled={updatingId !== null}
                        aria-label={`Archive ${seq.name}`}
                        title="Archive sequence"
                        className="nx-workspace-button nx-action-danger size-8 rounded-lg px-0"
                      >
                        <Archive size={15} aria-hidden="true" />
                      </button>
                      </>}
                    </div>
                  </div>

                  {expanded && (
                    <div className="mt-3 rounded-md border border-slate-100 bg-slate-50 p-3">
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Steps
                      </h3>
                      <ol className="mb-4 space-y-1 text-xs text-slate-700">
                        {seq.steps.map((step, idx) => {
                          const tmpl = templates.find(
                            (t) => t.id === step.templateId,
                          );
                          return (
                            <li
                              key={idx}
                              className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-white px-2 py-1.5"
                            >
                              <span className="font-mono text-[10px] text-slate-500">
                                #{idx + 1}
                              </span>
                              <span className="inline-flex items-center gap-1 font-medium">
                                <Clock3 size={13} aria-hidden="true" /> {step.delayHours ? `Wait ${step.delayHours}h` : "Immediately"}
                              </span>
                              <span className="text-slate-400">→</span>
                              <span>
                                Template:{" "}
                                <span className="font-medium">
                                  {tmpl?.name ?? step.templateId.slice(0, 8) + "…"}
                                </span>
                                {step.languageCode && (
                                  <span className="ml-1 font-mono text-[10px] text-slate-500">
                                    ({step.languageCode})
                                  </span>
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ol>

                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Enrollments
                      </h3>
                      {!enrollments && (
                        <div className="text-xs text-slate-500">
                          Loading enrollments…
                        </div>
                      )}
                      {enrollments && enrollments.length === 0 && (
                        <div className="text-xs text-slate-500">
                          No contacts enrolled yet.
                        </div>
                      )}
                      {enrollments && enrollments.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-xs">
                            <thead className="text-left text-[10px] uppercase tracking-wide text-slate-500">
                              <tr>
                                <th className="px-2 py-1 font-semibold">Contact</th>
                                <th className="px-2 py-1 font-semibold">Status</th>
                                <th className="px-2 py-1 font-semibold">Step</th>
                                <th className="px-2 py-1 font-semibold">Next send</th>
                                <th className="px-2 py-1 font-semibold">Sent</th>
                                <th className="px-2 py-1 font-semibold">&nbsp;</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {enrollments.map((e) => (
                                <tr key={e.id} className="bg-white">
                                  <td className="px-2 py-1.5">
                                    <Link
                                      href={`/dashboard/contacts?search=${encodeURIComponent(e.contact.phoneNumber)}`}
                                      className="font-medium text-emerald-700 hover:text-emerald-800"
                                    >
                                      {e.contact.name}
                                    </Link>
                                    <div className="font-mono text-[10px] text-slate-500">
                                      {phoneLabel(e.contact.phoneNumber)}
                                    </div>
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${enrollmentBadge(e.status)}`}
                                    >
                                      {e.status}
                                    </span>
                                    {e.lastError && (
                                      <div className="text-[10px] text-red-600">
                                        {e.lastError}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 font-mono tabular-nums">
                                    {Math.min(e.currentStep + 1, seq.steps.length)} / {seq.steps.length}
                                  </td>
                                  <td className="px-2 py-1.5 text-slate-600">
                                    {seq.status === "ACTIVE" ? fmtDate(e.nextStepAt) : "—"}
                                  </td>
                                  <td className="px-2 py-1.5 font-mono tabular-nums">
                                    {e.sentCount}
                                    {e.failedCount > 0 && (
                                      <span className="ml-1 text-red-600">
                                        ({e.failedCount} failed)
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 text-right">
                                    {e.status === "RUNNING" && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void cancelEnrollment(seq.id, e.id)
                                        }
                                        className="text-[10px] font-medium text-red-700 hover:text-red-900"
                                      >
                                        Cancel
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {enrolling && (
        <EnrollDripModal sequenceId={enrolling.id} name={enrolling.name} onClose={() => setEnrolling(null)}
          onEnrolled={({ requested, enrolled }) => {
            setNotice(`Enrollment processed for ${enrolled.toLocaleString()} of ${requested.toLocaleString()} submitted numbers.`);
            void loadEnrollments(enrolling.id);
            setEnrolling(null);
            void refresh();
          }}
        />
      )}

      {showCreate && (
        <CreateDripModal
          onClose={() => setShowCreate(false)}
          onCreated={(id) => {
            setShowCreate(false);
            router.push(`/drip-sequences/${id}/edit`);
          }}
        />
      )}
    </DashboardShell>
  );
}
