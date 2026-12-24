"use client";

import { phoneLabel } from "../lib/contactIdentity";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../lib/api";

type Contact = { name: string; phoneNumber: string };
type Chat = { id: string; contact: Contact; sender: string; lastMessageAt: string | null };
type Schedule = { id: string; conversationId: string; scheduledAt: string; status: string; contact?: Contact | null; error?: string | null };
type SchedulePage = { items: Schedule[]; nextCursor: string | null };

const inputClass = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const buttonClass = "rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 disabled:opacity-50";
const statusLabels: Record<string, string> = {
  SCHEDULED: "Scheduled", RUNNING: "Running", WAITING: "Waiting in flow", COMPLETED: "Completed",
  FAILED: "Failed", ABORTED: "Cancelled",
};

function requestError(error: unknown, fallback: string) {
  return error instanceof ApiClientError ? error.message : fallback;
}

function localTimeToUtc(value: string): string | null {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime()) || instant.getTime() <= Date.now()) return null;
  const local = new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return value === local ? instant.toISOString() : null;
}

export function FlowSchedulePanel({ flowId, configured, enabled }: { flowId: string; configured: boolean; enabled: boolean }) {
  const endpoint = `/api/v1/flows/${flowId}/schedules`;
  const conversationsEndpoint = `/api/v1/flows/${flowId}/schedule-conversations`;
  const [page, setPage] = useState<SchedulePage>({ items: [], nextCursor: null });
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState("");
  const [query, setQuery] = useState("");
  const [dateTime, setDateTime] = useState("");
  const [listing, setListing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void api.get<SchedulePage>(endpoint, options).then(setPage).catch((e) => {
      if (!controller.signal.aborted) setError(requestError(e, "Unable to load schedules."));
    });
    if (enabled) {
      void api.get<Chat[]>(conversationsEndpoint, options).then(setChats).catch((e) => {
        if (!controller.signal.aborted) setError(requestError(e, "Unable to load WhatsApp conversations."));
      });
    }
    return () => controller.abort();
  }, [conversationsEndpoint, endpoint, enabled]);

  async function loadPage(cursor?: string) {
    setListing(true);
    setError(null);
    try {
      const result = await api.get<SchedulePage>(`${endpoint}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      setPage((current) => cursor ? { ...result, items: [...current.items, ...result.items] } : result);
    } catch (e) {
      setError(requestError(e, "Unable to load schedules."));
    } finally {
      setListing(false);
    }
  }

  async function searchChats(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearching(true);
    setError(null);
    try {
      const result = await api.get<Chat[]>(`${conversationsEndpoint}?q=${encodeURIComponent(query.trim())}`);
      setChats(result);
      setChatId((current) => result.some(({ id }) => id === current) ? current : "");
    } catch (e) {
      setError(requestError(e, "Unable to search WhatsApp conversations."));
    } finally {
      setSearching(false);
    }
  }

  async function createSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    const iso = localTimeToUtc(dateTime);
    if (!iso) return setError("Choose a valid future time in your local time zone.");
    if (!chatId) return;
    setSaving("new");
    setError(null);
    try {
      const schedule = await api.post<Schedule>(endpoint, { conversationId: chatId, dateTime: iso });
      setNotice(schedule.status === "SCHEDULED" ? "Flow scheduled." : `This schedule is already ${statusLabels[schedule.status]?.toLowerCase() ?? schedule.status.toLowerCase()}.`);
      await loadPage();
    } catch (e) {
      setError(requestError(e, "Unable to schedule the flow."));
    } finally {
      setSaving(null);
    }
  }

  async function cancelSchedule(id: string) {
    setNotice(null);
    setSaving(id);
    setError(null);
    try {
      const updated = await api.delete<Schedule>(`${endpoint}/${id}`);
      setPage((current) => ({ ...current, items: current.items.map((item) => item.id === id ? { ...item, ...updated } : item) }));
      setNotice("Schedule cancelled.");
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 409) await loadPage();
      setError(requestError(e, "Unable to cancel the schedule."));
    } finally {
      setSaving(null);
    }
  }

  if (!configured && page.items.length === 0) return null;

  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white p-4" aria-label="Scheduled flow runs">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Scheduled runs</h2>
        <button type="button" className={buttonClass} disabled={listing || saving !== null} onClick={() => void loadPage()}>Refresh</button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      {notice ? <p role="status" className="mt-2 text-sm text-emerald-700">{notice}</p> : null}
      {configured && enabled ? (
        <>
          <form onSubmit={(event) => void searchChats(event)} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-48 text-xs font-medium text-slate-700">Find a contact
              <input value={query} onChange={(event) => setQuery(event.target.value)} className={inputClass} placeholder="Name or phone number" maxLength={80} />
            </label>
            <button type="submit" className={buttonClass} disabled={searching}>{searching ? "Searching…" : "Search"}</button>
          </form>
          <form onSubmit={(event) => void createSchedule(event)} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="min-w-60 text-xs font-medium text-slate-700">Primary-number WhatsApp conversation
              <select aria-label="Primary-number WhatsApp conversation" required value={chatId} onChange={(event) => setChatId(event.target.value)} className={inputClass}>
                <option value="">{chats.length ? "Choose a conversation" : "No eligible conversations found"}</option>
                {chats.map((chat) => <option key={chat.id} value={chat.id}>
                  {chat.contact.name} · {phoneLabel(chat.contact.phoneNumber)} · {chat.sender}{chat.lastMessageAt ? ` · ${new Date(chat.lastMessageAt).toLocaleString()}` : ""}
                </option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">Date and time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              <input required type="datetime-local" value={dateTime} onChange={(event) => setDateTime(event.target.value)} className={inputClass} />
            </label>
            <button type="submit" className={buttonClass} disabled={saving !== null || listing || !chatId || !dateTime}>
              {saving === "new" ? "Scheduling…" : "Schedule run"}
            </button>
          </form>
          <p className="mt-2 text-xs text-slate-600">The currently published flow runs on the connected primary WhatsApp number at the chosen time.</p>
        </>
      ) : configured ? <p className="mt-2 text-xs text-slate-600">Publish and activate this flow to schedule a run.</p> : null}
      {configured && page.items.some((item) => item.status === "SCHEDULED") ? (
        <p className="mt-2 text-xs text-slate-600">The worker cancels a scheduled run if its flow is paused or unpublished when the run is due.</p>
      ) : null}
      {page.items.length ? (
        <ul className="mt-3 divide-y divide-slate-100">
          {page.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs text-slate-700">
              <div>
                <p className="font-medium">{item.contact ? `${item.contact.name} · ${phoneLabel(item.contact.phoneNumber)}` : "Conversation unavailable"}</p>
                <p><time dateTime={item.scheduledAt}>{new Date(item.scheduledAt).toLocaleString()}</time> · {statusLabels[item.status] ?? item.status}</p>
                {item.error ? <p className="text-slate-500">{item.error}</p> : null}
              </div>
              {item.status === "SCHEDULED" ? <button type="button" className={buttonClass} disabled={saving !== null || listing} onClick={() => void cancelSchedule(item.id)}>
                {saving === item.id ? "Cancelling…" : "Cancel schedule"}
              </button> : null}
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-xs text-slate-500">No scheduled runs.</p>}
      {page.nextCursor ? <button type="button" className={buttonClass} disabled={listing || saving !== null} onClick={() => void loadPage(page.nextCursor ?? undefined)}>Load more schedules</button> : null}
    </section>
  );
}
