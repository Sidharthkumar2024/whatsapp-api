"use client";

import { useState } from "react";
import { api, ApiClientError } from "../../../src/lib/api";

const EVENTS: ReadonlyArray<[string, string]> = [
  ["LEAD_CREATED", "New lead"], ["FORM_SUBMITTED", "WhatsApp form answered"], ["APPOINTMENT_BOOKED", "Appointment booked"],
  ["CONTACT_TAGGED", "Tag added to a contact"], ["CONTACT_OPTED_IN", "Contact agreed to messages"], ["CONTACT_OPTED_OUT", "Contact stopped messages"],
  ["CONVERSATION_ASSIGNED", "Chat assigned"], ["CAMPAIGN_COMPLETED", "Broadcast finished"], ["MESSAGE_RECEIVED", "Every message received"], ["MESSAGE_SENT", "Every message sent"],
];

/** Chooses which events one automation connection sends (ADR-132). */
export function ConnectionEvents({ id, label, config, onSaved }: { id: string; label: string; config: Record<string, unknown> | null; onSaved: () => Promise<void> }) {
  const saved = Array.isArray(config?.events) ? (config.events as string[]) : [];
  const [chosen, setChosen] = useState<string[]>(saved);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = chosen.length !== saved.length || chosen.some((event) => !saved.includes(event));

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      await api.patch(`/api/v1/integrations/${id}`, { config: { ...(config ?? {}), events: EVENTS.map(([key]) => key).filter((key) => chosen.includes(key)) } });
      setMessage({ ok: true, text: "Events saved." });
      await onSaved();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof ApiClientError ? error.message : "The events were not saved. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
      <summary className="flex min-h-8 cursor-pointer items-center text-xs font-semibold text-[var(--nx-text)]">
        {saved.length ? `Sends ${saved.length} event${saved.length === 1 ? "" : "s"}` : "No events chosen yet"}
      </summary>
      <fieldset disabled={busy} className="mt-2">
        <legend className="sr-only">Events sent to {label}</legend>
        <div className="grid gap-1">
          {EVENTS.map(([key, name]) => (
            <label key={key} className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-[var(--nx-text)]">
              <input type="checkbox" checked={chosen.includes(key)} className="size-4 accent-emerald-700"
                onChange={(event) => setChosen((list) => event.target.checked ? [...list, key] : list.filter((item) => item !== key))} />
              {name}
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--nx-muted)]">Message events can use many paid tasks in your automation tool.</p>
        <button type="button" onClick={() => void save()} disabled={!changed} className="nx-workspace-button nx-workspace-button-primary mt-2 min-h-10">{busy ? "Saving…" : "Save events"}</button>
      </fieldset>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-2 text-xs ${message.ok ? "text-[var(--nx-muted)]" : "text-rose-700"}`}>{message.text}</p>}
    </details>
  );
}
