"use client";

// Google Sheets: send a WhatsApp template for each new row (ADR-084).

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface RowSend { enabled: boolean; templateId: string; phoneColumn: string; nameColumn: string | null; paramColumns: string[]; range: string | null; lastRow: number; enabledAt: string }
interface Sheet { id: string; label: string; authMethod: string; status: string; error: string | null; lastSyncedAt: string | null; rowSend: RowSend | null }
interface Template { id: string; name: string; language: string; status: string; bodyText: string; templateType?: string | null }
interface Recent { id: string; rowNumber: number; phone: string | null; outcome: string; detail: string | null; createdAt: string }

const OUTCOME: Record<string, string> = {
  sent: "Sent", sending: "Sending…", unconfirmed: "Delivery unconfirmed", acknowledged: "Reviewed",
  invalid_row: "Row incomplete", opted_out: "Contact opted out", not_sent: "Not sent",
};
const STOPPED: Record<string, string> = {
  sending: "A send is in progress. Later rows will wait.",
  unconfirmed: "Review the unconfirmed delivery before continuing.",
  wallet: "Paused until the wallet is topped up.",
  throttle: "The send limit was reached. The row will be retried.",
  sheet_changed: "Previously processed rows changed. Restore them or turn the rule off and on to start after the current rows.",
  columns: "The sheet no longer has all of the configured columns.",
  settings_changed: "The sheet settings changed during this check.",
  template: "Choose an approved template before sending new rows.",
};
const varCount = (body: string) => new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1])).size;

export default function SheetRowsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [open, setOpen] = useState<Sheet | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [form, setForm] = useState({ templateId: "", phoneColumn: "Phone", nameColumn: "Name", paramColumns: [] as string[], range: "" });
  const [headers, setHeaders] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, t] = await Promise.all([api.get<Sheet[]>("/api/v1/sheet-row-send"), api.get<Template[]>("/api/v1/templates")]);
      setSheets(s);
      setTemplates(t.filter((x) => x.status === "APPROVED" && x.templateType !== "LIMITED_TIME_OFFER"));
      return s;
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load your sheets.");
      return null;
    }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const template = useMemo(() => templates.find((t) => t.id === form.templateId), [templates, form.templateId]);
  const needed = template ? varCount(template.bodyText) : 0;

  async function openSheet(s: Sheet) {
    setOpen(s); setErr(null); setNotice(null); setHeaders(null);
    const rs = s.rowSend;
    setForm({ templateId: rs?.templateId ?? "", phoneColumn: rs?.phoneColumn ?? "Phone", nameColumn: rs?.nameColumn ?? "Name", paramColumns: rs?.paramColumns ?? [], range: rs?.range ?? "" });
    try {
      setRecent((await api.get<{ recent: Recent[] }>(`/api/v1/sheet-row-send/${s.id}`)).recent);
    } catch { setRecent([]); }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!open) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      const out = await api.put<{ headers: string[]; existingRows: number }>(`/api/v1/sheet-row-send/${open.id}`, {
        templateId: form.templateId, phoneColumn: form.phoneColumn, nameColumn: form.nameColumn.trim() || null,
        paramColumns: form.paramColumns.slice(0, needed), range: open.authMethod === "OAUTH" ? form.range.trim() || null : null,
      });
      setHeaders(out.headers);
      setNotice(open.rowSend?.enabled && (open.rowSend.range ?? "") === form.range.trim()
        ? "Settings saved. The existing row progress was kept."
        : `Turned on after ${out.existingRows} existing row${out.existingRows === 1 ? "" : "s"}. New rows are checked every 2 minutes.`);
      const s = await load();
      const fresh = s?.find((x) => x.id === open.id);
      if (fresh) setOpen(fresh);
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to turn it on.");
    } finally { setBusy(false); }
  }

  async function turnOff() {
    if (!open) return;
    setBusy(true); setErr(null);
    try {
      await api.delete(`/api/v1/sheet-row-send/${open.id}`);
      setNotice("Turned off. New rows won't be messaged.");
      const s = await load();
      const fresh = s?.find((x) => x.id === open.id);
      if (fresh) setOpen(fresh);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to turn off.");
    } finally { setBusy(false); }
  }

  async function checkNow() {
    if (!open) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      const r = await api.post<{ handled: number; sent: number; stopped: string | null }>(`/api/v1/sheet-row-send/${open.id}/run`, {});
      const [s, details] = await Promise.all([
        load(), api.get<{ recent: Recent[] }>(`/api/v1/sheet-row-send/${open.id}`),
      ]);
      const fresh = s?.find((x) => x.id === open.id);
      if (fresh) setOpen(fresh);
      setRecent(details.recent);
      setNotice([r.handled ? `Checked ${r.handled} row${r.handled === 1 ? "" : "s"}. ${r.sent} sent.` : "",
        r.stopped ? STOPPED[r.stopped] ?? "The sheet check paused." : ""].filter(Boolean).join(" ") || "No new rows.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to read the sheet.");
    } finally { setBusy(false); }
  }

  async function acknowledge(row: Recent) {
    if (!open) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.post(`/api/v1/sheet-row-send/${open.id}/recent/${row.id}/acknowledge`, {});
      setRecent((await api.get<{ recent: Recent[] }>(`/api/v1/sheet-row-send/${open.id}`)).recent);
      setNotice("Row reviewed. The next check can continue with later rows.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to record the review.");
    } finally { setBusy(false); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <p className="mb-2 text-sm"><Link href="/dashboard/integrations" className="text-slate-600 hover:underline">← Integrations</Link></p>
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">Google Sheets: message each new row</h1>
        <p className="max-w-2xl text-sm text-slate-500">
          Append each new submission below the existing rows to send an approved WhatsApp template. Keep processed rows in their original order and use a separate tab to sort or edit them.
        </p>
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {!sheets ? <p className="text-sm text-slate-500">Loading…</p> : sheets.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No Google Sheets connection yet. <Link href="/dashboard/integrations" className="font-semibold underline">Connect a sheet</Link> first.
        </p>
      ) : (
        <ul className="mb-6 grid gap-3 sm:grid-cols-2">
          {sheets.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => void openSheet(s)} className={`w-full rounded-lg border bg-white p-4 text-left ${open?.id === s.id ? "border-slate-900" : "border-slate-200 hover:border-slate-400"}`}>
                <span className="block font-semibold text-slate-900">{s.label}</span>
                <span className="text-xs text-slate-500">{s.authMethod === "OAUTH" ? "Google sign-in" : "Published link"} · {s.rowSend?.enabled ? "messaging new rows" : "off"}</span>
                {s.error && <span className="mt-1 block text-xs text-red-700">{s.error}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <section className="max-w-3xl space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">{open.label}</h2>
          <form onSubmit={save} className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600">Approved template
              <select required value={form.templateId} onChange={(e) => setForm({ ...form, templateId: e.target.value })} className={input}>
                <option value="">Choose a template</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.language}</option>)}
              </select>
            </label>
            {template && <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs text-slate-700">{template.bodyText}</p>}
            <p className="text-xs text-slate-500">Use the column titles from the sheet&apos;s first row.{headers ? ` This sheet has: ${headers.join(", ")}.` : ""}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600">Phone column
                <input required value={form.phoneColumn} onChange={(e) => setForm({ ...form, phoneColumn: e.target.value })} className={input} />
              </label>
              <label className="block text-xs font-semibold text-slate-600">Name column (optional)
                <input value={form.nameColumn} onChange={(e) => setForm({ ...form, nameColumn: e.target.value })} className={input} />
              </label>
              {Array.from({ length: needed }, (_, i) => (
                <label key={i} className="block text-xs font-semibold text-slate-600">{`Column for {{${i + 1}}}`}
                  <input required value={form.paramColumns[i] ?? ""} onChange={(e) => { const p = [...form.paramColumns]; p[i] = e.target.value; setForm({ ...form, paramColumns: p }); }} className={input} />
                </label>
              ))}
              {open.authMethod === "OAUTH" && (
                <label className="block text-xs font-semibold text-slate-600">Tab (optional)
                  <input value={form.range} onChange={(e) => setForm({ ...form, range: e.target.value })} placeholder="e.g. Orders" className={input} />
                </label>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Checking the sheet…" : open.rowSend?.enabled ? "Save" : "Turn on"}</button>
              {open.rowSend?.enabled && <button type="button" disabled={busy} onClick={() => void checkNow()} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Check now</button>}
              {open.rowSend?.enabled && <button type="button" disabled={busy} onClick={() => void turnOff()} className="rounded-md border border-red-200 px-4 py-2 text-sm text-red-700">Turn off</button>}
            </div>
          </form>
          {open.rowSend && <p className="text-xs text-slate-500">Rows up to row {open.rowSend.lastRow + 1} are done; new rows below that will be messaged.</p>}
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Recent rows</h3>
            {recent.length === 0 ? <p className="mt-1 text-sm text-slate-500">None yet.</p> : (
              <table className="mt-2 w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="py-1">Row</th><th className="py-1">Result</th><th className="py-1">Phone</th><th className="py-1">Details</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td className="py-1 pr-2">{r.rowNumber}</td>
                      <td className={`py-1 pr-2 text-xs font-semibold ${r.outcome === "sent" ? "text-emerald-700" : "text-red-700"}`}>{OUTCOME[r.outcome] ?? r.outcome}</td>
                      <td className="py-1 pr-2 font-mono text-xs">{r.phone ?? "—"}</td>
                      <td className="py-1 text-xs text-slate-600">
                        {r.detail ?? ""}
                        {r.outcome === "unconfirmed" && <button type="button" disabled={busy} onClick={() => void acknowledge(r)} className="mt-1 block rounded-md border border-slate-300 px-2 py-1 font-semibold text-slate-800 disabled:opacity-50">Continue without resending</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
    </DashboardShell>
  );
}
