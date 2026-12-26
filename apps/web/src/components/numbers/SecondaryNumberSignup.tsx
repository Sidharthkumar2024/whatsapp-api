"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, assertBrowserSessionCurrent, captureBrowserSession } from "../../lib/api";
import { launchMetaEmbeddedSignup } from "../../lib/metaEmbeddedSignup";
import { useMetaSignupSetup } from "../../hooks/useMetaSignupSetup";
import { reportConnected } from "../../lib/saveSignal";

type SignupResult = { id: string; webhookSubscribed: boolean; onBusinessApp?: boolean; registration?: "registered" | "needs_pin" | "retry"; registrationMessage?: string };
type PhoneHealth = { status: "available" | "unavailable"; phoneStatus?: string | null };

export function SecondaryNumberSignup({ numberId, onConnected, disabled = false, triggerLabel = "Connect extra number with Meta", businessApp = false }: {
  /** The saved number stays in the WhatsApp Business app. */
  businessApp?: boolean;
  numberId?: string;
  triggerLabel?: string;
  disabled?: boolean;
  onConnected: (result: SignupResult & { registered: boolean }) => void;
}) {
  const { setup, error: setupError, retry } = useMetaSignupSetup();
  const [waiting, setWaiting] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The server registers the phone right after signup. This step appears only when
  // that did not finish, for example because the number already has a PIN.
  const [unregistered, setUnregistered] = useState<SignupResult | null>(null);
  const [pin, setPin] = useState("");
  const attempt = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => () => attempt.current?.abort(), []);

  async function connect(keepApp = businessApp) {
    if (!setup || attempt.current || disabled) return;
    const controller = new AbortController();
    const session = captureBrowserSession();
    attempt.current = controller;
    setError("");
    setBusy(true);
    setWaiting(false); setAuthorizing(true);
    try {
      const input = await launchMetaEmbeddedSignup(setup.sdk, setup.configId, controller.signal, window, () => setWaiting(true), keepApp);
      if (controller.signal.aborted) return;
      assertBrowserSessionCurrent(session);
      setAuthorizing(false); setWaiting(false);
      const path = numberId ? `/api/v1/whatsapp/numbers/${encodeURIComponent(numberId)}/embedded-signup` : "/api/v1/whatsapp/numbers/embedded-signup";
      const result = await api.post<SignupResult>(path, input, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const health = await api.get<PhoneHealth>(`/api/v1/whatsapp/numbers/${encodeURIComponent(result.id)}/health`, { signal: controller.signal }).catch(() => null);
      if (controller.signal.aborted) return;
      // A number that stays in the Business app is already registered.
      const registered = result.onBusinessApp === true || result.registration === "registered" || health?.status === "available" && health.phoneStatus?.toUpperCase() === "CONNECTED";
      if (numberId || registered) { dialog.current?.close(); confirmConnected(result, registered); onConnected({ ...result, registered }); }
      else { setUnregistered(result); setError(result.registrationMessage ?? ""); }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Meta could not connect this number.");
    } finally {
      if (attempt.current === controller) {
        attempt.current = null; setBusy(false); setWaiting(false); setAuthorizing(false);
      }
    }
  }

  function confirmConnected(result: SignupResult, registered: boolean) {
    if (registered && result.webhookSubscribed) reportConnected("WhatsApp number", "This number is ready to receive messages.");
  }

  function finishRegistration(registered: boolean) {
    if (!unregistered) return;
    dialog.current?.close();
    setUnregistered(null); setPin(""); setError("");
    confirmConnected(unregistered, registered);
    onConnected({ ...unregistered, registered });
  }

  async function register(event: FormEvent) {
    event.preventDefault();
    if (!unregistered || busy || !(pin ? /^\d{6}$/.test(pin) : unregistered.registration !== "needs_pin")) return;
    setBusy(true); setError("");
    try {
      await api.post(`/api/v1/whatsapp/numbers/${encodeURIComponent(unregistered.id)}/register`, pin ? { pin } : {});
      finishRegistration(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Meta could not register this number.");
    } finally {
      setPin(""); setBusy(false);
    }
  }

  const message = error || setupError;
  const feedback = <>
    {setup === undefined && <p role="status" className="text-xs text-[var(--nx-muted)]">Loading Meta sign-in…</p>}
    {setup === null && !setupError && <p role="status" className="text-xs text-[var(--nx-muted)]">Meta sign-in needs platform setup. Ask your administrator to finish Meta configuration.</p>}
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
    if (unregistered) return finishRegistration(false);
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
        {unregistered ? <form onSubmit={register} className="space-y-3">
          <h2 id="extra-number-choice-heading" className="text-lg font-semibold">Last step: register your number</h2>
          <p className="text-sm leading-6 text-[var(--nx-muted)]">Facebook access is saved. Meta keeps the number pending until it is registered.</p>
          <label className="block text-sm font-medium">Meta two-step PIN
            <input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} pattern="[0-9]{6}" required={unregistered.registration === "needs_pin"} disabled={busy} aria-describedby="extra-number-pin-help"
              value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ""))} className="nx-workspace-field mt-1 block min-h-11 w-40" />
          </label>
          <p id="extra-number-pin-help" className="text-xs leading-5 text-[var(--nx-muted)]">{unregistered.registration === "needs_pin" ? "Enter the PIN this number already has." : "Leave this empty unless the number already has a PIN. We set a new one for you."} This is not the SMS code.</p>
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || (pin.length !== 6 && (pin !== "" || unregistered.registration === "needs_pin"))} className="nx-workspace-button nx-workspace-button-primary min-h-10">{busy ? "Registering…" : "Register number"}</button>
            <button type="button" disabled={busy} onClick={closeChoice} className="nx-workspace-button min-h-10">Do this later</button>
          </div>
        </form> : <><div className="mb-4 flex items-start justify-between gap-3"><h2 id="extra-number-choice-heading" className="text-lg font-semibold">Choose how to add another number</h2><button type="button" aria-label="Close number setup options" disabled={busy && !authorizing} onClick={closeChoice} className="nx-workspace-button min-h-10">Close</button></div>
        <section className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <h3 className="font-semibold">Connect automatically with Meta</h3>
          <p className="text-sm leading-6 text-[var(--nx-muted)]">Choose another Cloud API number you control. Approve access and select its business account and phone number in Meta. This adds an extra number and keeps your primary sender.</p>
          <button type="button" disabled={!setup || busy} className="nx-workspace-button nx-workspace-button-primary min-h-10" onClick={() => void connect()}>{busy ? authorizing ? "Connecting with Meta…" : "Saving number…" : "Connect now"}</button>
          {progress}{feedback}
        </section>
        <section className="mt-4 space-y-2 border-t border-[var(--nx-border)] pt-4"><h3 className="font-semibold">Keep using the WhatsApp Business app</h3><p className="text-sm leading-6 text-[var(--nx-muted)]">Use the same number on your phone and here. Confirm it in the app when Meta asks. No PIN is needed.</p><button type="button" disabled={!setup || busy} className="nx-workspace-button min-h-10" onClick={() => void connect(true)}>Connect Business app number</button></section>
        <section className="mt-4 space-y-2 border-t border-[var(--nx-border)] pt-4"><h3 className="font-semibold">Number with another provider</h3><p className="text-sm leading-6 text-[var(--nx-muted)]">Moving a number needs guided support.</p><Link href="/whatsapp-settings#number-setup-options" aria-disabled={busy && !authorizing} onClick={event => { if (busy && !authorizing) event.preventDefault(); else closeChoice(); }} className="nx-workspace-button min-h-10">Review existing-number options</Link></section></>}
      </dialog>}
    </div>
  );
}
