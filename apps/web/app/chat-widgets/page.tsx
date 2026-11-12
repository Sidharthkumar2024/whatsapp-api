"use client";

// Chat Widgets — configure a floating WhatsApp button and copy the embed snippet
// to paste on any website. Opens wa.me with a prefilled message on click.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, API_BASE } from "../../src/lib/api";

interface Widget {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  welcomeMessage: string | null;
  buttonLabel: string;
  color: string;
  position: string;
  enabled: boolean;
  askConsent: boolean;
  consentText: string | null;
}

type FormState = Omit<Widget, "id"> & { id?: string };

const BLANK: FormState = {
  name: "",
  phoneNumber: "",
  prefilledMessage: "",
  welcomeMessage: "",
  buttonLabel: "Chat with us",
  color: "#25D366",
  position: "right",
  enabled: true,
  askConsent: false,
  consentText: "",
};

function snippetFor(id: string): string {
  return `<script src="${API_BASE}/api/v1/chat-widgets/${id}/widget.js" async></script>`;
}

export default function ChatWidgetsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [widgets, setWidgets] = useState<Widget[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      setWidgets(await api.get<Widget[]>("/api/v1/chat-widgets"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load chat widgets.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function patch(p: Partial<FormState>) {
    setForm((f) => (f ? { ...f, ...p } : f));
  }

  async function save() {
    if (!form) return;
    if (!form.name.trim() || !form.phoneNumber.trim()) {
      setErr("Name and WhatsApp number are required.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const payload = {
        name: form.name.trim(),
        phoneNumber: form.phoneNumber.trim(),
        prefilledMessage: form.prefilledMessage || undefined,
        welcomeMessage: form.welcomeMessage || undefined,
        buttonLabel: form.buttonLabel || undefined,
        color: form.color,
        position: form.position as "right" | "left",
        enabled: form.enabled,
        askConsent: form.askConsent,
        consentText: form.consentText?.trim() || null,
      };
      if (form.id) await api.patch(`/api/v1/chat-widgets/${form.id}`, payload);
      else await api.post("/api/v1/chat-widgets", payload);
      setForm(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the widget.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this widget?")) return;
    try {
      await api.delete(`/api/v1/chat-widgets/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the widget.");
    }
  }

  function copy(id: string) {
    navigator.clipboard?.writeText(snippetFor(id)).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Chat Widget</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Add a floating WhatsApp button to your website. Visitors tap it to start a chat — a
            website lead-capture channel.
          </p>
        </div>
        {!form && (
          <button
            onClick={() => setForm({ ...BLANK })}
            className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            New widget
          </button>
        )}
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {form && (
        <div className="mb-6 grid gap-6 rounded-lg border border-slate-200 bg-white p-5 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="font-medium text-slate-900">{form.id ? "Edit widget" : "New widget"}</h2>
            <input
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="Widget name (internal)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={form.phoneNumber}
              onChange={(e) => patch({ phoneNumber: e.target.value })}
              placeholder="WhatsApp number (e.g. 919876543210)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={form.buttonLabel}
              onChange={(e) => patch({ buttonLabel: e.target.value })}
              placeholder="Button label"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              value={form.prefilledMessage ?? ""}
              onChange={(e) => patch({ prefilledMessage: e.target.value })}
              placeholder="Prefilled message (opens in WhatsApp)"
              rows={2}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={form.welcomeMessage ?? ""}
              onChange={(e) => patch({ welcomeMessage: e.target.value })}
              placeholder="Tooltip / greeting (optional)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Color
                <input
                  type="color"
                  value={form.color}
                  onChange={(e) => patch({ color: e.target.value })}
                  className="h-8 w-12 rounded border border-slate-300"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Position
                <select
                  value={form.position}
                  onChange={(e) => patch({ position: e.target.value })}
                  className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                >
                  <option value="right">Bottom right</option>
                  <option value="left">Bottom left</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Enabled
              </label>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input type="checkbox" checked={form.askConsent} onChange={(e) => patch({ askConsent: e.target.checked })} className="rounded border-slate-300" />
                Ask for consent
              </label>
              <p className="mt-1 text-xs text-slate-500">
                Shows a tick box above the button. Visitors who tick it are recorded as opted in from your website when their chat arrives.
              </p>
              {form.askConsent && (
                <input value={form.consentText ?? ""} maxLength={120} placeholder="Send me updates on WhatsApp"
                  onChange={(e) => patch({ consentText: e.target.value })}
                  aria-label="Consent text" className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              )}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={save}
                disabled={busy}
                className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {form.id ? "Save changes" : "Create widget"}
              </button>
              <button onClick={() => setForm(null)} className="text-sm text-slate-500 hover:underline">
                Cancel
              </button>
            </div>
          </div>

          {/* live preview */}
          <div className="relative min-h-[220px] rounded-md border border-dashed border-slate-200 bg-slate-50">
            <span className="absolute left-3 top-2 text-xs uppercase tracking-wide text-slate-400">
              Preview
            </span>
            <div
              className="absolute bottom-4"
              style={{ [form.position === "left" ? "left" : "right"]: "16px" } as React.CSSProperties}
            >
              <span
                className="inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-white shadow-lg"
                style={{ background: form.color }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff">
                  <path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2z" />
                </svg>
                {form.buttonLabel || "Chat with us"}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {widgets.map((w) => (
          <div key={w.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-medium text-slate-900">
                  {w.name}{" "}
                  {!w.enabled && (
                    <span className="ml-1 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                      Disabled
                    </span>
                  )}
                </h3>
                <p className="text-sm text-slate-500">wa.me/{w.phoneNumber}</p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button onClick={() => setForm({ ...w })} className="text-emerald-700 hover:underline">
                  Edit
                </button>
                <button onClick={() => remove(w.id)} className="text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </div>
            <div className="mt-3">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">Embed snippet</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded bg-slate-900 px-3 py-2 text-xs text-slate-100">
                  {snippetFor(w.id)}
                </code>
                <button
                  onClick={() => copy(w.id)}
                  className="shrink-0 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copied === w.id ? "Copied!" : "Copy"}
                </button>
              </div>
            </div>
          </div>
        ))}
        {widgets.length === 0 && !form && (
          <div className="rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No chat widgets yet. Create one and paste the snippet on your website.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
