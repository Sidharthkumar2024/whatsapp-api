"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { WebhookHealthBadge, type WebhookHealth } from "../../src/components/WebhookHealthBadge";

interface Webhook {
  id: string;
  url: string;
  events: string[];
  isActive: boolean;
  health?: WebhookHealth;
  secret: string;
  createdAt: string;
}

const DEFAULT_EVENTS = ["MESSAGE_RECEIVED", "APPOINTMENT_BOOKED"];

interface WebhookLog {
  id: string;
  webhookId: string;
  event: string;
  payload: string;
  statusCode: number | null;
  response: string | null;
  error: string | null;
  attempt: number;
  nextRetryAt: string | null;
  deliveryId?: string | null;
  createdAt: string;
}

const EVENT_GROUPS = [
  { label: "Messaging", events: ["MESSAGE_SENT", "MESSAGE_RECEIVED", "MESSAGE_STATUS", "MESSAGE_ECHO", "CONVERSATION_ASSIGNED"] },
  { label: "Contacts and leads", events: ["LEAD_CREATED", "CONTACT_TAGGED", "CONTACT_OPTED_IN", "CONTACT_OPTED_OUT"] },
  { label: "Campaigns, appointments and forms", events: ["CAMPAIGN_COMPLETED", "APPOINTMENT_BOOKED", "FORM_SUBMITTED"] },
  { label: "Reminders", events: ["REMINDER_SENT", "REMINDER_FAILED", "REMINDER_SKIPPED"] },
  { label: "WhatsApp connection", events: ["TOKEN_EXPIRING"] },
];

type DeliveryFilter = "all" | "retry" | "failed" | "delivered";

function deliveryState(log: WebhookLog): Exclude<DeliveryFilter, "all"> {
  if (log.statusCode !== null && log.statusCode >= 200 && log.statusCode < 300) return "delivered";
  return log.nextRetryAt ? "retry" : "failed";
}

function searchText(value: string): string {
  return value.toLowerCase().trim().replaceAll("_", " ");
}

export default function WebhooksPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [items, setItems] = useState<Webhook[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [url, setUrl] = useState("https://");
  const [chosen, setChosen] = useState<string[]>(DEFAULT_EVENTS);
  const [enabledOnCreate, setEnabledOnCreate] = useState(true);
  const [eventSearch, setEventSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [secretRevealed, setSecretRevealed] = useState<{
    id: string;
    secret: string;
    rotated?: boolean;
  } | null>(null);
  const [retryNote, setRetryNote] = useState<{ logId: string; text: string; ok: boolean } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logResult, setLogResult] = useState<{ webhookId: string; logs: WebhookLog[]; error?: string } | null>(null);
  const [logRevision, setLogRevision] = useState(0);
  const [logSearch, setLogSearch] = useState("");
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>("all");
  const [testingId, setTestingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; text: string; ok: boolean } | null>(null);

  async function refresh() {
    try {
      const data = await api.get<Webhook[]>("/api/v1/webhooks");
      setItems(data);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Load failed");
    }
  }

  useEffect(() => {
    if (user) refresh();
  }, [user]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    api
      .get<WebhookLog[]>(`/api/v1/webhooks/${selectedId}/logs`, { signal: controller.signal })
      .then((logs) => {
        if (!controller.signal.aborted) setLogResult({ webhookId: selectedId, logs });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLogResult({ webhookId: selectedId, logs: [], error: error instanceof ApiClientError ? error.message : "Unable to load delivery logs." });
      });
    return () => controller.abort();
  }, [logRevision, selectedId]);

  useEffect(() => {
    if (!editingId) return;
    const firstEvent = formRef.current?.querySelector<HTMLButtonElement>("button[aria-pressed]");
    firstEvent?.scrollIntoView({ block: "nearest" });
    firstEvent?.focus({ preventScroll: true });
  }, [editingId]);

  function toggleLogSelection(id: string) {
    setSelectedId(selectedId === id ? null : id);
    setLogSearch("");
    setDeliveryFilter("all");
    setLogRevision((revision) => revision + 1);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setUrl("https://");
    setChosen(DEFAULT_EVENTS);
    setEnabledOnCreate(true);
    setEventSearch("");
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    if (chosen.length === 0) {
      setErr("Pick at least one event.");
      return;
    }
    setBusy(true);
    try {
      if (editingId) {
        await api.patch(`/api/v1/webhooks/${editingId}`, { events: chosen });
      } else {
        const created = await api.post<Webhook>("/api/v1/webhooks", { url: url.trim(), events: chosen, isActive: enabledOnCreate });
        setSecretRevealed({ id: created.id, secret: created.secret });
      }
      closeForm();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(w: Webhook) {
    try {
      await api.patch(`/api/v1/webhooks/${w.id}`, { isActive: !w.isActive });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Toggle failed");
    }
  }

  async function sendTest(id: string) {
    if (testingId) return;
    setTestingId(id);
    setErr(null);
    setTestResult(null);
    try {
      const r = await api.post<{ ok: boolean; statusCode: number | null; error: string | null }>(`/api/v1/webhooks/${id}/test`, {});
      setTestResult({ id, text: r.ok ? `Test delivered (HTTP ${r.statusCode}).` : `Test failed: ${r.error ?? `HTTP ${r.statusCode}`}`, ok: r.ok });
      setSelectedId(id);
      setLogSearch("");
      setDeliveryFilter("all");
      setLogRevision((revision) => revision + 1);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Test failed");
    } finally {
      setTestingId(null);
    }
  }

  // ADR-088: new signing secret, shown once. The old one stops working at once.
  async function rotate(id: string) {
    if (!confirm("Make a new signing secret? The current one stops working right away, so update your receiver straight after.")) return;
    setErr(null);
    try {
      const r = await api.post<{ id: string; secret: string }>(`/api/v1/webhooks/${id}/rotate-secret`, {});
      setSecretRevealed({ id: r.id, secret: r.secret, rotated: true });
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Couldn't make a new secret");
    }
  }

  async function retry(log: WebhookLog) {
    if (retryingId) return;
    setRetryingId(log.id);
    setRetryNote(null);
    try {
      const r = await api.post<{ ok: boolean; statusCode: number | null; error: string | null }>(
        `/api/v1/webhooks/${log.webhookId}/logs/${log.id}/retry`, {},
      );
      setRetryNote({ logId: log.id, ok: r.ok, text: r.ok ? `Delivered (HTTP ${r.statusCode}).` : `Still failing: ${r.error ?? `HTTP ${r.statusCode}`}` });
      setLogRevision((revision) => revision + 1);
    } catch (e) {
      setRetryNote({ logId: log.id, ok: false, text: e instanceof ApiClientError ? e.message : "Retry failed" });
    } finally {
      setRetryingId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this webhook subscription?")) return;
    try {
      await api.delete(`/api/v1/webhooks/${id}`);
      if (selectedId === id) setSelectedId(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed");
    }
  }

  if (loading || !user) return <PortalLoading />;
  const selectedLogs = logResult?.webhookId === selectedId ? logResult : null;
  const visibleGroups = EVENT_GROUPS.map(({ label, events }) => ({
    label, events: events.filter(event => searchText(`${label} ${event}`).includes(searchText(eventSearch))),
  })).filter(({ events }) => events.length > 0);
  const matchingEvents = visibleGroups.flatMap(({ events }) => events);
  const visibleLogs = (selectedLogs?.logs ?? []).filter(log => {
    const searchable = searchText(`${log.event} ${log.deliveryId ?? ""} ${log.statusCode ?? ""}`);
    return searchable.includes(searchText(logSearch)) && (deliveryFilter === "all" || deliveryState(log) === deliveryFilter);
  });

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row">
        <div>
          <h1 className="text-2xl font-semibold">Webhooks</h1>
          <p className="text-sm text-[var(--nx-muted)]">
            Subscribe an external URL to platform events. Every delivery is signed; failed deliveries are retried for about 21 hours.
          </p>
          <details className="mt-2 max-w-3xl text-xs text-[var(--nx-muted)]">
            <summary className="cursor-pointer font-medium text-[var(--nx-text)]">How to check a delivery is really from us</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li><code>X-NexaFlow-Signature-256: t=&lt;seconds&gt;,v1=&lt;hex&gt;</code> — HMAC-SHA256 of <code>&lt;t&gt;.&lt;raw body&gt;</code> with your secret. Reject it if <code>t</code> is more than 5 minutes from now.</li>
              <li><code>X-NexaFlow-Delivery</code> stays the same on every retry — use it to ignore repeats.</li>
              <li><code>X-NexaFlow-Event</code> names the event. The older <code>X-NexaFlow-Signature: sha256=…</code> (body only) is still sent.</li>
              <li>Failed deliveries are retried after 1 min, 5 min, 30 min, 2 h, 6 h and 12 h. You can also retry one now from its log.</li>
            </ul>
          </details>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => (showForm ? closeForm() : setShowForm(true))}
          className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4"
        >
          {showForm ? "Cancel" : "+ New webhook"}
        </button>
      </header>

      {secretRevealed && (
        <div className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="font-medium">
            {secretRevealed.rotated ? "✓ New signing secret made." : "✓ Webhook created."} Copy the signing secret — it won't be shown again:
          </div>
          <code className="mt-2 block break-all rounded bg-[var(--nx-surface)] p-2 font-mono text-xs">
            {secretRevealed.secret}
          </code>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(secretRevealed.secret);
                setErr(null);
              } catch {
                setErr("Could not copy the signing secret. Select it and copy it manually.");
              }
            }}
            className="nx-workspace-button mt-2 min-h-10"
          >
            Copy secret
          </button>
          <button
            onClick={() => setSecretRevealed(null)}
            className="nx-workspace-button ml-2 mt-2 min-h-10"
          >
            Dismiss
          </button>
        </div>
      )}

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form
          ref={formRef}
          onSubmit={submit}
          className="mb-6 space-y-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5"
        >
          {editingId ? (
            <div>
              <h2 className="text-sm font-semibold text-[var(--nx-text)]">Edit events</h2>
              <p className="mt-1 break-all font-mono text-xs text-[var(--nx-muted)]">{url}</p>
            </div>
          ) : (
            <div>
              <label htmlFor="webhook-endpoint" className="block text-sm font-medium text-[var(--nx-text)]">
                Endpoint URL
              </label>
              <input
                id="webhook-endpoint"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://your-server.example.com/nexaflow-webhook"
                className="nx-workspace-field mt-2 min-h-10 w-full"
              />
            </div>
          )}
          <fieldset className="space-y-4">
            <legend className="text-base font-semibold text-[var(--nx-text)]">Events to subscribe to</legend>
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-[1_1_15rem] text-sm font-medium">
                Search events
                <input type="search" value={eventSearch} onChange={event => setEventSearch(event.target.value)} placeholder="Message, contact, reminder…" className="nx-workspace-field mt-1 block min-h-10 w-full" />
              </label>
              <button type="button" disabled={matchingEvents.length === 0 || matchingEvents.every(event => chosen.includes(event))}
                className="nx-workspace-button min-h-10" onClick={() => setChosen(current => [...new Set([...current, ...matchingEvents])])}>Select shown</button>
              <button type="button" disabled={chosen.length === 0} className="nx-workspace-button min-h-10" onClick={() => setChosen([])}>Clear selection</button>
            </div>
            <p className="text-sm text-[var(--nx-muted)]" aria-live="polite">{chosen.length} {chosen.length === 1 ? "event" : "events"} selected</p>
            {!visibleGroups.length && <p className="text-sm text-[var(--nx-muted)]">No events match this search.</p>}
            <div className="grid gap-3 lg:grid-cols-2">
              {visibleGroups.map(({ label, events }) => (
                <section key={label} className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3.5">
                  <h3 className="mb-2 text-sm font-semibold">{label}</h3>
                  <div className="flex flex-wrap gap-2">
                  {events.map((ev) => {
                const on = chosen.includes(ev);
                return (
                  <button
                    type="button"
                    key={ev}
                    aria-pressed={on}
                    onClick={() =>
                      setChosen((cs) =>
                        on ? cs.filter((c) => c !== ev) : [...cs, ev],
                      )
                    }
                    className={`nx-workspace-button min-h-11 font-mono text-xs ${
                      on
                        ? "nx-workspace-button-primary"
                        : "border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
                    }`}
                  >
                    {ev}
                  </button>
                );
                  })}
                  </div>
                </section>
              ))}
            </div>
          </fieldset>
          {!editingId && (
            <label className="flex items-start gap-3 rounded-xl border border-[var(--nx-border)] px-4 py-3">
              <input type="checkbox" checked={!enabledOnCreate} onChange={event => setEnabledOnCreate(!event.target.checked)} className="mt-1 size-4 accent-emerald-700" />
              <span><span className="block text-sm font-semibold">Create paused</span><span className="block text-sm text-[var(--nx-muted)]">Turn on automatic deliveries when your receiver is ready.</span></span>
            </label>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy || chosen.length === 0}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 px-5"
            >
              {busy ? "Saving…" : editingId ? "Save events" : "Create webhook"}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <div className="overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]">
            <table className="w-full text-sm">
              <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                <tr>
                  <th className="px-4 py-3">URL</th>
                  <th className="px-4 py-3">Events</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Health</th>
                  <th className="px-4 py-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {items.map((w) => (
                  <tr
                    key={w.id}
                    onClick={() => toggleLogSelection(w.id)}
                    className={`cursor-pointer ${
                      selectedId === w.id ? "bg-[var(--nx-control-selected)]" : "hover:bg-[var(--nx-surface-raised)]"
                    }`}
                  >
                    <td className="px-4 py-3">
                      <button type="button" aria-pressed={selectedId === w.id} onClick={(event) => {
                        event.stopPropagation();
                        toggleLogSelection(w.id);
                      }} className="min-h-10 break-all text-left font-mono text-xs font-medium text-[var(--ag-green-strong)] hover:underline">
                        {w.url}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {w.events.map((e) => (
                          <span
                            key={e}
                            className="rounded-full bg-[var(--nx-surface-raised)] px-1.5 py-0.5 text-[10px]"
                          >
                            {e}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggle(w);
                        }}
                        className={`min-h-9 rounded-full px-2.5 py-1 text-xs ${
                          w.isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
                        }`}
                      >
                        {w.isActive ? "Active" : "Paused"}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <WebhookHealthBadge health={w.health} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {testResult?.id === w.id && (
                        <span role="status" className={`mr-3 text-xs ${testResult.ok ? "text-emerald-700" : "text-red-600"}`}>{testResult.text}</span>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          setErr(null);
                          setEditingId(w.id);
                          setUrl(w.url);
                          setChosen(w.events);
                          setEventSearch("");
                          setShowForm(true);
                        }}
                        className="nx-workspace-button mr-2 mt-1 min-h-9"
                      >
                        Edit events
                      </button>
                      <button
                        type="button"
                        disabled={testingId !== null}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void sendTest(w.id);
                        }}
                        className="nx-workspace-button mr-2 mt-1 min-h-9"
                      >
                        {testingId === w.id ? "Sending test…" : "Send test"}
                      </button>
                      <button
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void rotate(w.id);
                        }}
                        className="nx-workspace-button mr-2 mt-1 min-h-9"
                      >
                        New secret
                      </button>
                      <button
                        onClick={(ev) => {
                          ev.stopPropagation();
                          remove(w.id);
                        }}
                        className="nx-workspace-button nx-action-danger mt-1 min-h-9"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]"
                    >
                      No webhooks yet. Add one to receive event notifications.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-1">
          <section className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4" aria-labelledby="webhook-deliveries-heading">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="webhook-deliveries-heading" className="font-semibold">Delivery logs</h2>
              {selectedId && <button type="button" className="nx-workspace-button min-h-10" onClick={() => setLogRevision(revision => revision + 1)}><RefreshCw size={15} aria-hidden="true" /> Refresh logs</button>}
            </div>
            {!selectedId ? (
              <p className="text-sm text-[var(--nx-muted)]">Select a webhook to view its recent attempts.</p>
            ) : !selectedLogs ? (
              <p role="status" className="text-sm text-[var(--nx-muted)]">Loading delivery logs…</p>
            ) : selectedLogs.error ? (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">{selectedLogs.error}</p>
            ) : selectedLogs.logs.length === 0 ? (
              <p className="text-sm text-[var(--nx-muted)]">No delivery attempts recorded.</p>
            ) : (
              <div className="space-y-3">
                <label className="block text-sm font-medium">Search attempts
                  <input type="search" placeholder="Event, delivery ID or HTTP status" value={logSearch} onChange={event => setLogSearch(event.target.value)} className="nx-workspace-field mt-1 block min-h-10 w-full" />
                </label>
                <label className="block text-sm font-medium">Delivery status
                  <select value={deliveryFilter} onChange={event => setDeliveryFilter(event.target.value as DeliveryFilter)} className="nx-workspace-field nx-workspace-select mt-1 block min-h-10 w-full">
                    <option value="all">All statuses</option>
                    <option value="retry">Retry scheduled</option>
                    <option value="failed">Failed</option>
                    <option value="delivered">Delivered</option>
                  </select>
                </label>
                <p className="text-xs text-[var(--nx-muted)]" aria-live="polite">{visibleLogs.length} of {selectedLogs.logs.length} recent attempts</p>
                {!visibleLogs.length && <p className="text-sm text-[var(--nx-muted)]">No attempts match these filters.</p>}
                {visibleLogs.map((l) => (
                  <details
                    key={l.id}
                    className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3"
                  >
                    <summary className="flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-2 py-2 text-xs">
                      <span className="min-w-0 break-words">
                        <b className="font-mono">{l.event}</b>{" "}
                        <span
                          className={`ml-2 rounded px-1.5 py-0.5 text-[10px] ${
                            l.statusCode && l.statusCode >= 200 && l.statusCode < 300
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {l.statusCode ?? "ERR"}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-[var(--nx-muted)]">
                        Attempt {l.attempt} <ChevronDown size={14} aria-hidden="true" />
                      </span>
                    </summary>
                    <div className="space-y-2 pb-3 text-sm">
                      <p className="text-xs text-[var(--nx-muted)]"><time dateTime={l.createdAt}>{new Date(l.createdAt).toLocaleString()}</time></p>
                      {l.error && (
                        <div className="break-words font-mono text-[10px] text-red-700 dark:text-red-300">
                          {l.error}
                        </div>
                      )}
                      {l.response && (
                        <pre className="overflow-auto rounded bg-[var(--nx-surface)] p-1 font-mono text-[10px]">
                          {l.response.slice(0, 300)}
                        </pre>
                      )}
                      {l.nextRetryAt && (
                        <div className="text-[10px] text-[var(--nx-muted)]">
                          retry: {new Date(l.nextRetryAt).toLocaleString()}
                        </div>
                      )}
                      {l.deliveryId && (
                        <div className="break-all text-[10px] text-[var(--nx-muted)]">delivery: <span className="font-mono">{l.deliveryId}</span></div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {deliveryState(l) !== "delivered" && <button
                          type="button"
                          onClick={() => void retry(l)}
                          disabled={retryingId !== null}
                          className="nx-workspace-button min-h-10"
                        >
                          {retryingId === l.id ? "Retrying…" : "Retry now"}
                        </button>}
                        {retryNote?.logId === l.id && (
                          <span role="status" className={`text-[10px] ${retryNote.ok ? "text-emerald-700" : "text-red-600"}`}>{retryNote.text}</span>
                        )}
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </DashboardShell>
  );
}
