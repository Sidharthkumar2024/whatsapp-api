"use client";

// WhatsApp Forms — a Google-Form-style builder with a grouped component palette
// and a live WhatsApp-chat preview. Publishing maps to a Meta WhatsApp Flow.

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ClipboardList, Copy, Download, FileCode2, GripVertical, LayoutTemplate, Plus, Search, Send, Settings, Trash2 } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { BLANK_FORM_STARTER, FORM_STARTER_CATEGORIES, FORM_STARTERS, type FormStarter } from "../../src/lib/formStarters";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

const formAction = "nx-workspace-button min-h-10 rounded-xl px-3.5";
const formSurface = "rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)]";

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
  contactAttributeId?: string;
}
type ContactAttribute = { id: string; label: string; type: string };
interface FormScreen {
  id: string;
  title: string;
  buttonLabel?: string;
  questions: Question[];
}
interface Form {
  id: string;
  name: string;
  description: string | null;
  status: string;
  questions: Question[];
  screens?: FormScreen[];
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
const CONTACT_TARGET_TYPES: Partial<Record<QType, string[]>> = {
  SHORT_ANSWER: ["TEXT", "LINK"],
  PARAGRAPH: ["TEXT"],
  EMAIL: ["TEXT"],
  PHONE: ["TEXT"],
  NUMBER: ["NUMBER"],
  DATE: ["DATE"],
  MULTIPLE_CHOICE: ["TEXT", "LIST", "CHECKBOX"],
  DROPDOWN: ["TEXT", "LIST", "CHECKBOX"],
};

function canMapContactField(question: Question, attribute: ContactAttribute) {
  if (attribute.type === "CHECKBOX" && !["true", "false"].every((value) =>
    question.options?.some((option) => option.trim().toLowerCase() === value),
  )) return false;
  return CONTACT_TARGET_TYPES[question.type]?.includes(attribute.type) ?? false;
}

const MAX_SCREENS = 10;
const MAX_FIELDS = 50;


function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function screensFor(form: Form) {
  return form.screens ?? [{ id: "FORM", title: (form.name || "Form").slice(0, 30), questions: form.questions }];
}

function withScreens(form: Form, screens: FormScreen[]) {
  return { ...form, screens, questions: screens.flatMap(({ questions }) => questions) };
}

function formFields(form: Form) {
  return form.screens ? { screens: form.screens } : { questions: form.questions };
}

function canEditForm(form: Form) {
  return !form.metaFlowId && (form.status === "DRAFT" || form.status === "PUBLISHED");
}

function formStatusLabel(form: Form) {
  if (form.status === "PUBLISHING") return form.metaFlowId ? "Publication unconfirmed" : "Publishing";
  if (form.status === "PUBLISHED") return form.metaFlowId ? "Published" : "Published locally";
  return form.metaFlowId ? "Linked to Meta" : "Draft";
}

function FormStatus({ form }: { form: Form }) {
  return (
    <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${form.status === "PUBLISHED" ? "bg-emerald-50 text-emerald-800" : "bg-[#eef2f0] text-slate-600"}`}>
      {formStatusLabel(form)}
    </span>
  );
}

export default function WhatsAppFormsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [forms, setForms] = useState<Form[]>([]);
  const [editing, setEditing] = useState<Form | null>(null);
  const [showStarters, setShowStarters] = useState(false);
  const [starterQuery, setStarterQuery] = useState("");
  const [starterCategory, setStarterCategory] = useState<"All" | (typeof FORM_STARTER_CATEGORIES)[number]>("All");
  const starterSearch = starterQuery.trim().toLowerCase();
  const matchingStarters = FORM_STARTERS.filter((starter) => (starterCategory === "All" || starter.category === starterCategory) &&
    `${starter.label} ${starter.summary} ${starter.category}`.toLowerCase().includes(starterSearch));
  // Import from WhatsApp (ADR-076): flows in the connected account.
  const [metaFlows, setMetaFlows] = useState<{ configured: boolean; flows: Array<{ id: string; name: string; status: string }> } | null>(null);
  const createInFlight = useRef(false);
  const [showImport, setShowImport] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [flowJson, setFlowJson] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ questionId: string; overId: string | null } | null>(null);
  const [moveNotice, setMoveNotice] = useState("");
  const [editorTab, setEditorTab] = useState<"build" | "json" | "settings" | "responses">("build");
  const [sendFor, setSendFor] = useState<Form | null>(null);
  const [screenIndex, setScreenIndex] = useState(0);
  const [contactAttributes, setContactAttributes] = useState<ContactAttribute[] | null>(null);
  const [contactAttributesError, setContactAttributesError] = useState(false);
  const editorLocked = Boolean(editing && !canEditForm(editing));
  const screens = editing ? screensFor(editing) : [];
  const screen = screens[screenIndex];
  const fields = screen?.questions ?? [];
  const nextScreen = screens[screenIndex + 1];
  const footerLabel = screen?.buttonLabel || (nextScreen ? "Continue" : "Submit");
  const mappingInUse = new Set(editing?.questions.flatMap((question) => question.contactAttributeId ?? []) ?? []);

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

  async function loadContactAttributes() {
    setContactAttributesError(false);
    try {
      setContactAttributes(await api.get<ContactAttribute[]>("/api/v1/custom-attributes?appliesTo=CONTACT"));
    } catch {
      setContactAttributesError(true);
    }
  }

  function openEditor(form: Form) {
    setEditing(form);
    setScreenIndex(0);
    setEditorTab("build");
    setFlowJson(null);
    setDrag(null);
    setMoveNotice("");
  }

  async function createForm(starter: FormStarter) {
    if (busy || createInFlight.current) return;
    createInFlight.current = true;
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      const f = await api.post<Form>("/api/v1/whatsapp-forms", {
        name: starter.name,
        description: starter.description,
        ...(starter.screens ? { screens: starter.screens } : { questions: starter.questions }),
      });
      setShowImport(false);
      setShowStarters(false);
      openEditor(f);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create form.");
    } finally {
      createInFlight.current = false;
      setBusy(false);
    }
  }

  function openStarterLibrary() {
    setShowImport(false);
    setStarterQuery("");
    setStarterCategory("All");
    setShowStarters(true);
  }

  async function openImport() {
    const next = !showImport;
    setShowImport(next);
    setShowStarters(false);
    if (!next) return;
    setErr(null);
    setMetaFlows(null);
    try {
      setMetaFlows(await api.get("/api/v1/whatsapp-forms/meta-flows"));
    } catch (e) {
      setShowImport(false);
      setErr(e instanceof ApiClientError ? e.message : "Unable to load flows from WhatsApp.");
    }
  }

  async function importFlow(metaFlowId: string) {
    if (busy) return;
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      const { form, skipped } = await api.post<{ form: Form; skipped: string[] }>("/api/v1/whatsapp-forms/import", { metaFlowId });
      setShowImport(false);
      openEditor(form);
      setOk(skipped.length
        ? `Imported as a new draft. Left out because the editor can't handle them: ${skipped.join("; ")}.`
        : "Imported as a new draft. Publish it to use it; the original flow on WhatsApp is not changed.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to import this flow.");
    } finally {
      setBusy(false);
    }
  }

  async function duplicateForm(form: Form) {
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      const clearMappings = (questions: Question[]) => questions.map((question) => ({ ...question, contactAttributeId: undefined }));
      const draft = {
        ...form,
        questions: clearMappings(form.questions),
        screens: form.screens?.map((screen) => ({ ...screen, questions: clearMappings(screen.questions) })),
      };
      const copy = await api.post<Form>("/api/v1/whatsapp-forms", {
        name: `${form.name.slice(0, 113).trimEnd()} (copy)`,
        description: form.description ?? undefined,
        ...formFields(draft),
      });
      setShowStarters(false);
      openEditor(copy);
      setOk(form.questions.some((question) => question.contactAttributeId)
        ? "Draft copy created. Select contact mappings for this copy. Existing responses stay on the original form."
        : "Draft copy created. Existing responses stay on the original form.");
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

  function selectScreen(index: number) {
    setScreenIndex(index);
    setDrag(null);
    setMoveNotice("");
  }

  function patchScreen(patch: Partial<FormScreen>) {
    setEditing((form) => form ? withScreens(form, screensFor(form).map((item, index) => (
      index === screenIndex ? { ...item, ...patch } : item
    ))) : form);
  }

  function addScreen() {
    if (!editing || screens.length >= MAX_SCREENS) return;
    const usedIds = new Set(screens.map(({ id }) => id));
    const suffix = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find((letter) => !usedIds.has(`SCREEN_${letter}`));
    setEditing(withScreens(editing, [...screens, {
      id: `SCREEN_${suffix}`,
      title: `Screen ${screens.length + 1}`,
      questions: [],
    }]));
    selectScreen(screens.length);
  }

  function moveScreen(target: number) {
    if (!editing || target < 0 || target >= screens.length) return;
    const reordered = [...screens];
    const [moved] = reordered.splice(screenIndex, 1);
    reordered.splice(target, 0, moved);
    setEditing(withScreens(editing, reordered));
    selectScreen(target);
  }

  function removeScreen() {
    if (!editing || screens.length <= 1) return;
    if (fields.length && !confirm("Delete this screen and its fields?")) return;
    setEditing(withScreens(editing, screens.filter((_, index) => index !== screenIndex)));
    selectScreen(Math.min(screenIndex, screens.length - 2));
  }

  function updateFields(update: (questions: Question[]) => Question[]) {
    setEditing((form) => {
      if (!form) return form;
      if (!form.screens) return { ...form, questions: update(form.questions) };
      return withScreens(form, form.screens.map((item, index) => (
        index === screenIndex ? { ...item, questions: update(item.questions) } : item
      )));
    });
  }

  function addQuestion(type: QType) {
    if (!editing || editing.questions.length >= MAX_FIELDS) return;
    const question = { id: uid(), type, label: "", required: false, ...(CHOICE.includes(type) ? { options: ["Option 1"] } : {}) };
    updateFields((questions) => [...questions, question]);
  }
  function patchQuestion(i: number, p: Partial<Question>) {
    updateFields((questions) => questions.map((q, idx) => (idx === i ? { ...q, ...p } : q)));
  }
  function moveQuestion(questionId: string, targetId: string | undefined) {
    if (!editing || editorLocked || busy || !targetId || questionId === targetId) return;
    const question = fields.find((entry) => entry.id === questionId);
    const targetIndex = fields.findIndex((entry) => entry.id === targetId);
    if (!question || targetIndex < 0) return;
    updateFields((questions) => {
      const qs = [...questions];
      const from = qs.findIndex((entry) => entry.id === questionId);
      const to = qs.findIndex((entry) => entry.id === targetId);
      if (from < 0 || to < 0 || from === to) return questions;
      const [moved] = qs.splice(from, 1);
      qs.splice(to, 0, moved);
      return qs;
    });
    setMoveNotice(`${question.label.trim() || "Field"} moved to position ${targetIndex + 1}.`);
  }
  function removeQuestion(i: number) {
    updateFields((questions) => questions.filter((_, idx) => idx !== i));
  }
  function changeType(i: number, type: QType) {
    patchQuestion(i, {
      type,
      options: CHOICE.includes(type) ? fields[i]?.options ?? ["Option 1"] : undefined,
      contactAttributeId: undefined,
    });
  }

  function updateContactMapping(screenIndex: number, questionIndex: number, contactAttributeId?: string) {
    const update = (questions: Question[]) => questions.map((question, index) => (
      index === questionIndex ? { ...question, contactAttributeId } : question
    ));
    setEditing((form) => {
      if (!form) return form;
      if (!form.screens) return { ...form, questions: update(form.questions) };
      return withScreens(form, form.screens.map((screen, index) => (
        index === screenIndex ? { ...screen, questions: update(screen.questions) } : screen
      )));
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
        ...formFields(editing),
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
    await api.post(`/api/v1/whatsapp-forms/${form.id}/send`, { phoneNumber });
    setOk(`Form sent to ${phoneNumber}.`);
    setSendFor(null);
  }

  async function viewFlowJson() {
    if (!editing || busy) return;
    setEditorTab("json");
    setFlowJson(null);
    setErr(null);
    setBusy(true);
    try {
      const path = `/api/v1/whatsapp-forms/${editing.id}/flow-json`;
      const json = canEditForm(editing)
        ? await api.post<unknown>(path, {
            name: editing.name,
            description: editing.description || null,
            ...formFields(editing),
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
          <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div>
              <h1 className="text-xl font-semibold text-[var(--nx-text)] sm:text-2xl">WhatsApp Forms</h1>
              <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">
                Create interactive forms for customers to fill out in WhatsApp.
              </p>
            </div>
            <div role="group" aria-label="Form actions" className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void createForm(BLANK_FORM_STARTER)}
              disabled={busy}
              className={`${formAction} nx-workspace-button-primary`}
            >
              <Plus size={15} aria-hidden="true" />
              New form
            </button>
            <button
              type="button"
              aria-expanded={showStarters}
              aria-controls={showStarters ? "whatsapp-form-starters" : undefined}
              onClick={showStarters ? () => setShowStarters(false) : openStarterLibrary}
              disabled={busy}
              className={formAction}
            >
              <LayoutTemplate size={15} aria-hidden="true" />
              Form library
            </button>
            <button
              type="button"
              aria-expanded={showImport}
              aria-controls="whatsapp-form-import"
              onClick={() => void openImport()}
              disabled={busy}
              className={formAction}
            >
              <Download size={15} aria-hidden="true" />
              Import from WhatsApp
            </button>
            </div>
          </header>

          {showImport && (
            <section id="whatsapp-form-import" aria-busy={!metaFlows || busy} className={`mb-4 p-3.5 ${formSurface}`}>
              <h2 className="font-semibold text-slate-900">Import a flow from WhatsApp</h2>
              <p className="mt-1 text-sm text-slate-600">
                Copies a flow from your WhatsApp account into a new draft you can edit here. The original flow on WhatsApp is not changed.
              </p>
              {!metaFlows ? (
                <p className="mt-3 text-sm text-slate-500" role="status">Loading flows from WhatsApp…</p>
              ) : !metaFlows.configured ? (
                <p className="mt-3 text-sm text-slate-600">Connect your WhatsApp number on WhatsApp setup first.</p>
              ) : metaFlows.flows.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">No flows found in your WhatsApp account.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {metaFlows.flows.map((flow) => {
                    const linked = forms.some((f) => f.metaFlowId === flow.id);
                    return (
                      <li key={flow.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-semibold text-slate-900">{flow.name}</span>
                          <span className="text-xs text-slate-500">{flow.status.toLowerCase()}{linked ? " · already made here" : ""}</span>
                        </span>
                        <button type="button" disabled={busy} onClick={() => void importFlow(flow.id)} className="nx-workspace-button min-h-9">
                          Import
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {showStarters && (
            <section
              id="whatsapp-form-starters"
              aria-labelledby="whatsapp-form-starters-title"
              aria-busy={busy}
              className={`mb-4 p-3.5 ${formSurface}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="whatsapp-form-starters-title" className="font-semibold text-[var(--nx-text)]">Form template library</h2>
                <label className="relative w-full sm:max-w-xs">
                  <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-[var(--nx-muted)]" />
                  <input type="search" aria-label="Search form templates" placeholder="Search form templates" value={starterQuery}
                    onChange={(event) => setStarterQuery(event.target.value)} className="nx-workspace-field min-h-10 w-full !pl-9" />
                </label>
              </div>
              <div role="group" aria-label="Form template categories" className="mt-3 flex flex-wrap gap-1.5">
                {(["All", ...FORM_STARTER_CATEGORIES] as const).map((category) => (
                  <button key={category} type="button" aria-pressed={starterCategory === category} onClick={() => setStarterCategory(category)}
                    className={`nx-workspace-button rounded-full ${starterCategory === category ? "!border-[var(--nx-control-selected-border)] !bg-[var(--nx-control-selected)] !text-[var(--nx-text)]" : ""}`}>
                    {category}
                  </button>
                ))}
              </div>
              {matchingStarters.length === 0 && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">No form templates match your search.</p>}
              <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {matchingStarters.map((starter) => {
                  const fieldCount = starter.questions?.length ?? starter.screens?.reduce((count, item) => count + item.questions.length, 0) ?? 0;
                  const screenCount = starter.screens?.length ?? 1;
                  return (
                    <li key={starter.label}>
                      <button
                        type="button"
                        onClick={() => void createForm(starter)}
                        disabled={busy}
                        className="flex h-full w-full flex-col rounded-[14px] border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 text-start transition-colors hover:border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)] active:border-[var(--nx-control-selected-border)] active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-60"
                      >
                        <span className="block text-sm font-semibold text-[var(--nx-text)]">{starter.label}</span>
                        <span className="mt-1 block text-xs text-[var(--nx-muted)]">{starter.summary}</span>
                        <span className="mt-auto pt-2 text-xs font-medium text-[var(--nx-muted)]">{fieldCount} fields · {screenCount} {screenCount === 1 ? "screen" : "screens"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {forms.map((f) => (
                <article key={f.id} className={`min-w-0 p-3.5 ${formSurface}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
                        <ClipboardList size={16} aria-hidden="true" />
                      </span>
                      <h2 className="min-w-0 break-words text-sm font-semibold text-[var(--nx-text)]">{f.name}</h2>
                    </div>
                    <FormStatus form={f} />
                  </div>
                  <p className="mt-2 text-sm text-[var(--nx-muted)]">
                    {f.questions.length} {f.questions.length === 1 ? "field" : "fields"}
                    {f.screens && f.screens.length > 1 && ` · ${f.screens.length} screens`}
                  </p>
                  {f.status === "PUBLISHED" && !f.metaFlowId && (
                    <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
                      Published locally — connect the WhatsApp Business API to send.
                    </p>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => openEditor(f)} disabled={busy} className={formAction}>
                      {canEditForm(f) ? "Edit" : "View"}
                    </button>
                    {!canEditForm(f) && (
                      <button type="button" onClick={() => void duplicateForm(f)} disabled={busy} className={formAction}>
                        <Copy size={14} aria-hidden="true" />
                        Duplicate to edit
                      </button>
                    )}
                    {f.status === "PUBLISHED" && f.metaFlowId && (
                      <button type="button" onClick={() => setSendFor(f)} disabled={busy} className={formAction}>
                        <Send size={14} aria-hidden="true" />
                        Send test
                      </button>
                    )}
                    {canEditForm(f) && (
                      <button type="button" onClick={() => void remove(f.id)} disabled={busy} className={`${formAction} !text-red-700 [[data-portal-appearance=dark]_&]:!text-red-300`}>
                        <Trash2 size={14} aria-hidden="true" />
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              ))}
              {forms.length === 0 && (
                <div className={`col-span-full border-dashed px-4 py-6 text-center text-sm text-[var(--nx-muted)] ${formSurface}`}>
                  No forms yet. <button type="button" onClick={openStarterLibrary} className="font-semibold underline" disabled={busy}>Browse ready-made forms</button>.
                </div>
              )}
          </div>
        </>
      ) : (
        <div>
          <header className="mb-4 flex flex-col items-start justify-between gap-3 min-[700px]:flex-row min-[700px]:items-center">
            <h1 className="sr-only">Form editor</h1>
            <div className="flex w-full min-w-0 items-center gap-2 min-[700px]:w-auto">
              <button
                type="button"
                aria-label="All forms"
                title="All forms"
                onClick={() => {
                  setEditing(null);
                  setDrag(null);
                  setMoveNotice("");
                }}
                disabled={busy}
                className="nx-workspace-button size-8 shrink-0 !px-0"
              >
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
              <input
                aria-label="Form title"
                value={editing.name}
                maxLength={120}
                onChange={(e) => patchForm({ name: e.target.value })}
                placeholder="Form title"
                disabled={editorLocked || busy}
                readOnly={editorTab !== "build"}
                className="nx-workspace-field min-w-0 flex-1 !min-h-8 font-semibold sm:max-w-80"
              />
              <FormStatus form={editing} />
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              {editorLocked ? (
                <button
                  type="button"
                  onClick={() => void duplicateForm(editing)}
                  disabled={busy}
                  className="nx-workspace-button nx-workspace-button-primary shrink-0"
                >
                  <Copy size={14} aria-hidden="true" />
                  Duplicate to edit
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void save(false)}
                    disabled={busy}
                    className="nx-workspace-button shrink-0"
                  >
                    Save draft
                  </button>
                  <button
                    type="button"
                    onClick={() => void save(true)}
                    disabled={busy}
                    className="nx-workspace-button nx-workspace-button-primary shrink-0"
                  >
                    Publish
                  </button>
                </>
              )}
            </div>
          </header>

          <div role="group" aria-label="Form editor view" className="nx-workspace-tabs mb-4 !inline-flex max-w-full">
            {([
              { id: "build", label: "Build", icon: LayoutTemplate },
              { id: "json", label: "Flow JSON", icon: FileCode2 },
              { id: "settings", label: "Settings", icon: Settings },
              { id: "responses", label: "Responses", icon: ClipboardList },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={editorTab === id}
                onClick={() => {
                  if (id === "json") return void viewFlowJson();
                  setEditorTab(id);
                  if (id === "settings") void loadContactAttributes();
                }}
                disabled={busy}
                  className="nx-workspace-tab min-h-9 focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-60"
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {editorLocked && (
            <div className="mb-4 rounded-2xl border border-[#e3e8e6] bg-white p-3 text-sm text-slate-600">
              {editing.status === "PUBLISHING" && editing.metaFlowId ? (
                <p>Meta did not confirm publication. Check Flow ID {editing.metaFlowId} in WhatsApp Manager. Duplicate this form to edit a draft.</p>
              ) : editing.status === "PUBLISHING" ? (
                <p>This form is locked while publication is pending. Refresh for the latest status, or duplicate it to edit a draft.</p>
              ) : (
                <p>This form is linked to Meta. Duplicate it to edit a draft and keep the original questions and responses together.</p>
              )}
            </div>
          )}

          {editorTab === "json" && (
            <section aria-label="Meta WhatsApp Flow JSON" aria-busy={busy} className="rounded-2xl border border-[#e3e8e6] bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-950">Meta WhatsApp Flow JSON</h2>
              <p className="mb-3 mt-1 text-sm text-slate-500">
                {editorLocked ? "Generated from the saved form." : "Generated from your current draft. Previewing does not save or publish it."}
              </p>
              {flowJson !== null ? (
                <pre className="max-h-[60vh] overflow-auto rounded-[10px] bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{flowJson}</pre>
              ) : busy ? (
                <p role="status" className="text-sm text-slate-500">Generating preview…</p>
              ) : (
                <button type="button" onClick={() => void viewFlowJson()} className="nx-workspace-button">Retry preview</button>
              )}
            </section>
          )}
          {editorTab === "responses" && (
            <ResponsesPanel key={editing.id} form={forms.find((form) => form.id === editing.id) ?? editing} />
          )}
          {editorTab === "settings" && (
            <section aria-label="Form settings" className="rounded-2xl border border-[#e3e8e6] bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-950">Save answers to the contact</h2>
              <p className="mb-4 mt-1 text-sm text-slate-600">
                Choose an existing contact custom field for each answer you want to save to the WhatsApp recipient. Every answer is still available in Responses.
              </p>
              {contactAttributesError ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  Contact custom fields couldn’t load.
                  <button type="button" onClick={() => void loadContactAttributes()} className="nx-workspace-button">Retry fields</button>
                </div>
              ) : contactAttributes === null && (
                <p role="status" className="text-sm text-slate-600">Loading contact custom fields…</p>
              )}
              {contactAttributes?.length === 0 && (
                <p className="mb-3 text-sm text-slate-600">Create a contact custom field in Settings → Custom attributes to enable mapping.</p>
              )}
              <fieldset disabled={editorLocked || busy} className="grid gap-4 sm:grid-cols-2">
                {screens.flatMap((item, itemIndex) => item.questions.map((question, index) => {
                  if (!question.contactAttributeId && !CONTACT_TARGET_TYPES[question.type]) return null;
                  const targets = contactAttributes?.filter((attribute) => canMapContactField(question, attribute)) ?? [];
                  const hasCurrentTarget = targets.some((attribute) => attribute.id === question.contactAttributeId);
                  return (
                    <label key={`${itemIndex}-${question.id}`} className="text-xs font-semibold text-slate-700">
                      {screens.length > 1 ? `${item.title || `Screen ${itemIndex + 1}`} · ` : ""}{question.label || `Field ${index + 1}`}
                      <select
                        value={question.contactAttributeId ?? ""}
                        onChange={(event) => updateContactMapping(itemIndex, index, event.target.value || undefined)}
                        disabled={!question.contactAttributeId && !targets.length}
                        className="nx-workspace-field mt-1 block w-full"
                      >
                        <option value="">Don’t save on the contact</option>
                        {question.contactAttributeId && !hasCurrentTarget && (
                          <option value={question.contactAttributeId} disabled>
                            {contactAttributes ? "Field unavailable or incompatible" : "Saved contact field"}
                          </option>
                        )}
                        {targets.map(({ id, label, type }) => (
                          <option key={id} value={id} disabled={id !== question.contactAttributeId && mappingInUse.has(id)}>
                            {label} ({type.toLowerCase()})
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }))}
              </fieldset>
            </section>
          )}
          {editorTab === "build" && screen && <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr),320px] xl:grid-cols-[176px,minmax(0,1fr),320px]">
            <section aria-label="Form screens" className="self-start rounded-2xl border border-[#e3e8e6] bg-white p-3 lg:col-span-2 xl:col-span-1">
              <h2 className="mb-2 text-sm font-semibold text-slate-950">Screens</h2>
              <div className="mb-2 flex flex-wrap gap-1.5 xl:flex-col">
                {screens.map((item, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-pressed={screenIndex === index}
                    onClick={() => selectScreen(index)}
                    className={`nx-workspace-button min-w-0 max-w-full !justify-start ${screenIndex === index ? "!border-[#0b8560] !bg-emerald-50 !text-emerald-800" : ""}`}
                  >
                    <span className="truncate">{index + 1}. {item.title.trim() || "Untitled screen"}</span>
                  </button>
                ))}
              </div>
              {!editorLocked && (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={addScreen} disabled={busy || screens.length >= MAX_SCREENS} className="nx-workspace-button">
                    <Plus size={14} aria-hidden="true" /> Add screen
                  </button>
                  {screens.length > 1 && <>
                    <button type="button" onClick={() => moveScreen(screenIndex - 1)} disabled={busy || screenIndex === 0} className="nx-workspace-button size-8 !px-0" aria-label="Move screen up" title="Move screen up">
                      <ArrowUp size={14} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => moveScreen(screenIndex + 1)} disabled={busy || screenIndex === screens.length - 1} className="nx-workspace-button size-8 !px-0" aria-label="Move screen down" title="Move screen down">
                      <ArrowDown size={14} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={removeScreen} disabled={busy} className="nx-workspace-button size-8 !px-0 !text-red-700" aria-label="Delete screen" title="Delete screen">
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </>}
                </div>
              )}
            </section>
            {/* builder column */}
            <fieldset disabled={editorLocked || busy} className="min-w-0">
              <p role="status" className="sr-only">{moveNotice}</p>
              <div className="mb-4 rounded-2xl border border-[#e3e8e6] bg-white p-4">
                <label htmlFor="form-description" className="block text-sm font-semibold text-slate-950">Description</label>
                <input
                  id="form-description"
                  value={editing.description ?? ""}
                  maxLength={300}
                  onChange={(e) => patchForm({ description: e.target.value })}
                  placeholder="Form description (optional)"
                  className="nx-workspace-field mt-2 block w-full"
                />
              </div>

              <div className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border border-[#e3e8e6] bg-white p-4 sm:grid-cols-3">
                <label className="text-sm font-semibold text-slate-950">
                  Screen title
                  <input value={screen.title} onChange={(event) => patchScreen({ title: event.target.value })} maxLength={30} className="nx-workspace-field mt-2 block w-full" />
                </label>
                <label className="text-sm font-semibold text-slate-950">
                  Screen ID
                  <input value={screen.id} onChange={(event) => patchScreen({ id: event.target.value.toUpperCase().replace(/[^A-Z_]/g, "") })} maxLength={50} spellCheck={false} className="nx-workspace-field mt-2 block w-full" />
                </label>
                <label className="text-sm font-semibold text-slate-950">
                  Button label
                  <input value={screen.buttonLabel ?? ""} onChange={(event) => patchScreen({ buttonLabel: event.target.value })} maxLength={20} placeholder={nextScreen ? "Continue" : "Submit"} className="nx-workspace-field mt-2 block w-full" />
                </label>
              </div>

              {fields.map((q, i) => (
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
                  className={`mb-4 rounded-2xl border bg-white p-4 ${
                    drag?.overId === q.id ? "border-[#0b8560] ring-2 ring-emerald-100" : "border-[#e3e8e6]"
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
                      maxLength={160}
                      onChange={(e) => patchQuestion(i, { label: e.target.value })}
                      aria-label={`Field ${i + 1} label`}
                      placeholder={DISPLAY.includes(q.type) ? "Caption text" : `Question ${i + 1}`}
                      className="nx-workspace-field min-w-0 flex-1"
                    />
                    <select
                      value={q.type}
                      onChange={(e) => changeType(i, e.target.value as QType)}
                      aria-label={`Field ${i + 1} type`}
                      className="nx-workspace-field w-full shrink-0 sm:w-40"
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
                            aria-label={`Option ${oi + 1} for field ${i + 1}`}
                            value={opt}
                            maxLength={60}
                            onChange={(e) =>
                              patchQuestion(i, {
                                options: (q.options ?? []).map((o, idx) => (idx === oi ? e.target.value : o)),
                              })
                            }
                            className="nx-workspace-field min-w-0 flex-1"
                          />
                          <button
                            type="button"
                            aria-label={`Remove option ${oi + 1} from field ${i + 1}`}
                            onClick={() =>
                              patchQuestion(i, { options: (q.options ?? []).filter((_, idx) => idx !== oi) })
                            }
                            className="nx-workspace-button size-8 shrink-0 !px-0 !text-red-700"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        disabled={(q.options?.length ?? 0) >= 20}
                        onClick={() =>
                          patchQuestion(i, {
                            options: [...(q.options ?? []), `Option ${(q.options?.length ?? 0) + 1}`],
                          })
                        }
                        className="nx-workspace-button"
                      >
                        <Plus size={14} aria-hidden="true" />
                        Add option
                      </button>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    {DISPLAY.includes(q.type) ? (
                      <span className="text-slate-400">Display text — not collected</span>
                    ) : (
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 text-sm font-medium text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] has-[:checked]:border-[var(--nx-control-selected-border)] has-[:checked]:bg-[var(--nx-control-selected)]">
                        <input
                          type="checkbox"
                          checked={q.required}
                          onChange={(e) => patchQuestion(i, { required: e.target.checked })}
                          className="size-5 shrink-0 cursor-pointer rounded accent-[#0b8560] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]"
                        />
                        Required
                      </label>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => moveQuestion(q.id, fields[i - 1]?.id)}
                        disabled={i === 0}
                        aria-label={`Move ${q.label.trim() || `field ${i + 1}`} up`}
                        className="nx-workspace-button size-8 !px-0"
                      >
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQuestion(q.id, fields[i + 1]?.id)}
                        disabled={i === fields.length - 1}
                        aria-label={`Move ${q.label.trim() || `field ${i + 1}`} down`}
                        className="nx-workspace-button size-8 !px-0"
                      >
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => removeQuestion(i)} className="nx-workspace-button !text-red-700">
                        <Trash2 size={14} aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* grouped component palette */}
              <div className="rounded-2xl border border-dashed border-[#d5dfda] bg-white p-4">
                <p className="mb-2 text-sm font-semibold text-slate-950">Add a field</p>
                <div className="space-y-3">
                  {TYPE_GROUPS.map((g) => (
                    <div key={g.label}>
                      <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-400">{g.label}</p>
                      <div className="flex flex-wrap gap-2">
                        {g.types.map((t) => (
                          <button
                            key={t}
                            type="button"
                            disabled={editing.questions.length >= MAX_FIELDS}
                            onClick={() => addQuestion(t)}
                            className="nx-workspace-button"
                          >
                            <Plus size={14} aria-hidden="true" />
                            {TYPE_LABELS[t]}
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
              <p className="mb-2 text-sm font-semibold text-slate-950">Live preview</p>
              <div className="overflow-hidden rounded-2xl border border-[#e3e8e6] lg:sticky lg:top-4">
                <div className="flex items-center gap-2 bg-[#0b8560] px-3 py-2 text-white">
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
                    <p className="mb-2 text-sm font-semibold text-slate-900">{screen.title || "Form"}</p>
                    {fields.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-400">Add fields to preview</p>
                    ) : (
                      <div className="space-y-3">
                        {fields.map((q) => (
                          <PreviewField key={q.id} q={q} />
                        ))}
                      </div>
                    )}
                    <div className="mt-3 flex gap-2">
                      {screenIndex > 0 && <button type="button" onClick={() => selectScreen(screenIndex - 1)} className="nx-workspace-button">Back</button>}
                      {nextScreen ? (
                        <button type="button" onClick={() => selectScreen(screenIndex + 1)} className="nx-workspace-button nx-workspace-button-primary flex-1">{footerLabel}</button>
                      ) : (
                        <span className="flex-1 rounded-[10px] bg-[#0b8560] py-2 text-center text-xs font-semibold text-white">{footerLabel}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>}
        </div>
      )}

      {sendFor && (
        <SendTestModal
          form={sendFor}
          onClose={() => setSendFor(null)}
          onSend={(phone) => sendTest(sendFor, phone)}
        />
      )}

    </DashboardShell>
  );
}

function ResponsesPanel({ form }: { form: Form }) {
  const [data, setData] = useState<FormResponsePage | null>(null);
  const [page, setPage] = useState(1);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadErr(null);
    api
      .get<FormResponsePage>(`/api/v1/whatsapp-forms/${form.id}/responses?page=${page}&pageSize=25`)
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
  }, [form.id, page]);

  function renderValue(v: AnswerValue | undefined): string {
    if (!v) return "—";
    return Array.isArray(v.value) ? v.value.join(", ") : v.value;
  }

  const questions = form.questions.filter((q) => q.type !== "CAPTION");
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section aria-label="Form responses" aria-busy={loading} className="rounded-2xl border border-[#e3e8e6] bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-950">Responses</h2>
        {data && <span className="text-sm text-slate-500">{data.total} responses</span>}
      </div>

      {loadErr && (
        <div role="alert" className="mb-3 rounded-[10px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">{loadErr}</div>
      )}

      <div className="overflow-x-auto rounded-[10px] border border-[#e3e8e6] bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Contact</th>
              <th className="px-3 py-2 font-medium">Submitted</th>
              {questions.map((q) => (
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
                  {questions.map((q) => (
                      <td key={q.id} className="px-3 py-2">
                        {renderValue(r.answers[q.id])}
                      </td>
                    ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={questions.length + 2} className="px-3 py-6 text-center text-slate-400">
                  {loadErr ? "Responses are unavailable." : "No responses yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && totalPages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={loading || page <= 1}
            className="nx-workspace-button"
          >
            Prev
          </button>
          <span className="text-slate-500">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={loading || page >= totalPages}
            className="nx-workspace-button"
          >
            Next
          </button>
        </div>
      )}
    </section>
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
  onSend: (phone: string) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sendInFlight = useRef(false);
  const phoneNumber = phone.trim();
  const validPhone = /^\+?\d{7,15}$/.test(phoneNumber);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function close() {
    if (!sendInFlight.current) dialogRef.current?.close();
  }

  async function send() {
    if (sendInFlight.current || !validPhone) return;
    sendInFlight.current = true;
    setSending(true);
    setError(null);
    try {
      await onSend(phoneNumber);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to send the form.");
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="send-test-title" onClose={onClose}
      onCancel={(event) => { if (sendInFlight.current) event.preventDefault(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className={`m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-sm overflow-auto p-4 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 ${formSurface}`}>
        <h3 id="send-test-title" className="mb-1 break-words font-semibold">Send “{form.name}”</h3>
        <p className="mb-3 text-xs text-[var(--nx-muted)]">
          Enter a WhatsApp number (with country code) to send this form as an interactive message.
        </p>
        <input
          aria-label="WhatsApp number"
          inputMode="tel"
          disabled={sending}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="+15551234567"
          className="nx-workspace-field mb-3 block min-h-10 w-full"
        />
        {error && <p role="alert" className="mb-3 text-sm text-red-700 [[data-portal-appearance=dark]_&]:text-red-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-1.5">
          <button type="button" onClick={close} disabled={sending} className={formAction}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || !validPhone}
            className={`${formAction} nx-workspace-button-primary`}
          >
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
    </dialog>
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
                aria-hidden="true"
                className={`inline-block size-4 shrink-0 border border-slate-400 ${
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
