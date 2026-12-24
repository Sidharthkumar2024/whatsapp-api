"use client";

// Quick replies: up to 5 messages sent in order (text, photo, video,
// document, audio, buttons, list, contact card, location), with variables,
// a choice of "edit before sending" or "send as is", which WhatsApp numbers
// it shows on, and CSV import/export.

import * as Dialog from "@radix-ui/react-dialog";
import { PortalLoading } from "../../src/components/PortalLoading";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Download, FileText, Image, Link2, Plus, Smile, Trash2, Upload, Video, Volume2, X } from "lucide-react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { useAutoSave } from "../../src/hooks/useAutoSave";
import { api, ApiClientError, API_BASE, tokenStore } from "../../src/lib/api";
import { QUICK_REPLY_VARIABLES, renderQuickReply } from "../../src/lib/quickReplyVariables";
import { platformAppHref } from "../../src/lib/platformOrigins";
import { formatRelativeTime } from "../../src/lib/utils";
import { takeAiDraft } from "../../src/lib/aiDraftHandoff";

type StepType = "text" | "image" | "video" | "document" | "audio" | "buttons" | "list" | "contact" | "location" | "location_request" | "phone_request";
interface Step {
  type: StepType; text?: string; url?: string; caption?: string; buttons?: string[]; header?: string; footer?: string;
  buttonLabel?: string; rows?: Array<{ title: string; description?: string }>; name?: string; phone?: string;
  latitude?: number; longitude?: number; address?: string;
}
interface Reply {
  id: string; shortcut: string; title: string; body: string; additionalMessages: string[];
  steps: Step[] | null; mode: "EDIT" | "SEND"; wabaNumberIds: string[];
  /** Times used in the inbox (sent, or put in the composer), and when last. */
  useCount?: number; lastUsedAt?: string | null;
}
type DraftStep = Step & { editorId: number };
interface Draft {
  shortcut: string;
  title: string;
  steps: DraftStep[];
  mode: Reply["mode"];
  numberScope: "ALL" | "CHOOSE";
  wabaNumberIds: string[];
}
type StoredDraft = Draft | Pick<Reply, "shortcut" | "title" | "body"> & { additionalMessages?: string[] }
  | Pick<Reply, "shortcut" | "title"> & { messages: { id: number; text: string }[] };
type Editor = { kind: "new" } | { kind: "edit"; id: string; draft: Draft };
interface NumberOption { id: string; label?: string | null; displayPhoneNumber?: string | null }
interface NumberOptions { numbers: NumberOption[]; canUseAll: boolean }
interface ImportResult { errors: Array<{ line: number; message: string }>; plan: Array<{ shortcut: string; action: string; messages: number }> }

const TYPES: Array<[StepType, string]> = [
  ["text", "Text"], ["image", "Image"], ["video", "Video"], ["audio", "Audio"], ["document", "Document"],
  ["buttons", "Buttons"], ["list", "List"], ["contact", "Contact card"], ["location", "Location"], ["location_request", "Ask for location"], ["phone_request", "Ask for phone number"],
];
const VARS = QUICK_REPLY_VARIABLES.map((variable) => `{{${variable}}}`);
const VARIABLE_LABELS: Record<string, string> = {
  "{{name}}": "Customer name",
  "{{first_name}}": "First name",
  "{{phone}}": "Phone number",
  "{{agent_name}}": "Your name",
};
const MEDIA_TYPES = { image: Image, video: Video, audio: Volume2, document: FileText };
const EMOJI = ["😊", "👋", "👍", "✅", "🙏", "📦", "📍", "🎉"];
const MAX_MESSAGES = 5;
const input = "nx-workspace-field mt-1 min-h-10 w-full rounded-xl py-2";
const label = "block text-sm font-medium text-slate-900";
const action = "nx-workspace-button size-9 rounded-xl px-0";
const toolbarButton = "nx-workspace-button min-h-10 rounded-xl px-3";
const choice = "flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--nx-border)] px-3 py-2 text-sm hover:bg-[var(--nx-surface-raised)] data-[selected=true]:border-[var(--nx-control-selected-border)] data-[selected=true]:bg-[var(--nx-control-selected)]";
const blank = (type: StepType): Step =>
  type === "text" || type === "location_request" || type === "phone_request" ? { type, text: "" }
  : type === "buttons" ? { type, text: "", buttons: ["", ""] }
  : type === "list" ? { type, text: "", buttonLabel: "Choose", rows: [{ title: "" }] }
  : type === "contact" ? { type, name: "", phone: "" }
  : type === "location" ? { type, latitude: 0, longitude: 0, name: "" }
  : { type, url: "", caption: "" };
const stepsOf = (r: Reply): Step[] => r.steps?.length ? r.steps : [r.body, ...(r.additionalMessages ?? [])].filter(Boolean).map((text) => ({ type: "text", text }));
const sampleContext = { contactName: "Asha Rao", contactPhone: "+91 98100 00000", agentName: "Priya" };
const sample = (text = "") => renderQuickReply(text, sampleContext);
const emptyDraft: Draft = {
  shortcut: "/", title: "", mode: "EDIT", numberScope: "ALL", wabaNumberIds: [], steps: [{ ...blank("text"), editorId: 0 }],
};

function isEmptyDraft(value: StoredDraft) {
  const draft = restoreDraft(value);
  return draft.shortcut === "/" && !draft.title.trim() && draft.mode === "EDIT" && draft.numberScope === "ALL"
    && !draft.wabaNumberIds.length && draft.steps.length === 1 && draft.steps[0].type === "text" && !draft.steps[0].text?.trim();
}

function draftFromReply(reply: Reply): Draft {
  const wabaNumberIds = reply.wabaNumberIds ?? [];
  return {
    shortcut: reply.shortcut, title: reply.title, mode: reply.mode ?? "EDIT",
    numberScope: wabaNumberIds.length ? "CHOOSE" : "ALL", wabaNumberIds,
    steps: stepsOf(reply).map((step, editorId) => ({ ...step, editorId })),
  };
}

function restoreDraft(stored: StoredDraft): Draft {
  if ("steps" in stored) return stored;
  const steps: DraftStep[] = "messages" in stored
    ? stored.messages.map(({ id, text }) => ({ type: "text", text, editorId: id }))
    : [stored.body, ...(stored.additionalMessages ?? [])].map((text, editorId) => ({ type: "text", text, editorId }));
  return { ...emptyDraft, shortcut: stored.shortcut, title: stored.title, steps: steps.length ? steps : emptyDraft.steps };
}

function mediaLink(value?: string) {
  try {
    const url = new URL(value?.trim() ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function MediaPreview({ step }: { step: Step }) {
  const [previewed, setPreviewed] = useState<string | null>(null);
  if (!(step.type in MEDIA_TYPES)) return null;
  const Icon = MEDIA_TYPES[step.type as keyof typeof MEDIA_TYPES];
  const name = TYPES.find(([type]) => type === step.type)?.[1];
  const url = mediaLink(step.url);
  return (
    <>
      <div className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-surface)] p-2">
        <Icon aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />
        <div className="min-w-0">
          <p className="font-semibold">{name}</p>
          {url ? <a href={url.href} target="_blank" rel="noreferrer" className="block truncate text-xs text-[var(--ag-green-strong)] underline" aria-label={`Open ${name?.toLowerCase()} link`}>{url.hostname}</a>
            : <p className="text-xs text-[var(--nx-muted)]">Add an HTTPS file link</p>}
        </div>
      </div>
      {step.type === "image" && url && (previewed === url.href ? (
        // eslint-disable-next-line @next/next/no-img-element -- user-supplied HTTPS media, fetched only after preview is requested
        <img src={url.href} alt="Quick reply image preview" referrerPolicy="no-referrer" className="mt-2 max-h-40 w-full rounded-lg object-contain" />
      ) : (
        <button type="button" onClick={() => setPreviewed(url.href)} className="nx-workspace-button mt-2 min-h-8 rounded-lg px-2 text-xs">Preview image</button>
      ))}
      {step.caption && <p className="mt-1 whitespace-pre-wrap">{sample(step.caption)}</p>}
    </>
  );
}

const stepId = (id: number) => `quick-reply-step-${id}`;
const messageId = (id: number) => `${stepId(id)}-text`;
const textLimit = (type: StepType) => type === "text" ? 4096 : 1024;

/** Drops empty optional bits so the API's checks see clean steps. */
function clean(s: Step): Step {
  const out: Step = { type: s.type };
  if (s.type === "text" || s.type === "location_request" || s.type === "phone_request") out.text = s.text?.trim();
  if (["image", "video", "document", "audio"].includes(s.type)) { out.url = s.url?.trim(); if (s.caption?.trim()) out.caption = s.caption.trim(); }
  if (s.type === "buttons") { out.text = s.text?.trim(); out.buttons = (s.buttons ?? []).map((b) => b.trim()).filter(Boolean); out.header = s.header?.trim() || undefined; out.footer = s.footer?.trim() || undefined; }
  if (s.type === "list") { out.text = s.text?.trim(); out.buttonLabel = s.buttonLabel?.trim(); out.rows = (s.rows ?? []).filter((r) => r.title.trim()).map((r) => (r.description?.trim() ? { title: r.title.trim(), description: r.description.trim() } : { title: r.title.trim() })); }
  if (s.type === "contact") { out.name = s.name?.trim(); out.phone = s.phone?.trim(); }
  if (s.type === "location") { out.latitude = Number(s.latitude); out.longitude = Number(s.longitude); if (s.name?.trim()) out.name = s.name.trim(); out.address = s.address?.trim() || undefined; }
  return out;
}

export default function QuickRepliesPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [items, setItems] = useState<Reply[] | null>(null);
  const [availableNumbers, setAvailableNumbers] = useState<NumberOptions | null>(null);
  const numbers = availableNumbers?.numbers;
  const [numberLoadFailed, setNumberLoadFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"shortcut" | "most" | "recent">("shortcut");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [inboxHref, setInboxHref] = useState<string | null>(null);
  const [storedDraft, saveDraft, draftStatus, clearDraft] = useAutoSave<StoredDraft>(
    `canned-replies-form:${user?.tenantId ?? "anon"}:${user?.id ?? "anon"}`,
    emptyDraft,
    { isEmpty: (value) => isEmptyDraft(value as StoredDraft) },
  );
  const editorDraft = editor?.kind === "edit" ? editor.draft : restoreDraft(storedDraft);
  const numberScope = availableNumbers?.canUseAll === false ? "CHOOSE" : editorDraft.numberScope;
  const draft: Draft = editorDraft.numberScope === numberScope ? editorDraft : { ...editorDraft, numberScope };
  const [err, setErr] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const savePending = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const newReplyButton = useRef<HTMLButtonElement>(null);
  const shortcutInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const numberOptions = useRef<HTMLFieldSetElement>(null);
  const pendingFocus = useRef<{ id: number; caret?: number } | null>(null);
  const [insertion, setInsertion] = useState<{ id: number; type: "emoji" | "variable" } | null>(null);
  const [importState, setImportState] = useState<{ csv: string; name: string; replace: boolean; result: ImportResult | null } | null>(null);

  useEffect(() => {
    if (!user) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("from") !== "inbox") return;
    const number = url.searchParams.get("number");
    setInboxHref(platformAppHref(number ? `/inbox?${new URLSearchParams({ number })}` : "/inbox"));
    if (url.searchParams.get("create") === "1") {
      opener.current = newReplyButton.current;
      setEditor({ kind: "new" });
      url.searchParams.delete("create");
      window.history.replaceState(window.history.state, "", url);
    }
  }, [user]);

  // AI command bar handoff (ADR-094): open the new-reply editor with the draft.
  useEffect(() => {
    if (!user) return;
    const ai = takeAiDraft("quick_reply");
    if (!ai) return;
    if (!isEmptyDraft(storedDraft) && !window.confirm("Replace your unsaved quick reply with the AI draft?")) return;
    saveDraft({ ...emptyDraft, shortcut: ai.shortcut || "/", title: ai.title, steps: [{ type: "text", text: ai.body, editorId: 0 }] });
    opener.current = newReplyButton.current;
    setEditor({ kind: "new" });
  }, [user, storedDraft, saveDraft]);

  const load = useCallback(async () => {
    try {
      setItems(await api.get<Reply[]>("/api/v1/canned-replies"));
      setErr(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load quick replies.");
    }
  }, []);
  useEffect(() => {
    if (!user) return;
    void load();
    const request = new AbortController();
    api.get<NumberOptions>("/api/v1/canned-replies/number-options", { signal: request.signal })
      .then((options) => { if (!request.signal.aborted) setAvailableNumbers(options); })
      .catch(() => { if (!request.signal.aborted) setNumberLoadFailed(true); });
    return () => request.abort();
  }, [user, load]);

  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    pendingFocus.current = null;
    const field = document.getElementById(messageId(focus.id)) ?? document.getElementById(stepId(focus.id));
    field?.focus();
    if (field instanceof HTMLTextAreaElement && focus.caret !== undefined) field.setSelectionRange(focus.caret, focus.caret);
  }, [draft.steps]);

  function openEditor(next: Editor, trigger: HTMLButtonElement) {
    opener.current = trigger;
    setEditorError(null);
    setInsertion(null);
    setEditor(next);
  }

  function changeDraft(change: Partial<Draft>) {
    const next = { ...draft, ...change };
    if (editor?.kind === "edit") setEditor({ ...editor, draft: next });
    if (editor?.kind === "new") saveDraft(next);
  }

  function setStep(index: number, change: Partial<Step>, replace = false) {
    changeDraft({ steps: draft.steps.map((step, i) => i === index ? { ...(replace ? {} : step), ...change, type: change.type ?? step.type, editorId: step.editorId } : step) });
  }

  function changeSteps(steps: DraftStep[], id: number) {
    pendingFocus.current = { id };
    setInsertion(null);
    changeDraft({ steps });
  }

  function moveStep(index: number, direction: -1 | 1) {
    const steps = [...draft.steps];
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    [steps[index], steps[target]] = [steps[target], steps[index]];
    changeSteps(steps, steps[target].editorId);
  }

  function removeStep(index: number) {
    const steps = draft.steps.filter((_, i) => i !== index);
    changeSteps(steps, steps[Math.min(index, steps.length - 1)].editorId);
  }

  function addStep() {
    const editorId = Math.max(...draft.steps.map((step) => step.editorId)) + 1;
    changeSteps([...draft.steps, { ...blank("text"), editorId }], editorId);
  }

  function insertText(index: number, value: string) {
    const step = draft.steps[index];
    const input = document.getElementById(messageId(step.editorId));
    if (!(input instanceof HTMLTextAreaElement)) return;
    const { selectionStart, selectionEnd } = input;
    const next = `${input.value.slice(0, selectionStart)}${value}${input.value.slice(selectionEnd)}`;
    if (next.length > textLimit(step.type)) {
      setEditorError(`Message ${index + 1} is too long.`);
      input.focus();
      return;
    }
    setInsertion(null);
    setEditorError(null);
    pendingFocus.current = { id: step.editorId, caret: selectionStart + value.length };
    setStep(index, { text: next });
  }

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!editor || savePending.current) return;
    const wabaNumberIds = draft.numberScope === "CHOOSE" ? draft.wabaNumberIds : [];
    if (draft.numberScope === "CHOOSE" && wabaNumberIds.length === 0) {
      setEditorError("Choose at least one WhatsApp number.");
      (numberOptions.current?.querySelector<HTMLInputElement>("input[type='checkbox']")
        ?? numberOptions.current?.querySelector<HTMLInputElement>("input:checked"))?.focus();
      return;
    }
    const emptyText = draft.steps.findIndex((step) => ["text", "buttons", "list", "location_request", "phone_request"].includes(step.type) && !step.text?.trim());
    if (emptyText >= 0) {
      setEditorError(`Message ${emptyText + 1} can’t be blank.`);
      document.getElementById(messageId(draft.steps[emptyText].editorId))?.focus();
      return;
    }
    savePending.current = true;
    setBusy(true); setEditorError(null); setNotice(null);
    const payload = {
      shortcut: draft.shortcut, title: draft.title.trim(), steps: draft.steps.map(clean), mode: draft.mode, wabaNumberIds,
    };
    try {
      if (editor.kind === "edit") await api.patch(`/api/v1/canned-replies/${editor.id}`, payload);
      else await api.post("/api/v1/canned-replies", payload);
      if (editor.kind === "new") clearDraft();
      setEditor(null); setNotice("Saved."); await load();
    } catch (e) {
      setEditorError(e instanceof ApiClientError ? e.message : "Unable to save.");
    } finally { savePending.current = false; setBusy(false); }
  }

  async function remove(r: Reply) {
    if (!window.confirm(`Delete ${r.shortcut}?`)) return;
    try { await api.delete(`/api/v1/canned-replies/${r.id}`); await load(); } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to delete."); }
  }

  async function exportCsv() {
    setErr(null);
    try {
      const token = tokenStore.getAccess();
      const res = await fetch(`${API_BASE}/api/v1/canned-replies/export.csv`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
      if (!res.ok) throw new Error("Unable to export quick replies.");
      const url = URL.createObjectURL(await res.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "quick-replies.csv";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setErr("Unable to export quick replies. Try again.");
    }
  }

  async function onImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2_000_000) { setErr("Choose a CSV under 2 MB."); return; }
    const csv = await file.text();
    setImportState({ csv, name: file.name, replace: false, result: null });
    await runImport(csv, false, true);
  }

  async function runImport(csv: string, replace: boolean, dryRun: boolean) {
    try {
      const result = await api.post<ImportResult>("/api/v1/canned-replies/import", { csv, replaceExisting: replace, dryRun });
      setImportState((s) => s && ({ ...s, replace, result }));
      if (!dryRun && result.errors.length === 0 && (result as ImportResult & { saved?: boolean }).saved) { setNotice(`Imported ${result.plan.filter((p) => p.action !== "skip").length} quick replies.`); setImportState(null); await load(); }
    } catch (e2) {
      const body = (e2 as { details?: ImportResult })?.details;
      setImportState((s) => s && ({ ...s, result: body ?? { errors: [{ line: 0, message: e2 instanceof ApiClientError ? e2.message : "Import failed." }], plan: [] } }));
    }
  }

  if (loading || !user) return <PortalLoading />;
  const q = search.trim().toLowerCase();
  const shown = (items ?? []).filter((reply) => !q || [reply.shortcut, reply.title, ...stepsOf(reply).flatMap(({ text, caption }) => [text, caption])]
    .some((value) => value?.toLowerCase().includes(q)));
  if (sort === "most") shown.sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0) || a.shortcut.localeCompare(b.shortcut));
  if (sort === "recent") shown.sort((a, b) => (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? "") || a.shortcut.localeCompare(b.shortcut));
  const numberName = (id: string) => {
    const number = numbers?.find((option) => option.id === id);
    return [number?.label, number?.displayPhoneNumber].filter(Boolean).join(" · ") || "Saved WhatsApp number";
  };

  return (
    <DashboardShell user={user} signOut={signOut}>
      {inboxHref && <Link href={inboxHref} className={`${toolbarButton} mb-4`}><ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" /> Back to Inbox</Link>}
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Quick replies</h1>
          <p className="text-sm text-slate-500">Type / and the shortcut in a chat. Replies only send inside the 24-hour window.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportCsv()} className={toolbarButton}><Download className="h-4 w-4" aria-hidden /> Export</button>
          <label className={`${toolbarButton} cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#0b8560]`}><Upload className="h-4 w-4" aria-hidden /> Import
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onImportFile(e)} />
          </label>
          <button ref={newReplyButton} type="button" onClick={(event) => openEditor({ kind: "new" }, event.currentTarget)} aria-haspopup="dialog"
            className={`${toolbarButton} nx-workspace-button-primary`}><Plus className="h-4 w-4" aria-hidden /> New quick reply</button>
        </div>
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {importState && (
        <section className="mb-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <h2 className="font-semibold text-slate-900">Import {importState.name}</h2>
          {!importState.result ? <p className="text-slate-500">Checking…</p> : (
            <>
              {importState.result.errors.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-red-700">{importState.result.errors.slice(0, 20).map((e, i) => <li key={i}>{e.line ? `Line ${e.line}: ` : ""}{e.message}</li>)}</ul>
              ) : (
                <p className="mt-1 text-slate-700">
                  {importState.result.plan.filter((p) => p.action === "create").length} new ·{" "}
                  {importState.result.plan.filter((p) => p.action === "replace").length} replaced ·{" "}
                  {importState.result.plan.filter((p) => p.action === "skip").length} skipped (same shortcut)
                </p>
              )}
              <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={importState.replace} onChange={(e) => void runImport(importState.csv, e.target.checked, true)} /> Replace quick replies that have the same shortcut</label>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={importState.result.errors.length > 0} onClick={() => void runImport(importState.csv, importState.replace, false)} className={`${toolbarButton} nx-workspace-button-primary`}>Import</button>
                <button type="button" onClick={() => setImportState(null)} className={toolbarButton}>Cancel</button>
              </div>
              <p className="mt-2 text-xs text-slate-500">Use one row per message. Export a reply to get the CSV column names.</p>
            </>
          )}
        </section>
      )}

      <Dialog.Root open={Boolean(editor)} onOpenChange={(open) => { if (!open && !savePending.current) setEditor(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/45" />
          <Dialog.Content data-portal-appearance-overlay=""
            className="fixed inset-x-3 top-1/2 z-[91] mx-auto flex max-h-[calc(100dvh-1.5rem)] max-w-[62rem] -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-2xl sm:inset-x-6 sm:max-h-[calc(100dvh-3rem)]"
            onOpenAutoFocus={(event) => { event.preventDefault(); shortcutInput.current?.focus(); }}
            onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus(); }}
            onInteractOutside={(event) => event.preventDefault()}>
            <div className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] px-4 py-4 sm:px-6">
              <div>
                <Dialog.Title className="text-lg font-semibold sm:text-xl">{editor?.kind === "edit" ? "Edit quick reply" : "New quick reply"}</Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-slate-500">Type / and the shortcut in the Inbox to find this reply.</Dialog.Description>
              </div>
              <Dialog.Close type="button" aria-label="Close quick reply" className={action} disabled={busy}><X className="h-4 w-4" aria-hidden /></Dialog.Close>
            </div>
            <form onSubmit={save} className="flex min-h-0 flex-col">
              <div className="nx-scroll min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
                <fieldset className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]" disabled={busy}>
                  <div className="min-w-0 space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className={label}>Name
                        <input required value={draft.title} maxLength={80} onChange={(e) => changeDraft({ title: e.target.value })} className={input} placeholder="Opening hours" />
                      </label>
                      <label className={label}>Shortcut
                        <span className="relative mt-1 block">
                          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 flex w-8 items-center justify-center border-r border-[var(--nx-border)] text-slate-500">/</span>
                          <input ref={shortcutInput} aria-label="Shortcut" required value={draft.shortcut.replace(/^\//, "")} pattern={String.raw`[a-z0-9_\-]+`} maxLength={39}
                            onChange={(e) => changeDraft({ shortcut: `/${e.target.value.replace(/^\//, "")}` })} className="nx-workspace-field w-full py-2 pl-10"
                            placeholder="hours" autoCapitalize="none" autoComplete="off" spellCheck={false} title="Use lowercase letters, digits, underscores or hyphens." />
                        </span>
                      </label>
                    </div>
                    <fieldset ref={numberOptions} className="space-y-2">
                      <legend className={label}>WhatsApp numbers</legend>
                      <div className="grid grid-cols-2 gap-2">
                        <label className={choice} data-selected={draft.numberScope === "ALL"}><input type="radio" name="reply-number-scope" className="accent-[#0b8560]" checked={draft.numberScope === "ALL"} disabled={availableNumbers?.canUseAll === false} onChange={() => changeDraft({ numberScope: "ALL" })} /> All numbers</label>
                        <label className={choice} data-selected={draft.numberScope === "CHOOSE"}><input type="radio" name="reply-number-scope" className="accent-[#0b8560]" checked={draft.numberScope === "CHOOSE"} onChange={() => changeDraft({ numberScope: "CHOOSE" })} /> Choose numbers</label>
                      </div>
                      {draft.numberScope === "CHOOSE" && (
                        <div className="space-y-1 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2.5 py-2">
                          {numbers?.map((number) => (
                            <label key={number.id} className="flex min-h-7 items-center gap-2 break-all text-sm">
                              <input type="checkbox" className="accent-[#0b8560]" checked={draft.wabaNumberIds.includes(number.id)}
                                onChange={(e) => changeDraft({ wabaNumberIds: e.target.checked ? [...draft.wabaNumberIds, number.id] : draft.wabaNumberIds.filter((id) => id !== number.id) })} />
                              {numberName(number.id)}
                            </label>
                          ))}
                          {numbers?.length === 0 && <p className="text-sm text-slate-500">No WhatsApp numbers are available for this role.</p>}
                          {numberLoadFailed && <p className="text-sm text-red-700">Couldn’t load WhatsApp numbers.</p>}
                          {!numbers && !numberLoadFailed && <p className="text-sm text-slate-500">Loading WhatsApp numbers…</p>}
                          {draft.wabaNumberIds.filter((id) => !numbers?.some((number) => number.id === id)).map((id) => (
                            <label key={id} className="flex min-h-7 items-center gap-2 text-sm">
                              <input type="checkbox" className="accent-[#0b8560]" checked onChange={() => changeDraft({ wabaNumberIds: draft.wabaNumberIds.filter((value) => value !== id) })} /> Saved WhatsApp number
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>
                    <fieldset className="space-y-2">
                      <legend className={label}>When you pick it</legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className={choice} data-selected={draft.mode === "EDIT"}><input type="radio" name="reply-mode" className="accent-[#0b8560]" checked={draft.mode === "EDIT"} onChange={() => changeDraft({ mode: "EDIT" })} /> Edit before sending</label>
                        <label className={choice} data-selected={draft.mode === "SEND"}><input type="radio" name="reply-mode" className="accent-[#0b8560]" checked={draft.mode === "SEND"} onChange={() => changeDraft({ mode: "SEND" })} /> Send as is</label>
                      </div>
                      <p className="text-xs text-slate-500">{draft.mode === "EDIT" ? "Edit text in the Inbox. Review other formats before sending." : "Picking the shortcut sends the saved content immediately."}</p>
                    </fieldset>
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--nx-border)] pt-4">
                      <h3 className="text-sm font-semibold">Messages</h3>
                      <span className="text-xs text-slate-500">{draft.steps.length} of {MAX_MESSAGES}</span>
                    </div>
                    <ol className="space-y-3">
                      {draft.steps.map((s, i) => (
                        <li key={s.editorId} className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                          <div className="flex flex-wrap items-center gap-2 pb-2">
                            <label htmlFor={stepId(s.editorId)} className="text-xs font-semibold text-slate-600">Message {i + 1}</label>
                            <select id={stepId(s.editorId)} aria-label={`Message ${i + 1} format`} value={s.type} onChange={(e) => { setInsertion(null); setStep(i, blank(e.target.value as StepType), true); }} className="nx-workspace-select nx-workspace-field min-h-10 text-sm">
                              {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            </select>
                            <span className="ml-auto flex gap-1">
                              <button type="button" aria-label={`Move message ${i + 1} up`} disabled={i === 0} onClick={() => moveStep(i, -1)} className={action}><ArrowUp className="h-4 w-4" aria-hidden /></button>
                              <button type="button" aria-label={`Move message ${i + 1} down`} disabled={i === draft.steps.length - 1} onClick={() => moveStep(i, 1)} className={action}><ArrowDown className="h-4 w-4" aria-hidden /></button>
                              <button type="button" aria-label={`Remove message ${i + 1}`} disabled={draft.steps.length === 1} onClick={() => removeStep(i)} className={`${action} text-red-600`}><Trash2 className="h-4 w-4" aria-hidden /></button>
                            </span>
                          </div>
                          {(s.type === "text" || s.type === "buttons" || s.type === "list" || s.type === "location_request" || s.type === "phone_request") && (
                            <>
                              <textarea id={messageId(s.editorId)} aria-label={`Message ${i + 1}`} rows={3} maxLength={textLimit(s.type)} value={s.text ?? ""} onChange={(e) => setStep(i, { text: e.target.value })} className={`${input} block resize-y`} placeholder="Type your message" />
                              <div className="mt-2 flex flex-wrap gap-2">
                                {(["emoji", "variable"] as const).map((type) => {
                                  const expanded = insertion?.id === s.editorId && insertion.type === type;
                                  return <button key={type} type="button" aria-expanded={expanded} className="nx-workspace-button min-h-9 rounded-xl text-xs" onClick={() => setInsertion(expanded ? null : { id: s.editorId, type })}>
                                    {type === "emoji" && <Smile className="h-4 w-4" aria-hidden />}Insert {type}
                                  </button>;
                                })}
                              </div>
                              {insertion?.id === s.editorId && <div className="mt-2 flex flex-wrap gap-1 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2">
                                {(insertion.type === "emoji" ? EMOJI : VARS).map((value) => <button key={value} type="button" aria-label={`Insert ${value} in message ${i + 1}`} onClick={() => insertText(i, value)} className="nx-workspace-button min-h-8 rounded-lg px-2 text-xs">{VARIABLE_LABELS[value] ?? value}</button>)}
                              </div>}
                            </>
                          )}
                          {["image", "video", "document", "audio"].includes(s.type) && (
                            <div className="grid gap-2 sm:grid-cols-2">
                              <label className={label}>
                                <span className="inline-flex items-center gap-1.5"><Link2 aria-hidden="true" className="size-4 text-[var(--ag-green-strong)]" /> File link</span>
                                <input aria-label="File link" type="url" inputMode="url" value={s.url ?? ""} placeholder="https://…" onChange={(e) => setStep(i, { url: e.target.value })} className={input} />
                              </label>
                              {s.type !== "audio" && <label className={label}>Caption <span className="text-xs font-normal text-[var(--nx-muted)]">Optional</span><input aria-label="Caption" value={s.caption ?? ""} maxLength={1024} onChange={(e) => setStep(i, { caption: e.target.value })} className={input} /></label>}
                            </div>
                          )}
                          {s.type === "buttons" && (
                            <div className="mt-2 grid gap-2 sm:grid-cols-3">
                              <input aria-label="Button message header" maxLength={60} placeholder="Header (optional)" value={s.header ?? ""} onChange={(e) => setStep(i, { header: e.target.value })} className={`${input} sm:col-span-3`} />
                              {[0, 1, 2].map((b) => (
                                <input key={b} aria-label={`Button ${b + 1}`} maxLength={20} placeholder={`Button ${b + 1}${b > 0 ? " (optional)" : ""}`} value={s.buttons?.[b] ?? ""}
                                  onChange={(e) => { const next = [...(s.buttons ?? [])]; next[b] = e.target.value; setStep(i, { buttons: next }); }} className={input} />
                              ))}
                              <input aria-label="Button message footer" maxLength={60} placeholder="Footer (optional)" value={s.footer ?? ""} onChange={(e) => setStep(i, { footer: e.target.value })} className={`${input} sm:col-span-3`} />
                            </div>
                          )}
                          {s.type === "list" && (
                            <div className="mt-2 space-y-2">
                              <input aria-label="List button" maxLength={20} value={s.buttonLabel ?? ""} placeholder="Button text, e.g. Choose" onChange={(e) => setStep(i, { buttonLabel: e.target.value })} className={input} />
                              {(s.rows ?? []).map((r, ri) => (
                                <div key={ri} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                                  <input aria-label="Row title" maxLength={24} value={r.title} placeholder="Row title" onChange={(e) => setStep(i, { rows: (s.rows ?? []).map((x, k) => (k === ri ? { ...x, title: e.target.value } : x)) })} className={input} />
                                  <input aria-label="Row description" maxLength={72} value={r.description ?? ""} placeholder="Description (optional)" onChange={(e) => setStep(i, { rows: (s.rows ?? []).map((x, k) => (k === ri ? { ...x, description: e.target.value } : x)) })} className={input} />
                                  <button type="button" aria-label="Remove row" onClick={() => setStep(i, { rows: (s.rows ?? []).filter((_, k) => k !== ri) })} className="mt-1 rounded p-1 text-red-600"><Trash2 className="h-4 w-4" /></button>
                                </div>
                              ))}
                              {(s.rows?.length ?? 0) < 10 && <button type="button" onClick={() => setStep(i, { rows: [...(s.rows ?? []), { title: "" }] })} className="text-xs font-semibold text-slate-700 underline">Add row</button>}
                            </div>
                          )}
                          {s.type === "contact" && (
                            <div className="grid gap-2 sm:grid-cols-2">
                              <input aria-label="Contact name" maxLength={100} value={s.name ?? ""} placeholder="Name" onChange={(e) => setStep(i, { name: e.target.value })} className={input} />
                              <input aria-label="Contact phone" value={s.phone ?? ""} placeholder="+91 98xxx xxxxx" onChange={(e) => setStep(i, { phone: e.target.value })} className={input} />
                            </div>
                          )}
                          {s.type === "location" && (
                            <div className="grid gap-2 sm:grid-cols-3">
                              <input aria-label="Place name" value={s.name ?? ""} placeholder="Place name" onChange={(e) => setStep(i, { name: e.target.value })} className={input} />
                              <input aria-label="Latitude" type="number" step="any" value={s.latitude ?? 0} onChange={(e) => setStep(i, { latitude: Number(e.target.value) })} className={input} />
                              <input aria-label="Longitude" type="number" step="any" value={s.longitude ?? 0} onChange={(e) => setStep(i, { longitude: Number(e.target.value) })} className={input} />
                              <input aria-label="Location address" maxLength={200} placeholder="Address (optional)" value={s.address ?? ""} onChange={(e) => setStep(i, { address: e.target.value })} className={`${input} sm:col-span-3`} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                    <button type="button" onClick={addStep} disabled={draft.steps.length >= MAX_MESSAGES} className={`${toolbarButton} w-full border-dashed`}><Plus className="h-4 w-4" aria-hidden /> Add message</button>
                  </div>
                  <section aria-label="WhatsApp preview" className="self-start overflow-hidden rounded-xl border border-[var(--nx-border)] lg:sticky lg:top-0">
                    <header className="border-b border-[var(--nx-border)] bg-[var(--nx-live-soft)] px-3 py-2.5">
                      <h3 className="text-sm font-semibold">WhatsApp preview</h3>
                      <p className="text-xs text-slate-500">Uses sample contact and agent details</p>
                    </header>
                    <ul className="min-h-24 space-y-2 bg-[var(--nx-canvas)] p-3">
                      {draft.steps.map((s) => (
                        <li key={s.editorId} className="ml-auto max-w-[90%] break-words rounded-lg rounded-tr-sm bg-[var(--nx-control-selected)] px-3 py-2 text-sm shadow-sm">
                          {s.type === "text" && <p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p>}
                          <MediaPreview step={s} />
                          {s.type === "buttons" && <>
                            {s.header && <p className="mb-1 font-semibold">{s.header}</p>}
                            <p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p>
                            {s.footer && <p className="mt-1 text-xs text-slate-500">{s.footer}</p>}
                            <p className="mt-1 flex flex-wrap gap-1">{(s.buttons ?? []).map((button, index) => button && <span key={index} className="rounded border border-[var(--nx-control-selected-border)] px-2 text-xs text-emerald-700">{button}</span>)}</p>
                          </>}
                          {s.type === "list" && <><p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p><p className="mt-1 text-xs font-semibold text-emerald-700">☰ {s.buttonLabel || "Choose"}</p></>}
                          {s.type === "contact" && <p>👤 {s.name || "Contact"} · {s.phone}</p>}
                          {s.type === "location" && <><p>📍 {s.name || `${s.latitude}, ${s.longitude}`}</p>{s.address && <p className="mt-1 text-xs text-slate-500">{s.address}</p>}</>}
                          {s.type === "location_request" && <><p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p><p className="mt-1 border-t border-[var(--nx-control-selected-border)] pt-1 text-xs font-semibold text-emerald-700">Send location</p></>}
                          {s.type === "phone_request" && <><p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p><p className="mt-1 border-t border-[var(--nx-control-selected-border)] pt-1 text-xs font-semibold text-emerald-700">Share phone number</p></>}
                        </li>
                      ))}
                    </ul>
                  </section>
                </fieldset>
              </div>
              <footer className="border-t border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 sm:px-6">
                {editorError && <p role="alert" className="mb-2 text-sm text-red-700">{editorError}</p>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {editor?.kind === "new" && draftStatus !== "idle" && <p role="status" className="mr-auto text-xs text-slate-500">{draftStatus === "saving" ? "Saving draft…" : "Draft saved"}</p>}
                  <Dialog.Close type="button" disabled={busy} className={toolbarButton}>Cancel</Dialog.Close>
                  <button type="submit" disabled={busy} className={`${toolbarButton} nx-workspace-button-primary`}>{busy ? "Saving…" : "Save"}</button>
                </div>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input ref={searchInput} type="search" aria-label="Search quick replies" placeholder="Search by /shortcut, name or text" value={search} onChange={(e) => setSearch(e.target.value)} className="nx-workspace-field w-full max-w-sm py-2" />
        {search && <button type="button" className="nx-workspace-button" onClick={() => { setSearch(""); searchInput.current?.focus(); }}>Clear search</button>}
        <select aria-label="Sort quick replies" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="nx-workspace-field nx-workspace-select ms-auto py-2 text-sm">
          <option value="shortcut">Sort by shortcut</option>
          <option value="most">Most used</option>
          <option value="recent">Recently used</option>
        </select>
      </div>
      {!items ? <p className="text-sm text-slate-500">Loading…</p> : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{q ? "No replies match your search." : "No quick replies yet."}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {shown.map((r) => {
            const steps = stepsOf(r);
            return (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900"><code className="mr-2 rounded bg-slate-100 px-1.5 text-sm">{r.shortcut}</code>{r.title}</p>
                  {steps.length > 1 ? (
                    <ol aria-label="Message sequence" className="list-inside list-decimal text-sm text-slate-600">
                      {steps.map((step, index) => <li key={index} className="truncate">{step.text || step.caption || TYPES.find(([type]) => type === step.type)?.[1]}</li>)}
                    </ol>
                  ) : <p className="truncate text-sm text-slate-600">{r.body}</p>}
                  <p className="text-xs text-slate-500">
                    {steps.length} {steps.length === 1 ? "message" : "messages"}{steps.some((s) => s.type !== "text") ? ` · ${[...new Set(steps.map((s) => TYPES.find(([k]) => k === s.type)?.[1]))].join(", ")}` : ""}
                    {" · "}{r.mode === "SEND" ? "Sends as is" : "Edit before sending"}
                    {!!r.wabaNumberIds?.length && ` · ${r.wabaNumberIds.map(numberName).join(", ")}`}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-[var(--nx-muted)]">
                    {r.useCount
                      ? `Used ${r.useCount.toLocaleString()} ${r.useCount === 1 ? "time" : "times"}${r.lastUsedAt ? ` · last ${formatRelativeTime(r.lastUsedAt)}` : ""}`
                      : "Not used yet"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  <button type="button" aria-label={`Edit ${r.shortcut}`} aria-haspopup="dialog" onClick={(event) => openEditor({ kind: "edit", id: r.id, draft: draftFromReply(r) }, event.currentTarget)} className="nx-workspace-button min-h-9 rounded-xl px-3">Edit</button>
                  <button type="button" aria-label={`Delete ${r.shortcut}`} title="Delete quick reply" onClick={() => void remove(r)} className="nx-workspace-button size-9 rounded-xl px-0 !border-red-200 !text-red-700 hover:!bg-red-50 active:!bg-red-100 dark:!border-red-900 dark:!text-red-300 dark:hover:!bg-red-950 dark:active:!bg-red-900"><Trash2 size={15} aria-hidden="true" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}
