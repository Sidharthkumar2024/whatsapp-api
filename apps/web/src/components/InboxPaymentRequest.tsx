"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CreditCard, RefreshCw, X } from "lucide-react";
import { api, ApiClientError, getBrowserAccessToken } from "../lib/api";
import { INBOX_ACTION_BUTTON } from "../lib/inboxStyles";

type RequestResult = { orderId: string; paymentLinkId: string; paymentLinkUrl: string; messageId: string };
type StatusResult = { orderId: string; orderStatus: string; linkStatus: string };
type PaymentState = {
  amount: string; description: string; phase: "edit" | "review" | "result";
  result?: RequestResult; status?: StatusResult; orderId: string; error?: string; checkRequired?: boolean;
};
const emptyState = (): PaymentState => ({ amount: "", description: "", phase: "edit", orderId: "" });
const money = (amount: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount / 100);
const label = (value: string) => value.toLowerCase().replaceAll("_", " ");

function amountInPaise(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  const paise = Math.round(Number(value) * 100);
  return Number.isSafeInteger(paise) && paise >= 100 && paise <= 10_000_000 ? paise : null;
}

export function InboxPaymentRequest({ scopeKey, conversationId, contactName, contactPhone, ready, windowExpired, onSent }: {
  scopeKey: string; conversationId: string | null; contactName: string; contactPhone: string;
  ready: boolean; windowExpired: boolean; onSent: (conversationId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const [states, setStates] = useState<Record<string, PaymentState>>({});
  const [opened, setOpened] = useState<{ key: string; conversationId: string; name: string; phone: string } | null>(null);
  const [busyKeys, setBusyKeys] = useState<Record<string, "send" | "refresh">>({});
  const locks = useRef(new Set<string>());
  const current = useRef({ conversationId, ready, windowExpired, scopeKey, contactPhone });
  useLayoutEffect(() => { current.current = { conversationId, ready, windowExpired, scopeKey, contactPhone }; });
  const activeKey = conversationId ? `${scopeKey}:${conversationId}` : null;
  const state = opened ? states[opened.key] ?? emptyState() : emptyState();
  const operation = opened ? busyKeys[opened.key] : undefined;
  const busy = operation !== undefined;
  const paused = windowExpired || !ready;

  function update(key: string, patch: Partial<PaymentState>) {
    setStates((previous) => ({ ...previous, [key]: { ...(previous[key] ?? emptyState()), ...patch } }));
  }
  function setBusy(key: string, value: boolean, operation: "send" | "refresh" = "send") {
    setBusyKeys((previous) => { const next = { ...previous }; if (value) next[key] = operation; else delete next[key]; return next; });
  }
  function close() {
    if (opened && locks.current.has(opened.key)) return;
    dialog.current?.close();
    setOpened(null);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (opened && (opened.key !== activeKey || opened.phone !== contactPhone || !ready)) {
      dialog.current?.close();
      setOpened(null);
    }
  }, [activeKey, contactPhone, opened, ready]);
  useEffect(() => {
    if (opened && !dialog.current?.open) dialog.current?.showModal();
  }, [opened]);

  function review() {
    if (!opened || busy || paused) return;
    if (amountInPaise(state.amount) === null) {
      update(opened.key, { error: "Enter an amount between ₹1 and ₹1,00,000 with up to two decimal places." });
      return;
    }
    if (state.description.trim().length < 3 || state.description.trim().length > 500) {
      update(opened.key, { error: "Enter a description between 3 and 500 characters." });
      return;
    }
    update(opened.key, { error: undefined, phase: "review" });
  }

  async function send() {
    if (!opened || locks.current.has(opened.key) || state.phase !== "review" || state.checkRequired || paused) return;
    const context = opened;
    const amount = amountInPaise(state.amount);
    if (amount === null || current.current.conversationId !== context.conversationId || current.current.scopeKey !== scopeKey) return;
    locks.current.add(context.key);
    setBusy(context.key, true);
    update(context.key, { error: undefined, status: undefined });
    let submitted = false;
    try {
      // Creation is not idempotent: get fresh auth first, then send one command without auth replay.
      const token = await getBrowserAccessToken();
      if (!token) throw new Error("Sign in again before creating a payment request.");
      if (`${current.current.scopeKey}:${current.current.conversationId}` !== context.key || current.current.contactPhone !== context.phone || !current.current.ready || current.current.windowExpired) return;
      submitted = true;
      const result = await api.post<RequestResult>(`/api/v1/conversations/${encodeURIComponent(context.conversationId)}/payment-link`, {
        amount, currency: "INR", description: state.description.trim(),
      }, { auth: false, headers: { Authorization: `Bearer ${token}` } });
      update(context.key, { result, orderId: result.orderId, status: undefined, phase: "result", checkRequired: false });
      onSent(context.conversationId);
    } catch (error) {
      update(context.key, {
        error: error instanceof ApiClientError || error instanceof Error ? error.message : "Payment request was not confirmed.",
        checkRequired: submitted, phase: submitted ? "result" : "review",
      });
    } finally {
      locks.current.delete(context.key);
      setBusy(context.key, false);
    }
  }

  async function refreshStatus() {
    if (!opened || locks.current.has(opened.key) || `${current.current.scopeKey}:${current.current.conversationId}` !== opened.key || !current.current.ready) return;
    const context = opened;
    const orderId = state.orderId.trim();
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) {
      update(context.key, { error: "Enter the order reference for this conversation’s payment request." });
      return;
    }
    locks.current.add(context.key);
    setBusy(context.key, true, "refresh");
    update(context.key, { error: undefined, status: undefined });
    try {
      const status = await api.post<StatusResult>(`/api/v1/conversations/${encodeURIComponent(context.conversationId)}/payment-link/${encodeURIComponent(orderId)}/refresh`, {});
      update(context.key, { status });
    } catch (error) {
      update(context.key, { error: error instanceof Error ? error.message : "Could not check this payment." });
    } finally {
      locks.current.delete(context.key);
      setBusy(context.key, false);
    }
  }

  return <>
    {ready && conversationId && <button ref={trigger} type="button" className={INBOX_ACTION_BUTTON} onClick={() => setOpened({ key: activeKey!, conversationId, name: contactName, phone: contactPhone })}>
      <CreditCard size={14} aria-hidden="true" />Request payment
    </button>}
    <dialog ref={dialog} aria-labelledby={headingId} onCancel={(event) => { event.preventDefault(); close(); }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-0 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/50">
      {opened && <div className="p-5 sm:p-6">
        <header className="flex items-start justify-between gap-3"><div><h2 id={headingId} className="text-lg font-semibold">Request payment</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">For {opened.name} · {opened.phone}</p></div><button type="button" aria-label="Close payment request" disabled={busy} onClick={close} className="nx-workspace-button h-10 w-10 p-0"><X size={17} aria-hidden="true" /></button></header>
        <p className="mt-4 text-sm leading-6 text-[var(--nx-muted)]">Creates a Razorpay payment link using your workspace’s connected merchant account and sends it in this chat.</p>
        {state.error && <p role="alert" className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">{state.error}</p>}
        {windowExpired && <p className="mt-4 rounded-xl bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">The WhatsApp reply window has expired. Wait for a customer reply before sending a payment request. You can still check an existing payment.</p>}
        {state.checkRequired && <div className="mt-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-warning-soft)] p-4 text-sm leading-6"><p className="font-semibold">Check before creating another request</p><p className="mt-1">The result was not confirmed. A link or order may already exist. Check this chat and ask your administrator to review Commerce before starting a new request.</p><button type="button" disabled={busy} onClick={() => update(opened.key, { checkRequired: false, error: undefined, phase: "edit", amount: "", description: "", result: undefined, status: undefined, orderId: "" })} className="nx-workspace-button mt-3 min-h-11 px-3">I checked — start a new request</button></div>}
        {!state.checkRequired && state.phase === "edit" && <form onSubmit={(event) => { event.preventDefault(); review(); }} className="mt-5 space-y-4">
          <label className="block text-sm font-medium">Amount (INR)<input autoFocus inputMode="decimal" value={state.amount} disabled={busy || paused} onChange={(event) => update(opened.key, { amount: event.target.value })} className="nx-workspace-field mt-2 min-h-12 w-full" required /></label>
          <label className="block text-sm font-medium">Payment description<textarea rows={3} minLength={3} maxLength={500} value={state.description} disabled={busy || paused} onChange={(event) => update(opened.key, { description: event.target.value })} className="nx-workspace-field mt-2 min-h-24 w-full py-3" required /></label>
          <button type="submit" disabled={busy || paused} className="nx-workspace-button nx-workspace-button-primary min-h-12 w-full px-4">Review payment request</button>
        </form>}
        {!state.checkRequired && state.phase === "review" && <section aria-label="Review payment request" className="mt-5 rounded-xl border border-[var(--nx-border)] p-4">
          <h3 className="font-semibold">Review before sending</h3><dl className="mt-3 space-y-3 text-sm"><div><dt className="text-[var(--nx-muted)]">Requested amount</dt><dd className="mt-1 text-xl font-semibold">{money(amountInPaise(state.amount) ?? 0)}</dd></div><div><dt className="text-[var(--nx-muted)]">Description</dt><dd className="mt-1 whitespace-pre-wrap break-words">{state.description.trim()}</dd></div></dl>
          <div className="mt-5 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => update(opened.key, { phase: "edit" })} className="nx-workspace-button min-h-12 px-4">Edit</button><button type="button" disabled={busy || paused} onClick={() => void send()} className="nx-workspace-button nx-workspace-button-primary min-h-12 flex-1 px-4">{operation === "send" ? "Sending…" : "Send payment request"}</button></div>
        </section>}
        {state.result && <section aria-label="Created payment request" className="mt-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-live-soft)] p-4 text-sm"><h3 className="font-semibold">Payment link submitted</h3><p className="mt-2 leading-6">Check the message’s delivery status in the chat. Payment is confirmed only after the provider status is checked.</p><p className="mt-2 break-all"><span className="font-medium">Order reference:</span> {state.result.orderId}</p></section>}
        {!state.checkRequired && state.phase === "result" && <button type="button" disabled={busy || paused} onClick={() => update(opened.key, { phase: "edit", amount: "", description: "", error: undefined, result: undefined, status: undefined, orderId: "" })} className="nx-workspace-button mt-4 min-h-11 px-4">New payment request</button>}
        <form onSubmit={(event) => { event.preventDefault(); void refreshStatus(); }} className="mt-6 border-t border-[var(--nx-border)] pt-5">
          <h3 className="font-semibold">Check an existing payment</h3><label className="mt-3 block text-sm font-medium">Order reference<input value={state.orderId} maxLength={80} autoComplete="off" disabled={busy} onChange={(event) => update(opened.key, { orderId: event.target.value, status: undefined })} className="nx-workspace-field mt-2 min-h-12 w-full" /></label>
          <p className="mt-2 text-xs leading-5 text-[var(--nx-muted)]">Use the reference from a payment request for this conversation. No new link or message is created by this check.</p>
          <button type="submit" disabled={busy || !state.orderId.trim()} className="nx-workspace-button mt-3 min-h-11 w-full px-4"><RefreshCw size={15} aria-hidden="true" />{operation === "refresh" ? "Checking…" : "Refresh payment status"}</button>
          {state.status && <dl role="status" className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[var(--nx-surface-raised)] p-3 text-sm"><div><dt className="text-xs text-[var(--nx-muted)]">Order status</dt><dd className="mt-1 font-semibold capitalize">{label(state.status.orderStatus)}</dd></div><div><dt className="text-xs text-[var(--nx-muted)]">Razorpay link</dt><dd className="mt-1 font-semibold capitalize">{label(state.status.linkStatus)}</dd></div></dl>}
        </form>
      </div>}
    </dialog>
  </>;
}
