"use client";

// WhatsApp Forms — a Google-Form-style builder with a grouped component palette
// and a live WhatsApp-chat preview. Publishing maps to a Meta WhatsApp Flow.

import { useEffect, useState } from "react";
import { GripVertical } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

type QType =
  | "SHORT_ANSWER"
  | "PARAGRAPH"
  | "MULTIPLE_CHOICE"
  | "CHECKBOXES"
  | "DROPDOWN"
  | "DATE"
  | "NUMBER"
  | "EMAIL"
  | "PHONE"
  | "PASSWORD"
  | "CAPTION";

interface Question {
  id: string;
  type: QType;
  label: string;
  required: boolean;
  placeholder?: string;
  options?: string[];
}
interface Form {
  id: string;
  name: string;
  description: string | null;
  status: string;
  questions: Question[];
  metaFlowId?: string | null;
}

interface AnswerValue {
  label: string;
  value: string | string[];
}
interface FormResponseItem {
  id: string;
  contactName: string | null;
  contactPhone: string | null;
  status: string;
  answers: Record<string, AnswerValue>;
  submittedAt: string | null;
  sentAt: string;
}
interface FormResponsePage {
  items: FormResponseItem[];
  total: number;
  page: number;
  pageSize: number;
}

const TYPE_LABELS: Record<QType, string> = {
  SHORT_ANSWER: "Text input",
  EMAIL: "Email",
  PHONE: "Phone",
  NUMBER: "Number",
  PASSWORD: "Password",
  PARAGRAPH: "Text area",
  CAPTION: "Caption",
  MULTIPLE_CHOICE: "Single choice",
  CHECKBOXES: "Multiple choice",
  DROPDOWN: "Dropdown",
  DATE: "Date",
};
const TYPE_GROUPS: { label: string; types: QType[] }[] = [
  { label: "Input fields", types: ["SHORT_ANSWER", "EMAIL", "PHONE", "NUMBER", "PASSWORD"] },
  { label: "Multi-line & rich", types: ["PARAGRAPH", "CAPTION"] },
  { label: "Selection", types: ["MULTIPLE_CHOICE", "CHECKBOXES", "DROPDOWN", "DATE"] },
];
const CHOICE: QType[] = ["MULTIPLE_CHOICE", "CHECKBOXES", "DROPDOWN"];
const DISPLAY: QType[] = ["CAPTION"];

interface FormStarter {
  label: string;
  summary: string;
  name: string;
  description?: string;
  questions: Omit<Question, "id">[];
}

const FORM_STARTERS: FormStarter[] = [
  {
    label: "Blank form",
    summary: "Add your own questions from scratch.",
    name: "Untitled form",
    questions: [],
  },
  {
    label: "Appointment request",
    summary: "Ask customers when they would like to visit.",
    name: "Appointment request",
    description: "Tell us what you would like to book. Our team will confirm availability.",
    questions: [
      { type: "SHORT_ANSWER", label: "Your name", required: true },
      { type: "SHORT_ANSWER", label: "Service", required: true },
      { type: "DATE", label: "Preferred date", required: true },
      { type: "DROPDOWN", label: "Preferred time", required: false, options: ["Morning", "Afternoon", "Evening"] },
    ],
  },
  {
    label: "Customer feedback",
    summary: "Collect a rating and an optional comment.",
    name: "Customer feedback",
    description: "Tell us how we did and what we could improve.",
    questions: [
      { type: "MULTIPLE_CHOICE", label: "Overall rating", required: true, options: ["Excellent", "Good", "Fair", "Poor"] },
      { type: "PARAGRAPH", label: "Your feedback", required: false },
    ],
  },
  {
    label: "Lead enquiry",
    summary: "Capture a potential customer’s contact details and enquiry.",
    name: "Lead enquiry",
    description: "Tell us what you need so our team can follow up.",
    questions: [
      { type: "SHORT_ANSWER", label: "Your name", required: true },
      { type: "EMAIL", label: "Email address", required: false },
      { type: "PARAGRAPH", label: "Your enquiry", required: true },
    ],
  },
];

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function canEditForm(form: Form) {
  return !form.metaFlowId && (form.status === "DRAFT" || form.status === "PUBLISHED");
}

function formStatusLabel(form: Form) {
  if (form.status === "PUBLISHING") return form.metaFlowId ? "Publication unconfirmed" : "Publishing";
  if (form.status === "PUBLISHED") return form.metaFlowId ? "Published" : "Published locally";
  return form.metaFlowId ? "Linked to Meta" : "Draft";
}

export default function WhatsAppFormsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [forms, setForms] = useState<Form[]>([]);
  const [editing, setEditing] = useState<Form | null>(null);
  const [showStarters, setShowStarters] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [flowJson, setFlowJson] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ questionId: string; overId: string | null } | null>(null);
  const [moveNotice, setMoveNotice] = useState("");
  const [view, setView] = useState<"builder" | "responses">("builder");
  const [sendFor, setSendFor] = useState<Form | null>(null);
  const editorLocked = Boolean(editing && !canEditForm(editing));

  async function refresh() {
    try {
      setErr(null);
      setForms(await api.get<Form[]>("/api/v1/whatsapp-forms"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load forms.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function createForm(starter: FormStarter) {
    if (busy) return;
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      const f = await api.post<Form>("/api/v1/whatsapp-forms", {
        name: starter.name,
        description: starter.description,
        questions: starter.questions,
      });
      setShowStarters(false);
      setEditing(f);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create form.");
    } finally {
      setBusy(false);
    }
  }

  async function duplicateForm(form: Form) {
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      const copy = await api.post<Form>("/api/v1/whatsapp-forms", {
        name: `${form.name.slice(0, 113).trimEnd()} (copy)`,
        description: form.description ?? undefined,
        questions: form.questions,
      });
      setShowStarters(false);
      setEditing(copy);
      setOk("Draft copy created. Existing responses stay on the original form.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to duplicate the form.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this form?")) return;
    try {
      await api.delete(`/api/v1/whatsapp-forms/${id}`);
      if (editing?.id === id) setEditing(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the form.");
    }
  }

  function patchForm(p: Partial<Form>) {
    setEditing((f) => (f ? { ...f, ...p } : f));
  }
  function addQuestion(type: QType) {
    setEditing((f) =>
      f
        ? {
            ...f,
            questions: [
              ...f.questions,
              {
                id: uid(),
                type,
                label: "",
                required: false,
                ...(CHOICE.includes(type) ? { options: ["Option 1"] } : {}),
              },
            ],
          }
        : f,
    );
  }
  function patchQuestion(i: number, p: Partial<Question>) {
    setEditing((f) =>
      f ? { ...f, questions: f.questions.map((q, idx) => (idx === i ? { ...q, ...p } : q)) } : f,
    );
  }
  function moveQuestion(questionId: string, targetId: string | undefined) {
    if (!editing || editorLocked || busy || !targetId || questionId === targetId) return;
    const question = editing.questions.find((entry) => entry.id === questionId);
    const targetIndex = editing.questions.findIndex((entry) => entry.id === targetId);
    if (!question || targetIndex < 0) return;
    setEditing((f) => {
      if (f?.id !== editing.id) return f;
      const qs = [...f.questions];
      const from = qs.findIndex((entry) => entry.id === questionId);
      const to = qs.findIndex((entry) => entry.id === targetId);
      if (from < 0 || to < 0 || from === to) return f;
      const [moved] = qs.splice(from, 1);
      qs.splice(to, 0, moved);
      return { ...f, questions: qs };
    });
    setMoveNotice(`${question.label.trim() || "Field"} moved to position ${targetIndex + 1}.`);
  }
  function removeQuestion(i: number) {
    setEditing((f) => (f ? { ...f, questions: f.questions.filter((_, idx) => idx !== i) } : f));
  }
  function changeType(i: number, type: QType) {
    patchQuestion(i, {
      type,
      options: CHOICE.includes(type) ? editing?.questions[i].options ?? ["Option 1"] : undefined,
    });
  }

  async function save(publish = false) {
    if (!editing || !canEditForm(editing)) return;
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      const saved = await api.patch<Form>(`/api/v1/whatsapp-forms/${editing.id}`, {
        name: editing.name,
        description: editing.description || null,
        questions: editing.questions,
      });
      setEditing(saved);
      if (publish) {
        const pub = await api.post<Form>(`/api/v1/whatsapp-forms/${editing.id}/publish`, {});
        setEditing(pub);
        setOk(pub.metaFlowId ? "Form published to WhatsApp." : "Form published locally. Connect WhatsApp and publish again to send it.");
      } else {
        setOk("Saved.");
      }
      await refresh();
    } catch (e) {
      if (e instanceof ApiClientError && (e.status === 409 || (publish && e.status >= 500))) {
        const latest = await api.get<Form>(`/api/v1/whatsapp-forms/${editing.id}`).catch(() => null);
        if (latest && !canEditForm(latest)) {
          setEditing((current) => current?.id === latest.id ? latest : current);
        }
      }
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the form.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest(form: Form, phoneNumber: string) {
    setErr(null);
    setOk(null);
    try {
      await api.post(`/api/v1/whatsapp-forms/${form.id}/send`, { phoneNumber });
      setOk(`Form sent to ${phoneNumber}.`);
      setSendFor(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to send the form.");
    }
  }

  async function viewFlowJson() {
    if (!editing || busy) return;
    setErr(null);
    setBusy(true);
    try {
      const path = `/api/v1/whatsapp-forms/${editing.id}/flow-json`;
      const json = canEditForm(editing)
        ? await api.post<unknown>(path, {
            name: editing.name,
            description: editing.description || null,
            questions: editing.questions,
          })
        : await api.get<unknown>(path);
      setFlowJson(JSON.stringify(json, null, 2));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to generate Flow JSON.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      {err && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {ok && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {ok}
        </div>
      )}

      {!editing ? (
        <>
          <header className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row">
            <div>
              <h1 className="text-2xl font-semibold text-slate-950">WhatsApp Forms</h1>
              <p className="max-w-2xl text-sm text-slate-500">
                Build interactive forms (like Google Forms) that customers fill out inside WhatsApp.
              </p>
            </div>
            {view === "builder" && (
              <button
                type="button"
                aria-expanded={showStarters}
                aria-controls="whatsapp-form-starters"
                onClick={() => setShowStarters(!showStarters)}
                disabled={busy}
                className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                New form
              </button>
            )}
          </header>

          <div className="mb-5 flex gap-1 border-b border-slate-200">
            {(["builder", "responses"] as const).map((v) => (
              <button
                key={v}
                onClick={() => {
                  setView(v);
                  if (v === "responses") setShowStarters(false);
                }}
                disabled={busy}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium capitalize ${
                  view === v
                    ? "border-emerald-600 text-emerald-700"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                }`}
              >
                {v === "builder" ? "Builder" : "Responses"}
              </button>
            ))}
          </div>

          {view === "builder" && showStarters && (
            <section
              id="whatsapp-form-starters"
              aria-labelledby="whatsapp-form-starters-title"
              aria-busy={busy}
              className="mb-6 rounded-lg border border-slate-200 bg-white p-4 sm:p-5"
            >
              <h2 id="whatsapp-form-starters-title" className="font-semibold text-slate-900">
                Start a new draft
              </h2>
              <p className="mt-1 text-sm text-slate-600">Choose a blank form or start with editable questions.</p>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {FORM_STARTERS.map((starter) => (
                  <li key={starter.label}>
                    <button
                      type="button"
                      onClick={() => void createForm(starter)}
                      disabled={busy}
                      className="h-full w-full rounded-lg border border-slate-200 px-4 py-3 text-start hover:border-emerald-500 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60"
                    >
                      <span className="block text-sm font-semibold text-slate-900">{starter.label}</span>
                      <span className="mt-1 block text-sm text-slate-600">{starter.summary}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {view === "builder" ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {forms.map((f) => (
                <div key={f.id} className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-medium text-slate-900">{f.name}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        f.status === "PUBLISHED" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {formStatusLabel(f)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">{f.questions.length} fields</p>
                  {f.status === "PUBLISHED" && !f.metaFlowId && (
                    <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
                      Published locally — connect the WhatsApp Business API to send.
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                    <button onClick={() => setEditing(f)} disabled={busy} className="text-emerald-700 hover:underline disabled:opacity-60">
                      {canEditForm(f) ? "Edit" : "View"}
                    </button>
                    {!canEditForm(f) && (
                      <button onClick={() => void duplicateForm(f)} disabled={busy} className="text-emerald-700 hover:underline disabled:opacity-60">
                        Duplicate to edit
                      </button>
                    )}
                    {f.status === "PUBLISHED" && f.metaFlowId && (
                      <button onClick={() => setSendFor(f)} className="text-slate-700 hover:underline">
                        Send test
                      </button>
                    )}
                    {canEditForm(f) && (
                      <button onClick={() => remove(f.id)} className="text-red-600 hover:underline">
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {forms.length === 0 && (
                <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
                  No forms yet. Create one to collect structured replies inside WhatsApp.
                </div>
              )}
            </div>
          ) : (
            <ResponsesPanel forms={forms} />
          )}
        </>
      ) : (
        <div>
          <div className="mb-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <button
              onClick={() => {
                setEditing(null);
                setDrag(null);
                setMoveNotice("");
              }}
              disabled={busy}
              className="text-sm text-slate-500 hover:underline disabled:opacity-60"
            >
              ← All forms
            </button>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <button
                onClick={viewFlowJson}
                disabled={busy}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Flow JSON
              </button>
              {editorLocked ? (
                <button
                  onClick={() => void duplicateForm(editing)}
                  disabled={busy}
                  className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  Duplicate to edit
                </button>
              ) : (
                <>
                  <button
                    onClick={() => save(false)}
                    disabled={busy}
                    className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Save draft
                  </button>
                  <button
                    onClick={() => save(true)}
                    disabled={busy}
                    className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    Publish
                  </button>
                </>
              )}
            </div>
          </div>

          {editorLocked && (
            <div className="mb-4 rounded-md border border-slate-200 bg-white p-3 text-sm text-slate-600">
              {editing.status === "PUBLISHING" && editing.metaFlowId ? (
                <p>Meta did not confirm publication. Check Flow ID {editing.metaFlowId} in WhatsApp Manager. Duplicate this form to edit a draft.</p>
              ) : editing.status === "PUBLISHING" ? (
                <p>This form is locked while publication is pending. Refresh for the latest status, or duplicate it to edit a draft.</p>
              ) : (
                <p>This form is linked to Meta. Duplicate it to edit a draft and keep the original questions and responses together.</p>
              )}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr),340px]">
            {/* builder column */}
            <fieldset disabled={editorLocked || busy} className="min-w-0">
              <p role="status" className="sr-only">{moveNotice}</p>
              <div className="mb-4 rounded-lg border border-slate-200 border-t-4 border-t-emerald-600 bg-white p-5">
                <input
                  value={editing.name}
                  onChange={(e) => patchForm({ name: e.target.value })}
                  placeholder="Form title"
                  className="block w-full border-0 border-b border-transparent px-0 text-xl font-semibold text-slate-900 focus:border-slate-300 focus:outline-none focus:ring-0"
                />
                <input
                  value={editing.description ?? ""}
                  onChange={(e) => patchForm({ description: e.target.value })}
                  placeholder="Form description (optional)"
                  className="mt-2 block w-full border-0 border-b border-transparent px-0 text-sm text-slate-500 focus:border-slate-300 focus:outline-none focus:ring-0"
                />
              </div>

              {editing.questions.map((q, i) => (
                <div
                  key={q.id}
                  role="group"
                  aria-label={`Field ${i + 1}`}
                  onDragOver={(event) => {
                    if (!drag || editorLocked || busy || drag.questionId === q.id) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (drag.overId !== q.id) setDrag({ ...drag, overId: q.id });
                  }}
                  onDragLeave={(event) => {
                    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                    setDrag((current) => current?.overId === q.id ? { ...current, overId: null } : current);
                  }}
                  onDrop={(event) => {
                    if (!drag || editorLocked || busy) return;
                    event.preventDefault();
                    if (event.dataTransfer.getData("text/plain") === drag.questionId) {
                      moveQuestion(drag.questionId, q.id);
                    }
                    setDrag(null);
                  }}
                  className={`mb-3 rounded-lg border bg-white p-4 ${
                    drag?.overId === q.id ? "border-emerald-500 ring-2 ring-emerald-100" : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row">
                    {!editorLocked && (
                      <span
                        draggable={!busy}
                        data-testid="form-field-drag-handle"
                        title="Drag to reorder"
                        aria-hidden="true"
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/plain", q.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDrag({ questionId: q.id, overId: null });
                        }}
                        onDragEnd={() => setDrag(null)}
                        className="hidden w-7 shrink-0 cursor-grab items-center justify-center self-stretch rounded-md text-slate-500 hover:bg-slate-100 active:cursor-grabbing sm:flex"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                    )}
                    <input
                      value={q.label}
                      onChange={(e) => patchQuestion(i, { label: e.target.value })}
                      aria-label={`Field ${i + 1} label`}
                      placeholder={DISPLAY.includes(q.type) ? "Caption text" : `Question ${i + 1}`}
                      className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <select
                      value={q.type}
                      onChange={(e) => changeType(i, e.target.value as QType)}
                      aria-label={`Field ${i + 1} type`}
                      className="w-full shrink-0 rounded-md border border-slate-300 px-2 py-2 text-sm sm:w-40"
                    >
                      {TYPE_GROUPS.map((g) => (
                        <optgroup key={g.label} label={g.label}>
                          {g.types.map((t) => (
                            <option key={t} value={t}>
                              {TYPE_LABELS[t]}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  {CHOICE.includes(q.type) && (
                    <div className="mt-3 space-y-2 pl-1">
                      {(q.options ?? []).map((opt, oi) => (
                        <div key={oi} className="flex items-center gap-2">
                          <span className="text-slate-400">•</span>
                          <input
                            value={opt}
                            onChange={(e) =>
                              patchQuestion(i, {
                                options: (q.options ?? []).map((o, idx) => (idx === oi ? e.target.value : o)),
                              })
                            }
                            className="flex-1 rounded-md border border-slate-200 px-2 py-1 text-sm"
                          />
                          <button
                            onClick={() =>
                              patchQuestion(i, { options: (q.options ?? []).filter((_, idx) => idx !== oi) })
                            }
                            className="text-xs text-red-600 hover:underline"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                      <button
                        onClick={() =>
                          patchQuestion(i, {
                            options: [...(q.options ?? []), `Option ${(q.options?.length ?? 0) + 1}`],
                          })
                        }
                        className="text-xs font-medium text-emerald-700 hover:underline"
                      >
                        + Add option
                      </button>
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                    {DISPLAY.includes(q.type) ? (
                      <span className="text-slate-400">Display text — not collected</span>
                    ) : (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={q.required}
                          onChange={(e) => patchQuestion(i, { required: e.target.checked })}
                          className="rounded border-slate-300"
                        />
                        Required
                      </label>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => moveQuestion(q.id, editing.questions[i - 1]?.id)}
                        disabled={i === 0}
                        aria-label={`Move ${q.label.trim() || `field ${i + 1}`} up`}
                        className="min-h-8 min-w-8 rounded-md border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-30"
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => moveQuestion(q.id, editing.questions[i + 1]?.id)}
                        disabled={i === editing.questions.length - 1}
                        aria-label={`Move ${q.label.trim() || `field ${i + 1}`} down`}
                        className="min-h-8 min-w-8 rounded-md border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-30"
                      >
                        ↓
                      </button>
                      <button onClick={() => removeQuestion(i)} className="text-red-600 hover:underline">
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* grouped component palette */}
              <div className="rounded-lg border border-dashed border-slate-300 bg-white p-3">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Add a field</p>
                <div className="space-y-3">
                  {TYPE_GROUPS.map((g) => (
                    <div key={g.label}>
                      <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-400">{g.label}</p>
                      <div className="flex flex-wrap gap-2">
                        {g.types.map((t) => (
                          <button
                            key={t}
                            onClick={() => addQuestion(t)}
                            className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                          >
                            + {TYPE_LABELS[t]}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </fieldset>

            {/* live WhatsApp preview */}
            <section aria-label="WhatsApp form preview">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">● Live preview</p>
              <div className="overflow-hidden rounded-xl border border-slate-300 shadow-sm lg:sticky lg:top-4">
                <div className="flex items-center gap-2 bg-emerald-600 px-3 py-2 text-white">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-sm font-bold">
                    W
                  </div>
                  <div className="leading-tight">
                    <div className="text-sm font-semibold">{editing.name || "WhatsApp Business"}</div>
                    <div className="text-[10px] opacity-80">online</div>
                  </div>
                </div>
                <div className="space-y-2 bg-[#e5ddd5] p-3">
                  <div className="max-w-[85%] rounded-lg rounded-tl-none bg-white p-2 text-sm text-slate-700 shadow-sm">
                    {editing.description || "Hi! Please fill out the form below."}
                  </div>
                  <div className="rounded-lg bg-white p-3 shadow-sm">
                    <p className="mb-2 text-sm font-semibold text-slate-900">{editing.name || "Form"}</p>
                    {editing.questions.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-400">Add fields to preview</p>
                    ) : (
                      <div className="space-y-3">
                        {editing.questions.map((q) => (
                          <PreviewField key={q.id} q={q} />
                        ))}
                        <button className="mt-1 w-full rounded-md bg-emerald-600 py-1.5 text-xs font-semibold text-white">
                          Submit
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {sendFor && (
        <SendTestModal
          form={sendFor}
          onClose={() => setSendFor(null)}
          onSend={(phone) => sendTest(sendFor, phone)}
        />
      )}

      {flowJson !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setFlowJson(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="whatsapp-form-json-title"
            className="max-h-[80vh] w-full max-w-2xl overflow-auto rounded-lg bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 id="whatsapp-form-json-title" className="font-medium text-slate-900">Meta WhatsApp Flow JSON</h3>
              <button onClick={() => setFlowJson(null)} className="text-sm text-slate-500 hover:underline">
                Close
              </button>
            </div>
            <p className="mb-2 text-xs text-slate-500">
              {editorLocked ? "Generated from the saved form." : "Generated from your current draft. Previewing does not save or publish it."}
            </p>
            <pre className="overflow-auto rounded bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">
              {flowJson}
            </pre>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

// Responses tab: pick a form, view its submissions in a per-question table.
function ResponsesPanel({ forms }: { forms: Form[] }) {
  const [formId, setFormId] = useState<string>("");
  const [data, setData] = useState<FormResponsePage | null>(null);
  const [page, setPage] = useState(1);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const selected = forms.find((f) => f.id === formId);

  useEffect(() => {
    // Default to the first form once forms load.
    if (!formId && forms.length) setFormId(forms[0].id);
  }, [forms, formId]);

  useEffect(() => {
    if (!formId) return;
    let cancelled = false;
    setLoading(true);
    setLoadErr(null);
    api
      .get<FormResponsePage>(`/api/v1/whatsapp-forms/${formId}/responses?page=${page}&pageSize=25`)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setLoadErr(e instanceof ApiClientError ? e.message : "Unable to load responses.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [formId, page]);

  function renderValue(v: AnswerValue | undefined): string {
    if (!v) return "—";
    return Array.isArray(v.value) ? v.value.join(", ") : v.value;
  }

  if (forms.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
        Create and publish a form first, then send it to collect responses.
      </div>
    );
  }

  const questions = selected?.questions ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <select
          value={formId}
          onChange={(e) => {
            setPage(1);
            setFormId(e.target.value);
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {forms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {data && <span className="text-sm text-slate-500">{data.total} responses</span>}
      </div>

      {loadErr && (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{loadErr}</div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Contact</th>
              <th className="px-3 py-2 font-medium">Submitted</th>
              {questions
                .filter((q) => q.type !== "CAPTION")
                .map((q) => (
                  <th key={q.id} className="px-3 py-2 font-medium">
                    {q.label || q.type}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={questions.length + 2} className="px-3 py-6 text-center text-slate-400">
                  Loading…
                </td>
              </tr>
            ) : data && data.items.length > 0 ? (
              data.items.map((r) => (
                <tr key={r.id} className="text-slate-700">
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="font-medium text-slate-900">{r.contactName || r.contactPhone || "—"}</div>
                    {r.contactName && r.contactPhone && (
                      <div className="text-xs text-slate-400">{r.contactPhone}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                    {r.submittedAt ? new Date(r.submittedAt).toLocaleString() : (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-400">awaiting</span>
                    )}
                  </td>
                  {questions
                    .filter((q) => q.type !== "CAPTION")
                    .map((q) => (
                      <td key={q.id} className="px-3 py-2">
                        {renderValue(r.answers[q.id])}
                      </td>
                    ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={questions.length + 2} className="px-3 py-6 text-center text-slate-400">
                  No responses yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && totalPages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="text-slate-500">
            {page} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

// Small modal to send a published form to a phone number for testing.
function SendTestModal({
  form,
  onClose,
  onSend,
}: {
  form: Form;
  onClose: () => void;
  onSend: (phone: string) => void;
}) {
  const [phone, setPhone] = useState("");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 font-medium text-slate-900">Send “{form.name}”</h3>
        <p className="mb-3 text-xs text-slate-500">
          Enter a WhatsApp number (with country code) to send this form as an interactive message.
        </p>
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="+15551234567"
          className="mb-4 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
          <button
            onClick={() => onSend(phone.trim())}
            disabled={!/^\+?\d{7,15}$/.test(phone.trim())}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}

// One field as it would render inside the WhatsApp form card.
function PreviewField({ q }: { q: Question }) {
  const label = q.label || "Untitled";
  if (q.type === "CAPTION") {
    return <p className="text-xs text-slate-400">{q.label || "Caption text"}</p>;
  }
  const head = (
    <p className="mb-1 text-xs font-medium text-slate-700">
      {label}
      {q.required && <span className="text-red-500"> *</span>}
    </p>
  );
  const box = (text: string) => (
    <div className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-400">{text}</div>
  );
  if (q.type === "MULTIPLE_CHOICE" || q.type === "CHECKBOXES") {
    return (
      <div>
        {head}
        <div className="space-y-1">
          {(q.options ?? []).map((o, i) => (
            <div key={i} className="flex items-center gap-2 text-xs text-slate-600">
              <span
                className={`inline-block h-3 w-3 border border-slate-300 ${
                  q.type === "CHECKBOXES" ? "rounded-sm" : "rounded-full"
                }`}
              />
              {o}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div>
      {head}
      {q.type === "PARAGRAPH"
        ? box("Long answer…")
        : q.type === "DROPDOWN"
          ? box("Select…  ▾")
          : q.type === "DATE"
            ? box("dd / mm / yyyy")
            : box(q.placeholder || (q.type === "PASSWORD" ? "••••••" : "Type here…"))}
    </div>
  );
}
