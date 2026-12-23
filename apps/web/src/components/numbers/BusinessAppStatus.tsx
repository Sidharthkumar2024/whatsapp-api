"use client";

import { useState } from "react";
import { api } from "../../lib/api";

export interface BusinessAppLink {
  connectedAt: string | null;
  disconnectedAt: string | null;
  contactsAdded: number;
  contactsRequested: boolean;
  historyRequested: boolean;
  historyProgress: number | null;
  historyDeclined: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function businessAppSummary(link: BusinessAppLink, now = Date.now()) {
  const canImport = !link.disconnectedAt && !!link.connectedAt && now - Date.parse(link.connectedAt) < DAY_MS;
  const missed = "Not imported. Meta allows this only in the first 24 hours after connecting.";
  return {
    contacts: link.contactsRequested ? link.contactsAdded ? `${link.contactsAdded.toLocaleString("en-IN")} new contacts added` : "Requested. New contacts appear as Meta sends them." : canImport ? "Not started" : missed,
    history: link.historyDeclined ? "Not shared. Past chats were turned off on the phone." : link.historyProgress === 100 ? "Past chats imported"
      : link.historyProgress !== null ? `Importing, ${link.historyProgress}% done` : link.historyRequested ? "Requested. Chats appear as Meta sends them." : canImport ? "Not started" : missed,
    retry: { contacts: canImport && !link.contactsRequested, history: canImport && !link.historyRequested && !link.historyDeclined },
  };
}

export function BusinessAppStatus({ numberId, link, onChanged }: { numberId: string; link: BusinessAppLink; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const summary = businessAppSummary(link);

  async function start(type: "contacts" | "history") {
    setBusy(true); setError("");
    try {
      await api.post(`/api/v1/whatsapp/numbers/${encodeURIComponent(numberId)}/business-app/import`, { type });
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the import.");
    } finally { setBusy(false); }
  }

  return <section aria-label="WhatsApp Business app" className="mt-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-[var(--nx-text)]">Also on your WhatsApp Business app</h4>
      {!link.disconnectedAt && <button type="button" disabled={busy} onClick={onChanged} className="nx-workspace-button min-h-8 text-xs">Refresh status</button>}
    </div>
    {link.disconnectedAt ? <p role="status" className="mt-2 leading-5 text-rose-700 dark:text-rose-300">Disconnected in the app. Connect it again to send and receive here.</p> : <dl className="mt-2 grid gap-2">
      {(["contacts", "history"] as const).map(type => <div key={type} className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <dt className="font-semibold text-[var(--nx-text)]">{type === "contacts" ? "Contacts" : "Past chats"}</dt>
        <dd className="text-[var(--nx-muted)]">{summary[type]}</dd>
        {summary.retry[type] && <button type="button" disabled={busy} onClick={() => void start(type)} className="nx-workspace-button min-h-8">{type === "contacts" ? "Import contacts" : "Import past chats"}</button>}
      </div>)}
    </dl>}
    {!link.disconnectedAt && <p className="mt-2 leading-5 text-[var(--nx-muted)]">Imported contacts have no recorded consent. Ask before you send offers. Open the app at least once every two weeks to stay connected.</p>}
    {error && <p role="alert" className="mt-2 text-rose-700 dark:text-rose-300">{error}</p>}
  </section>;
}
