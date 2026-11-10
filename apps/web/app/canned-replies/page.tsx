"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { useAutoSave } from "../../src/hooks/useAutoSave";
import { useI18n } from "../../src/i18n/I18nProvider";

interface ReplyFields {
  shortcut: string;
  title: string;
  body: string;
}

interface CannedReply extends ReplyFields {
  id: string;
}

type Editor = { kind: "create" } | { kind: "edit"; reply: CannedReply };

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
  const [createForm, setCreateForm, formStatus, clearCreateForm] = useAutoSave<ReplyFields>(
    `canned-replies-form:${userScope}`,
    { shortcut: "/", title: "", body: "" },
    {
      isEmpty: (v) => {
        const f = v as ReplyFields | null;
        return !f || (f.shortcut === "/" && !f.title?.trim() && !f.body?.trim());
      },
    },
  );
  const [busy, setBusy] = useState(false);
  const shortcutInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const listRequest = useRef<AbortController | null>(null);
  const editing = editor?.kind === "edit" ? editor.reply : null;
  const editorKey = editing?.id ?? editor?.kind;
  const form = editing ?? createForm;
  const query = search.trim().toLowerCase();
  const error = err ?? listErr;
  const matches = (items ?? []).filter(({ shortcut, title, body }) =>
    [shortcut, title, body].some((value) => value.toLowerCase().includes(query)),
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

  function openEditor(next: Editor | null) {
    setErr(null);
    setEditor(next);
  }

  function updateForm(field: keyof ReplyFields, value: string) {
    if (editor?.kind === "edit") {
      setEditor({ kind: "edit", reply: { ...editor.reply, [field]: value } });
    } else {
      setCreateForm((draft) => ({ ...draft, [field]: value }));
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !editor) return;
    setErr(null);
    setBusy(true);
    try {
      const { shortcut, title, body } = form;
      if (editor.kind === "edit") {
        await api.patch(`/api/v1/canned-replies/${encodeURIComponent(editor.reply.id)}`, { shortcut, title, body });
      } else {
        await api.post("/api/v1/canned-replies", { shortcut, title, body });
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
              onChange={(e) => updateForm("shortcut", e.target.value)}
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
              onChange={(e) => updateForm("title", e.target.value)}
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
          <div className="md:col-span-3">
            <label htmlFor="canned-reply-body" className="block text-sm font-medium text-slate-700">{t("cannedReplies.labelBody")}</label>
            <textarea
              id="canned-reply-body"
              required
              disabled={busy}
              maxLength={1024}
              rows={3}
              value={form.body}
              onChange={(e) => updateForm("body", e.target.value)}
              placeholder={t("cannedReplies.phBody")}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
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
              <th className="px-4 py-3">{t("cannedReplies.labelBody")}</th>
              <th className="px-4 py-3 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {matches.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-mono text-xs">{r.shortcut}</td>
                <td className="px-4 py-3 font-medium">{r.title}</td>
                <td className="px-4 py-3 text-slate-600 line-clamp-2 max-w-md">
                  {r.body}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <button
                    type="button"
                    aria-label={`${t("cannedReplies.edit")} ${r.shortcut}`}
                    onClick={() => openEditor({ kind: "edit", reply: r })}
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
