"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, assertBrowserSessionCurrent, captureBrowserSession } from "../../lib/api";
import { launchMetaEmbeddedSignup } from "../../lib/metaEmbeddedSignup";
import { useMetaSignupSetup } from "../../hooks/useMetaSignupSetup";

type SignupResult = { id: string; webhookSubscribed: boolean };

export function SecondaryNumberSignup({ numberId, onConnected, onManualSetup, disabled = false, triggerLabel = "Connect extra number with Meta" }: {
  numberId?: string;
  triggerLabel?: string;
  disabled?: boolean;
  onManualSetup?: () => void;
  onConnected: (result: SignupResult) => void;
}) {
  const { setup, error: setupError, retry } = useMetaSignupSetup();
  const [waiting, setWaiting] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => () => attempt.current?.abort(), []);

  async function connect() {
    if (!setup || attempt.current || disabled) return;
    const controller = new AbortController();
    const session = captureBrowserSession();
    attempt.current = controller;
    setError("");
    setBusy(true);
    setWaiting(false); setAuthorizing(true);
    try {
      const input = await launchMetaEmbeddedSignup(setup.sdk, setup.configId, controller.signal, window, () => setWaiting(true));
      if (controller.signal.aborted) return;
      assertBrowserSessionCurrent(session);
      setAuthorizing(false); setWaiting(false);
      const path = numberId ? `/api/v1/whatsapp/numbers/${encodeURIComponent(numberId)}/embedded-signup` : "/api/v1/whatsapp/numbers/embedded-signup";
      const result = await api.post<SignupResult>(path, input, { signal: controller.signal });
      if (!controller.signal.aborted) { dialog.current?.close(); onConnected(result); }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Meta could not connect this number.");
    } finally {
      if (attempt.current === controller) {
        attempt.current = null; setBusy(false); setWaiting(false); setAuthorizing(false);
      }
    }
  }

  const message = error || setupError;
  const feedback = <>
    {setup === undefined && <p role="status" className="text-xs text-[var(--nx-muted)]">Loading Meta sign-in…</p>}
    {setup === null && !setupError && <p role="status" className="text-xs text-[var(--nx-muted)]">Meta sign-in needs platform setup. Ask your administrator to finish Meta configuration, or review manual setup.</p>}
    {setupError && <button type="button" className="nx-workspace-button min-h-10" onClick={retry}>Retry loading Meta sign-in</button>}
    {message && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{message}</p>}
  </>;
  const progress = busy && authorizing && <div role="status" className="text-xs text-[var(--nx-muted)]">
    <p>{waiting ? "If Meta did not open, allow pop-ups, cancel this attempt and try again." : "Continue in the Meta window."}</p>
    <button type="button" className="mt-1 font-semibold underline" onClick={() => {
      attempt.current?.abort(); attempt.current = null; setBusy(false); setWaiting(false); setAuthorizing(false);
      setError("WhatsApp setup was cancelled. You can start it again.");
    }}>Cancel Meta setup</button>
  </div>;
  function closeChoice() {
    if (busy && !authorizing) return;
    attempt.current?.abort(); attempt.current = null; setBusy(false); setWaiting(false); setAuthorizing(false);
    dialog.current?.close();
  }
  return (
    <div className="space-y-1">
      <button type="button" className="nx-workspace-button min-h-10" disabled={disabled || (numberId ? busy || !setup : busy)}
        onClick={() => numberId ? void connect() : dialog.current?.showModal()}>
        {busy ? "Connecting with Meta…" : numberId ? "Refresh Meta connection" : triggerLabel}
      </button>
      {numberId ? <>{progress}{feedback}</> : <dialog ref={dialog} aria-labelledby="extra-number-choice-heading" className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-black/50" onCancel={event => { event.preventDefault(); closeChoice(); }}>
        <div className="mb-4 flex items-start justify-between gap-3"><h2 id="extra-number-choice-heading" className="text-lg font-semibold">Choose how to add another number</h2><button type="button" aria-label="Close number setup options" disabled={busy && !authorizing} onClick={closeChoice} className="nx-workspace-button min-h-10">Close</button></div>
        <section className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <h3 className="font-semibold">Connect automatically with Meta</h3>
          <p className="text-sm leading-6 text-[var(--nx-muted)]">Choose another Cloud API number you control. Approve access and select its business account and phone number in Meta. This adds an extra number and keeps your primary sender.</p>
          <button type="button" disabled={!setup || busy} className="nx-workspace-button nx-workspace-button-primary min-h-11" onClick={() => void connect()}>{busy ? authorizing ? "Connecting with Meta…" : "Saving number…" : "Continue with Meta"}</button>
          {progress}{feedback}
        </section>
        <section className="mt-4 space-y-2"><h3 className="font-semibold">Already have Meta credentials?</h3><p className="text-sm leading-6 text-[var(--nx-muted)]">Manual setup is available for a WhatsApp account and phone number you already manage.</p><Link href="/whatsapp-settings#whatsapp-numbers" className="nx-workspace-button min-h-11" aria-disabled={busy && !authorizing} onClick={event => { if (busy && !authorizing) event.preventDefault(); else { closeChoice(); onManualSetup?.(); } }}>Open manual number setup</Link></section>
        <section className="mt-4 space-y-2 border-t border-[var(--nx-border)] pt-4"><h3 className="font-semibold">Business app or another provider</h3><p className="text-sm leading-6 text-[var(--nx-muted)]">Coexistence and provider moves have separate prerequisites and guided support.</p><Link href="/whatsapp-settings#number-setup-options" aria-disabled={busy && !authorizing} onClick={event => { if (busy && !authorizing) event.preventDefault(); else closeChoice(); }} className="nx-workspace-button min-h-11">Review existing-number options</Link></section>
      </dialog>}
    </div>
  );
}
