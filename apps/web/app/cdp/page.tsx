"use client";

// Customer timeline: find a contact by name, phone or email and read their
// conversations, calls, appointments and leads in one list. Accepts
// ?contactId= for links from a contact.

import { useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { contactIdentityLabel } from "../../src/lib/contactIdentity";
import { plainWords } from "../../src/lib/utils";

interface TimelineEvent {
  type: string;
  at: string;
  title: string;
  detail?: string;
  sourceId: string;
}

interface ContactOption {
  id: string;
  name: string | null;
  phoneNumber: string | null;
  channel?: string;
  email?: string | null;
}

const TYPE_STYLE: Record<string, string> = {
  conversation: "bg-emerald-50 text-emerald-700",
  call: "bg-blue-50 text-blue-700",
  appointment: "bg-slate-100 text-slate-700",
  lead: "bg-amber-50 text-amber-700",
};

const reachOf = (contact: ContactOption) =>
  contact.phoneNumber ? contactIdentityLabel({ phoneNumber: contact.phoneNumber, channel: contact.channel }) : contact.email || "No contact details";

const nameOf = (contact: ContactOption) =>
  contact.name?.trim() || reachOf(contact);

export default function CustomerTimelinePage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState<ContactOption[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ContactOption | null>(null);
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const latest = useRef("");
  const activity = useRef<HTMLElement>(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    const request = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: "8" });
      if (search.trim()) params.set("search", search.trim());
      api.get<ContactOption[]>(`/api/v1/contacts?${params}`, { signal: request.signal })
        .then((rows) => { if (!request.signal.aborted) { setMatches(rows); setSearchError(null); } })
        .catch((e) => {
          if (!request.signal.aborted) setSearchError(e instanceof ApiClientError ? e.message : "Unable to search contacts.");
        });
    }, 250);
    return () => { clearTimeout(timer); request.abort(); };
  }, [search, userId]);

  async function load(id: string) {
    latest.current = id;
    setBusy(true);
    setErr(null);
    setEvents(null);
    try {
      const data = await api.get<{ events: TimelineEvent[] }>(`/api/v1/cdp/contacts/${encodeURIComponent(id)}/timeline`);
      // A slower earlier contact must not replace the one just chosen.
      if (latest.current === id) setEvents(data.events);
    } catch (e) {
      if (latest.current === id) setErr(e instanceof ApiClientError ? e.message : "Unable to load this timeline.");
    } finally {
      if (latest.current === id) setBusy(false);
    }
  }

  useEffect(() => {
    if (!userId) return;
    const id = new URLSearchParams(window.location.search).get("contactId");
    if (!id) return;
    void load(id);
    void api.get<ContactOption>(`/api/v1/contacts/${encodeURIComponent(id)}`)
      .then((contact) => { if (latest.current === id) setSelected(contact); })
      .catch(() => undefined);
  }, [userId]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Customer timeline</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Pick a customer to see their chats, calls, appointments and leads in one place.
        </p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <section aria-label="Find a customer" className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search customers"
            placeholder="Name, phone or email"
            className="nx-workspace-field w-full"
          />
          {searchError && <p role="alert" className="px-1 pt-3 text-sm text-red-700">{searchError}</p>}
          {!searchError && matches === null && <p className="px-1 pt-3 text-sm text-slate-500">Loading customers…</p>}
          {!searchError && matches?.length === 0 && (
            <p className="px-1 pt-3 text-sm text-slate-500">
              {search.trim() ? "No customer matches this search." : "No contacts yet."}
            </p>
          )}
          <ul className="mt-2 space-y-1">
            {!searchError && matches?.map((contact) => (
              <li key={contact.id}>
                <button
                  type="button"
                  aria-pressed={selected?.id === contact.id}
                  onClick={() => {
                    setSelected(contact);
                    void load(contact.id);
                    // On a phone the activity sits below the list.
                    if (window.innerWidth < 1024) activity.current?.scrollIntoView({ block: "start" });
                  }}
                  className={`flex min-h-11 w-full flex-col justify-center rounded-lg px-3 py-1.5 text-left hover:bg-slate-50 ${selected?.id === contact.id ? "bg-emerald-50" : ""}`}
                >
                  <span className="max-w-full truncate text-sm font-medium text-slate-900">{nameOf(contact)}</span>
                  {contact.name?.trim() && (
                    <span className="max-w-full truncate text-xs text-slate-500">{reachOf(contact)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section ref={activity} aria-label="Activity" aria-busy={busy} className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          {selected && <h2 className="mb-4 text-base font-semibold text-slate-950">{nameOf(selected)}</h2>}
          {err ? (
            <p role="alert" className="text-sm text-red-700">{err}</p>
          ) : busy ? (
            <p className="py-6 text-center text-sm text-slate-500">Loading activity…</p>
          ) : !events ? (
            <p className="py-6 text-center text-sm text-slate-500">Choose a customer to see their activity.</p>
          ) : events.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No activity for this customer yet.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {events.map((ev) => (
                <li key={`${ev.type}-${ev.sourceId}`} className="relative">
                  <span className="absolute -left-[1.42rem] top-1.5 h-2.5 w-2.5 rounded-full bg-slate-300" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TYPE_STYLE[ev.type] ?? "bg-slate-100 text-slate-600"}`}>
                      {plainWords(ev.type)}
                    </span>
                    <span className="text-sm font-medium text-slate-900">{ev.title}</span>
                    <span className="text-xs text-slate-500">{new Date(ev.at).toLocaleString()}</span>
                  </div>
                  {ev.detail && <p className="mt-0.5 text-sm text-slate-600">{ev.detail}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
