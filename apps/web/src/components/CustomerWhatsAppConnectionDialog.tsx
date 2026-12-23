"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

interface Connection {
  connected: boolean;
  phoneNumber: string | null;
  status: string | null;
  revision: string | null;
  canReset: boolean;
}

export function CustomerWhatsAppConnectionDialog({ name, endpoint, onClose }: {
  name: string;
  endpoint: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const summaryId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [session] = useState(captureBrowserSession);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    if (!browserSessionIsCurrent(session)) return;
    void api.get<Connection>(endpoint, { signal: request.signal }).then((data) => {
      if (!request.signal.aborted && browserSessionIsCurrent(session)) setConnection(data);
    }).catch((caught: unknown) => {
      if (!request.signal.aborted && browserSessionIsCurrent(session)) {
        setError(caught instanceof ApiClientError ? caught.message : "Unable to load the WhatsApp connection.");
      }
    });
    return () => request.abort();
  }, [endpoint, loadAttempt, session]);

  function reload() {
    setConnection(null);
    setConfirmation("");
    setError("");
    setLoadAttempt((attempt) => attempt + 1);
  }

  async function reset(event: FormEvent) {
    event.preventDefault();
    if (busy || !connection?.canReset || !connection.revision || confirmation !== "RESET") return;
    if (!browserSessionIsCurrent(session)) {
      setError("Your account changed. Close this dialog and reopen the customer.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.post<Connection>(`${endpoint}/reset`, { revision: connection.revision, confirmation });
      if (!browserSessionIsCurrent(session)) return;
      setConnection(result);
      setConfirmation("");
      setNotice("Connection reset. The customer can reconnect from WhatsApp Settings.");
    } catch (caught) {
      if (!browserSessionIsCurrent(session)) return;
      setConnection(null);
      setConfirmation("");
      setError(caught instanceof ApiClientError ? caught.message : "Could not confirm the reset. Reload the connection before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100%-2rem))] overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/55 sm:p-6"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-xl font-semibold">Primary WhatsApp connection</h2>
          <p id={summaryId} className="mt-1 break-words text-sm text-[var(--nx-muted)]">{name}</p>
        </div>
        <button type="button" aria-label="Close WhatsApp connection" disabled={busy} onClick={onClose} className="nx-workspace-button min-h-10 min-w-11">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>

      {!connection && !error && <p role="status" className="mt-5 text-sm text-[var(--nx-muted)]">Loading connection…</p>}
      {connection && (
        <p className="mt-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm">
          {connection.connected ? "Connected" : connection.canReset ? "Incomplete primary connection" : "No primary connection"}
          {connection.phoneNumber && <span className="ml-2 font-medium">{connection.phoneNumber}</span>}
          {connection.status && <span className="ml-2 text-[var(--nx-muted)]">{connection.status.replaceAll("_", " ").toLowerCase()}</span>}
        </p>
      )}
      {connection?.canReset && (
        <form onSubmit={reset} className="mt-5 space-y-3">
          <p className="text-sm text-[var(--nx-muted)]">Resetting stops sending through the primary connection until the customer reconnects. Additional numbers that share its credentials may also need reconnecting. Existing conversations and templates stay in the workspace.</p>
          <label className="block text-sm font-medium">
            Type RESET to confirm
            <input className="nx-workspace-field mt-1 block min-h-11 w-full" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={busy} autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit" className="nx-button nx-button-danger min-h-11" disabled={busy || confirmation !== "RESET"}>
            {busy ? "Resetting…" : "Reset WhatsApp connection"}
          </button>
        </form>
      )}
      {connection?.connected && !connection.canReset && (
        <p className="mt-4 text-sm text-[var(--nx-muted)]">Reset is unavailable for this connection. The customer can review it from WhatsApp Settings.</p>
      )}
      {notice && <p role="status" className="mt-4 text-sm font-medium">{notice}</p>}
      {error && (
        <div className="mt-4 space-y-2">
          <p role="alert" className="text-sm">{error}</p>
          <button type="button" onClick={reload} className="nx-workspace-button min-h-10">Reload connection</button>
        </div>
      )}
    </dialog>
  );
}
