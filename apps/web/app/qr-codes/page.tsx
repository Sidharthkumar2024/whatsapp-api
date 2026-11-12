"use client";

// Marketing → QR Codes. Click-to-WhatsApp QR codes: each encodes a wa.me deep
// link (phone + prefilled text). The QR SVG is rendered server-side.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface QrCode {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  scanCount: number;
  waUrl: string;
  svg: string;
}

const EMPTY = { name: "", phoneNumber: "", prefilledMessage: "", optIn: false, optInRef: "" };

// Opt-in codes add "#optin-<ref>" to the message. When that message arrives the
// contact is recorded as opted in from this code.
const OPT_IN_MARK = /\s*#optin(?:-([a-z0-9_-]{1,40}))?\s*$/i;
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
function splitOptIn(message: string | null) {
  const m = (message ?? "").match(OPT_IN_MARK);
  return m ? { text: (message ?? "").replace(OPT_IN_MARK, ""), optIn: true, ref: m[1] ?? "" } : { text: message ?? "", optIn: false, ref: "" };
}

function downloadSvg(name: string, svg: string) {
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "qr-code"}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function QrCodesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<QrCode[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<QrCode[]>("/api/v1/qr-codes"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load QR codes.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function reset() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
  }

  function startEdit(q: QrCode) {
    setEditingId(q.id);
    const parts = splitOptIn(q.prefilledMessage);
    setForm({
      name: q.name,
      phoneNumber: q.phoneNumber,
      prefilledMessage: parts.text,
      optIn: parts.optIn,
      optInRef: parts.ref,
    });
    setShowForm(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        phoneNumber: form.phoneNumber,
        prefilledMessage: form.optIn
          ? `${form.prefilledMessage.trim()} #optin-${slug(form.optInRef || form.name) || "qr"}`.trim()
          : form.prefilledMessage || undefined,
      };
      if (editingId) await api.patch(`/api/v1/qr-codes/${editingId}`, payload);
      else await api.post("/api/v1/qr-codes", payload);
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the QR code.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this QR code?")) return;
    try {
      await api.delete(`/api/v1/qr-codes/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the QR code.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">QR Codes</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Generate click-to-WhatsApp QR codes — scanning opens a chat with your number and a
            prefilled message.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "Create QR code"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 grid max-w-2xl gap-3 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <label className="block text-sm font-medium text-slate-700">Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Menu QR, Storefront poster"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">WhatsApp number (with country code)</label>
            <input
              required
              value={form.phoneNumber}
              onChange={(e) => setForm((f) => ({ ...f, phoneNumber: e.target.value }))}
              placeholder="e.g. +1 555 123 4567"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Prefilled message (optional)</label>
            <input
              value={form.prefilledMessage}
              onChange={(e) => setForm((f) => ({ ...f, prefilledMessage: e.target.value }))}
              placeholder="e.g. Hi! I'd like to see the menu"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="rounded-md border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={form.optIn} onChange={(e) => setForm((f) => ({ ...f, optIn: e.target.checked }))} />
              Record opt-in from this code
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Adds a short code to the message. When someone sends it, they are recorded as opted in from this QR, and any “Opt-in” chatbot starts.
            </p>
            {form.optIn && (
              <label className="mt-2 block text-xs text-slate-600">Reference (shows in reports)
                <input value={form.optInRef} maxLength={40} placeholder={slug(form.name) || "poster"}
                  onChange={(e) => setForm((f) => ({ ...f, optInRef: e.target.value }))}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </label>
            )}
          </div>
          <div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? "Saving…" : editingId ? "Update" : "Create"}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((q) => (
          <div key={q.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div
              className="mx-auto h-40 w-40 [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: q.svg }}
            />
            <h3 className="mt-3 font-medium text-slate-900">{q.name}</h3>
            <p className="text-xs text-slate-500">{q.phoneNumber}</p>
            {q.prefilledMessage && (
              <p className="mt-1 line-clamp-2 text-xs text-slate-400">“{q.prefilledMessage}”</p>
            )}
            <p className="mt-1 text-xs text-slate-400">{q.scanCount} scans</p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
              <a href={q.waUrl} target="_blank" rel="noreferrer" className="text-emerald-700 hover:underline">
                Open link
              </a>
              <button onClick={() => downloadSvg(q.name, q.svg)} className="text-slate-700 hover:underline">
                Download
              </button>
              <button onClick={() => startEdit(q)} className="text-slate-700 hover:underline">
                Edit
              </button>
              <button onClick={() => remove(q.id)} className="text-red-600 hover:underline">
                Delete
              </button>
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No QR codes yet. Create one to put a scannable WhatsApp link on posters, packaging, or your
            storefront.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
