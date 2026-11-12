"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { QUICK_REPLY_VARIABLES, renderQuickReply } from "../../src/lib/quickReplyVariables";
import { useAutoSave } from "../../src/hooks/useAutoSave";
import { useI18n } from "../../src/i18n/I18nProvider";

interface ReplyFields {
  shortcut: string;
  title: string;
  body: string;
  additionalMessages?: string[];
}

interface CannedReply extends ReplyFields {
  id: string;
}

interface DraftMessage {
  id: number;
  text: string;
}

interface SequenceDraft {
  shortcut: string;
  title: string;
  messages: DraftMessage[];
}

type ReplyDraft = ReplyFields | SequenceDraft;
type Editor = { kind: "create" } | { kind: "edit"; id: string; draft: SequenceDraft };

const MAX_REPLY_MESSAGES = 5;
const MAX_MESSAGE_LENGTH = 1024;
const SAMPLE_CONTEXT = { contactName: "Asha Sharma", contactPhone: "+12025550101", agentName: "Ravi" };
const emptyDraft: SequenceDraft = { shortcut: "/", title: "", messages: [{ id: 0, text: "" }] };
const messageActionClass = "inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40";

function replyTexts(reply: ReplyFields) {
  return [reply.body, ...(reply.additionalMessages ?? [])];
}

function toSequenceDraft(draft: ReplyDraft): SequenceDraft {
  if ("messages" in draft) return draft;
  return {
    shortcut: draft.shortcut,
    title: draft.title,
    messages: replyTexts(draft).map((text, id) => ({ id, text })),
  };
}

function messageInputId(id: number) {
  return `canned-reply-message-${id}`;
}

export default function CannedRepliesPage() {
  const { t } = useI18n();
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<CannedReply[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [listErr, setListErr] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState("");
  const userScope = `${user?.tenantId ?? "anon"}:${user?.id ?? "anon"}`;
  const [createForm, setCreateForm, formStatus, clearCreateForm] = useAutoSave<ReplyDraft>(
    `canned-replies-form:${userScope}`,
    emptyDraft,
    {
      isEmpty: (v) => {
        if (!v) return true;
        const { shortcut, title, messages } = toSequenceDraft(v as ReplyDraft);
        return shortcut === "/" && !title.trim() && messages.length === 1 && !messages[0].text.trim();
      },
    },
  );
  const [busy, setBusy] = useState(false);
  const shortcutInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const listRequest = useRef<AbortController | null>(null);
  const messageToFocus = useRef<{ id: number; caret?: number } | null>(null);
  const editing = editor?.kind === "edit" ? editor : null;
  const editorKey = editing?.id ?? editor?.kind;
  const form = editing?.draft ?? toSequenceDraft(createForm);
  const query = search.trim().toLowerCase();
  const error = err ?? listErr;
  const matches = (items ?? []).filter((reply) =>
    [reply.shortcut, reply.title, ...replyTexts(reply)].some((value) => value.toLowerCase().includes(query)),
  );

  const refresh = useCallback(async () => {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    try {
      const data = await api.get<CannedReply[]>("/api/v1/canned-replies", { signal: request.signal });
      if (request.signal.aborted) return;
      setItems(data);
      setListErr(null);
    } catch (e) {
      if (!request.signal.aborted) {
        setListErr(e instanceof ApiClientError ? e.message : t("cannedReplies.loadFailed"));
      }
    }
  }, [t]);

  useEffect(() => {
    if (!user) return;
    void refresh();
    return () => listRequest.current?.abort();
  }, [user, refresh]);

  useEffect(() => {
    if (editorKey) shortcutInput.current?.focus();
  }, [editorKey]);

  useEffect(() => {
    const focus = messageToFocus.current;
    if (!focus) return;
    messageToFocus.current = null;
    const input = document.getElementById(messageInputId(focus.id));
    if (!(input instanceof HTMLTextAreaElement)) return;
    input.focus();
    if (focus.caret !== undefined) input.setSelectionRange(focus.caret, focus.caret);
  }, [form.messages]);

  function openEditor(next: Editor | null) {
    setErr(null);
    setEditor(next);
  }

  function updateForm(change: Partial<SequenceDraft>) {
    const draft = { ...form, ...change };
    if (editing) setEditor({ ...editing, draft });
    else setCreateForm(draft);
  }

  function updateMessages(messages: DraftMessage[], id: number, caret?: number) {
    messageToFocus.current = { id, caret };
    updateForm({ messages });
  }

  function insertVariable(id: number, token: string) {
    const input = document.getElementById(messageInputId(id));
    if (!(input instanceof HTMLTextAreaElement)) return;
    const { selectionStart, selectionEnd, value } = input;
    const text = `${value.slice(0, selectionStart)}${token}${value.slice(selectionEnd)}`;
    if (text.length > MAX_MESSAGE_LENGTH) {
      setErr(t("cannedReplies.messageTooLong", { max: MAX_MESSAGE_LENGTH }));
      input.focus();
      return;
    }
    setErr(null);
    updateMessages(form.messages.map((message) => message.id === id ? { ...message, text } : message), id, selectionStart + token.length);
  }

  function addMessage() {
    if (form.messages.length >= MAX_REPLY_MESSAGES) return;
    const id = Math.max(...form.messages.map((message) => message.id)) + 1;
    updateMessages([...form.messages, { id, text: "" }], id);
  }

  function moveMessage(index: number, offset: -1 | 1) {
    const messages = [...form.messages];
    const target = index + offset;
    if (target < 0 || target >= messages.length) return;
    const [message] = messages.splice(index, 1);
    messages.splice(target, 0, message);
    updateMessages(messages, message.id);
  }

  function removeMessage(index: number) {
    if (form.messages.length <= 1) return;
    const messages = form.messages.filter((_, position) => position !== index);
    updateMessages(messages, messages[Math.min(index, messages.length - 1)].id);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !editor) return;
    const blank = form.messages.findIndex((message) => !message.text.trim());
    if (blank !== -1) {
      setErr(t("cannedReplies.blankMessage", { number: blank + 1 }));
      document.getElementById(messageInputId(form.messages[blank].id))?.focus();
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const { shortcut, title, messages } = form;
      const [body, ...additionalMessages] = messages.map((message) => message.text);
      const payload = { shortcut, title, body, additionalMessages };
      if (editor.kind === "edit") {
        await api.patch(`/api/v1/canned-replies/${encodeURIComponent(editor.id)}`, payload);
      } else {
        await api.post("/api/v1/canned-replies", payload);
        clearCreateForm();
      }
      setEditor(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("cannedReplies.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (busy || !confirm(t("cannedReplies.confirmDelete"))) return;
    setErr(null);
    setBusy(true);
    try {
      await api.delete(`/api/v1/canned-replies/${encodeURIComponent(id)}`);
      if (editing?.id === id) setEditor(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("cannedReplies.deleteFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("cannedReplies.title")}</h1>
          <p className="text-sm text-slate-500">
            {t("cannedReplies.descPre")}
            <code className="rounded bg-slate-100 px-1 text-xs">/shortcut</code>
            {t("cannedReplies.descPost")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {editor?.kind === "create" && formStatus !== "idle" && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                formStatus === "saving"
                  ? "bg-slate-100 text-slate-600"
                  : "bg-emerald-50 text-emerald-700"
              }`}
              title="Form auto-saved locally"
            >
              <span
                className={
                  formStatus === "saving"
                    ? "h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400"
                    : "h-1.5 w-1.5 rounded-full bg-emerald-500"
                }
              />
              {formStatus === "saving" ? t("cannedReplies.saving") : t("cannedReplies.saved")}
            </span>
          )}
          {editor && (
            <button
              type="button"
              onClick={() => openEditor(null)}
              disabled={busy}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {t("cannedReplies.cancel")}
            </button>
          )}
          {editor?.kind !== "create" && (
            <button
              type="button"
              onClick={() => openEditor({ kind: "create" })}
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {t("cannedReplies.newReply")}
            </button>
          )}
        </div>
      </header>

      {error && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {editor && (
        <form
          onSubmit={submit}
          aria-label={t(editing ? "cannedReplies.editReply" : "cannedReplies.newReply")}
          className="mb-6 grid gap-3 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-3"
        >
          {editing && <h2 className="text-base font-semibold text-slate-900 md:col-span-3">{t("cannedReplies.editReply")}</h2>}
          <div>
            <label htmlFor="canned-reply-shortcut" className="block text-sm font-medium text-slate-700">
              {t("cannedReplies.colShortcut")}
            </label>
            <input
              id="canned-reply-shortcut"
              ref={shortcutInput}
              required
              disabled={busy}
              maxLength={40}
              value={form.shortcut}
              onChange={(e) => updateForm({ shortcut: e.target.value })}
              placeholder={t("cannedReplies.phShortcut")}
              pattern={String.raw`/[a-z0-9_\-]+`}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label htmlFor="canned-reply-title" className="block text-sm font-medium text-slate-700">
              {t("cannedReplies.labelTitle")}
            </label>
            <input
              id="canned-reply-title"
              required
              disabled={busy}
              maxLength={80}
              value={form.title}
              onChange={(e) => updateForm({ title: e.target.value })}
              placeholder={t("cannedReplies.phTitle")}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="self-end md:col-span-1">
            <button
              type="submit"
              disabled={busy}
              className="mt-1 w-full rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? t("cannedReplies.saving") : t("cannedReplies.save")}
            </button>
          </div>
          <fieldset disabled={busy} className="min-w-0 space-y-3 md:col-span-2">
            <legend className="text-sm font-semibold text-slate-900">{t("cannedReplies.messages")}</legend>
            {form.messages.map(({ id, text }, index) => {
              const number = index + 1;
              const moveUp = t("cannedReplies.moveMessageUp", { number });
              const moveDown = t("cannedReplies.moveMessageDown", { number });
              const removeLabel = t("cannedReplies.removeMessage", { number });
              return (
                <div key={id} className="rounded-md border border-slate-200 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label htmlFor={messageInputId(id)} className="text-sm font-medium text-slate-700">
                      {t("cannedReplies.message", { number })}
                    </label>
                    <div className="flex shrink-0 gap-1">
                      <button type="button" aria-label={moveUp} title={moveUp} disabled={index === 0} onClick={() => moveMessage(index, -1)} className={messageActionClass}>
                        <ArrowUp aria-hidden="true" className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label={moveDown} title={moveDown} disabled={number === form.messages.length} onClick={() => moveMessage(index, 1)} className={messageActionClass}>
                        <ArrowDown aria-hidden="true" className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label={removeLabel} title={removeLabel} disabled={form.messages.length === 1} onClick={() => removeMessage(index)} className={messageActionClass}>
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    id={messageInputId(id)}
                    required
                    maxLength={MAX_MESSAGE_LENGTH}
                    rows={3}
                    value={text}
                    onChange={(e) => updateForm({
                      messages: form.messages.map((message) => message.id === id ? { ...message, text: e.target.value } : message),
                    })}
                    placeholder={index === 0 ? t("cannedReplies.phBody") : undefined}
                    className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div role="group" aria-label={t("cannedReplies.messageVariables", { number })} className="mt-2 flex flex-wrap items-center gap-1.5">
                    {QUICK_REPLY_VARIABLES.map((key) => {
                      const variable = `{{${key}}}`;
                      return <button key={key} type="button" onClick={() => insertVariable(id, variable)}
                        aria-label={t("cannedReplies.insertVariable", { variable, number })}
                        className="rounded-md border border-slate-200 px-2 py-1 font-mono text-xs text-slate-700 hover:bg-slate-100">
                        {variable}
                      </button>;
                    })}
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={form.messages.length >= MAX_REPLY_MESSAGES}
                onClick={addMessage}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                {t("cannedReplies.addMessage")}
              </button>
              <span className="text-xs text-slate-500">
                {t("cannedReplies.messageCount", { count: form.messages.length, max: MAX_REPLY_MESSAGES })}
              </span>
            </div>
          </fieldset>
          <section aria-labelledby="quick-reply-sample-title" className="min-w-0 self-start rounded-lg bg-[#edf6f1] p-4">
            <h2 id="quick-reply-sample-title" className="text-sm font-semibold text-slate-900">{t("cannedReplies.samplePreview")}</h2>
            <p className="mt-1 text-xs text-slate-600">{t("cannedReplies.sampleHint")}</p>
            <ol className="mt-3 space-y-2">
              {form.messages.map(({ id, text }, index) => (
                <li key={id} className="rounded-lg bg-white p-3">
                  <p className="text-xs font-medium text-slate-600">{t("cannedReplies.message", { number: index + 1 })}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-900">
                    {renderQuickReply(text, SAMPLE_CONTEXT) || t("cannedReplies.sampleEmpty")}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </form>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          ref={searchInput}
          aria-label={t("cannedReplies.search")}
          placeholder={t("cannedReplies.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-xs rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        {search && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              searchInput.current?.focus();
            }}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            {t("cannedReplies.clearSearch")}
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">{t("cannedReplies.colShortcut")}</th>
              <th className="px-4 py-3">{t("cannedReplies.labelTitle")}</th>
              <th className="px-4 py-3">{t("cannedReplies.messages")}</th>
              <th className="px-4 py-3 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {matches.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-mono text-xs">{r.shortcut}</td>
                <td className="px-4 py-3 font-medium">{r.title}</td>
                <td className="max-w-md px-4 py-3 text-slate-600">
                  {r.additionalMessages?.length ? (
                    <ol className="list-decimal space-y-1 ps-5">
                      {replyTexts(r).map((text, index) => (
                        <li key={index}><span className="line-clamp-2 whitespace-pre-wrap break-words">{text}</span></li>
                      ))}
                    </ol>
                  ) : (
                    <span className="line-clamp-2 whitespace-pre-wrap break-words">{r.body}</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <button
                    type="button"
                    aria-label={`${t("cannedReplies.edit")} ${r.shortcut}`}
                    onClick={() => openEditor({ kind: "edit", id: r.id, draft: toSequenceDraft(r) })}
                    disabled={busy || editing?.id === r.id}
                    className="me-3 text-xs font-medium text-slate-700 hover:underline disabled:opacity-60"
                  >
                    {t("cannedReplies.edit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(r.id)}
                    disabled={busy}
                    className="text-xs text-red-600 hover:underline disabled:opacity-60"
                  >
                    {t("cannedReplies.delete")}
                  </button>
                </td>
              </tr>
            ))}
            {matches.length === 0 && (items || !listErr) && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                  {t(!items ? "common.loading" : items.length === 0 ? "cannedReplies.empty" : "cannedReplies.noMatches")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
