"use client";

// Drip sequences dashboard. Lists this tenant's sequences, lets operators
// create + edit them, and surfaces enrollment counts. The detail view
// (enrollments per sequence) is reachable from the row "View" action which
// inlines an expandable enrollments panel.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
      return "bg-emerald-100 text-emerald-800";
    case "DRAFT":
      return "bg-slate-200 text-slate-700";
    case "PAUSED":
      return "bg-amber-100 text-amber-800";
    case "ARCHIVED":
      return "bg-slate-100 text-slate-500";
  }
}

function enrollmentBadge(s: EnrollmentStatus): string {
  switch (s) {
    case "RUNNING":
      return "bg-emerald-100 text-emerald-800";
    case "COMPLETED":
      return "bg-indigo-100 text-indigo-800";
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
  const { user, loading, signOut } = useAuth({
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
  const [enrollmentsById, setEnrollmentsById] = useState<
    Record<string, Enrollment[]>
  >({});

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
    if (user) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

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

  async function deleteSequence(id: string) {
    if (!window.confirm("Delete this campaign? This removes it and its enrollments.")) return;
    try {
      await api.delete(`/api/v1/drip-sequences/${id}`);
      if (expandedId === id) setExpandedId(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to delete campaign.");
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  const q = search.trim().toLowerCase();
  const visible = q
    ? sequences.filter((s) => s.name.toLowerCase().includes(q))
    : sequences;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Drip sequences
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-600">Send a series of approved WhatsApp templates, with a delay between messages, after each contact enrolls.</p>
          <Link href="/dashboard/campaigns" className="mt-2 inline-block text-sm font-semibold text-[#5c52d6] hover:underline">View one-time broadcasts in Campaigns</Link>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="rounded-xl bg-[#5c52d6] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#4e45c4]"
        >
          Create sequence
        </button>
      </header>

      {err && (
        <div role="alert" className="mb-4 flex flex-wrap justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
          <button type="button" onClick={() => void refresh()} className="font-semibold underline">Refresh sequences</button>
        </div>
      )}

      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="mb-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <span className="text-slate-400">🔍</span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search drip sequences"
          placeholder="Search sequences…"
          className="w-full text-sm focus:outline-none"
        />
      </div>

      <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="grid grid-cols-[2fr,1fr,1fr,1fr,1fr] gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3 text-[11px] font-medium uppercase tracking-wide text-slate-400">
          <span>Sequence</span>
          <span className="text-center">Steps</span>
          <span className="text-center">Enrollments</span>
          <span className="text-center">Status</span>
          <span className="text-center">Actions</span>
        </div>
        {busy && <p role="status" className="p-6 text-center text-sm text-slate-600">Loading drip sequences…</p>}
        {visible.length === 0 && !busy && !err && (
          <div className="px-4 py-10 text-center text-sm text-slate-600">
            {q ? "No sequences match your search." : "No drip sequences yet. Create a draft and add approved templates for each step."}
          </div>
        )}
        {visible.length > 0 && (
          <div className="divide-y divide-slate-100">
            {visible.map((seq) => {
              const expanded = expandedId === seq.id;
              const enrollments = enrollmentsById[seq.id];
              return (
                <article key={seq.id} className="px-4 py-3">
                  <div className="grid grid-cols-[2fr,1fr,1fr,1fr,1fr] items-center gap-3">
                    <div className="min-w-0">
                      <button type="button" aria-expanded={expanded} onClick={() => toggleExpand(seq.id)}
                        className="block max-w-full truncate text-left font-semibold text-[#5c52d6] hover:underline">
                        {seq.name}
                      </button>
                      <p className="mt-1 break-words text-xs text-slate-600">
                        {seq.trigger === "TAG_ADDED" ? `Tag added: ${seq.triggerTag}` : seq.trigger === "CONTACT_CREATED" ? "Contact created" : "Manual enrollment"}
                      </p>
                    </div>
                    <div className="text-center">
                      <span className="inline-block min-w-[3rem] rounded-md bg-blue-50 px-3 py-1.5 text-center tabular-nums text-blue-700">
                        {seq.steps.length}
                      </span>
                    </div>
                    <div className="text-center">
                      <span className="inline-block min-w-[3rem] rounded-md bg-emerald-50 px-3 py-1.5 text-center tabular-nums text-emerald-700">
                        {seq._count.enrollments}
                      </span>
                    </div>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          void patchStatus(seq.id, seq.status === "ACTIVE" ? "PAUSED" : "ACTIVE")
                        }
                        disabled={updatingId !== null || seq.status === "ARCHIVED" || (seq.status !== "ACTIVE" && seq.steps.length === 0)}
                        title={seq.steps.length === 0 ? "Add a message step before activating" : undefined}
                        className="rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {updatingId === seq.id ? "Saving…" : seq.status === "ACTIVE" ? "Pause" : seq.status === "PAUSED" ? "Resume" : "Activate"}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <Link
                        href={`/drip-sequences/${seq.id}/edit`}
                        className="rounded-md px-2 py-1 text-xs font-semibold text-[#5c52d6] hover:bg-[#eeecff]"
                      >
                        Edit steps
                      </Link>
                      {seq.status === "ACTIVE" && seq.trigger === "MANUAL" && seq.steps.length > 0 && (
                        <button type="button" onClick={() => setEnrolling(seq)}
                          className="rounded-md px-2 py-1 text-xs font-semibold text-[#5c52d6] hover:bg-[#eeecff]">
                          Enroll contacts
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteSequence(seq.id)}
                        title="Delete"
                        className="grid h-7 w-7 place-items-center rounded-md bg-red-50 text-red-600 hover:bg-red-100"
                      >
                        🗑
                      </button>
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
                              <span className="font-medium">
                                Wait {step.delayHours}h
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
                                <th className="px-2 py-1 font-semibold">Next fire</th>
                                <th className="px-2 py-1 font-semibold">Sent</th>
                                <th className="px-2 py-1 font-semibold">&nbsp;</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {enrollments.map((e) => (
                                <tr key={e.id} className="bg-white">
                                  <td className="px-2 py-1.5">
                                    <Link
                                      href={`/contacts/${e.contact.id}`}
                                      className="font-medium text-emerald-700 hover:text-emerald-800"
                                    >
                                      {e.contact.name}
                                    </Link>
                                    <div className="font-mono text-[10px] text-slate-500">
                                      {e.contact.phoneNumber}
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
                                    {e.currentStep + 1} / {seq.steps.length}
                                  </td>
                                  <td className="px-2 py-1.5 text-slate-600">
                                    {fmtDate(e.nextStepAt)}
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

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: "slate" | "emerald" | "indigo";
}) {
  const map = {
    slate: "border-slate-200 bg-white text-slate-900",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
    indigo: "border-indigo-200 bg-indigo-50 text-indigo-800",
  } as const;
  return (
    <div className={`rounded-lg border p-4 ${map[accent]}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-1 font-mono text-2xl font-semibold">
        {value.toLocaleString()}
      </div>
    </div>
  );
}
