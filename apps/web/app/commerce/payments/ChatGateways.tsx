"use client";

// The business's own gateway for payment links in chat (ADR-136).
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { IntegrationLogo } from "../../../src/components/IntegrationLogo";
import { api, ApiClientError } from "../../../src/lib/api";

type Gateway = "RAZORPAY" | "CASHFREE" | "PHONEPE" | "PAYU" | "STRIPE";
interface Row { gateway: Gateway; name: string; connected: boolean; active: boolean; live: boolean | null; keyHint: string | null }
type Field = { key: string; label: string; secret?: boolean; hint?: string };

const SETUP: Record<Exclude<Gateway, "RAZORPAY">, { text: string; keys: string; fields: Field[] }> = {
  CASHFREE: { text: "UPI, cards and net banking. Links stay open until they are paid or expire.", keys: "https://merchant.cashfree.com/", fields: [{ key: "keyId", label: "App ID" }, { key: "secret", label: "Secret key", secret: true }] },
  PHONEPE: { text: "PhonePe checkout. A link stays open for one hour.", keys: "https://business.phonepe.com/", fields: [{ key: "keyId", label: "Client ID" }, { key: "secret", label: "Client secret", secret: true }, { key: "clientVersion", label: "Client version", hint: "A number shown next to the client ID, often 1." }] },
  PAYU: { text: "UPI, cards and net banking. Links stay open for seven days.", keys: "https://onboarding.payu.in/app/account/signin", fields: [{ key: "merchantId", label: "Merchant ID" }, { key: "keyId", label: "Client ID" }, { key: "secret", label: "Client secret", secret: true }] },
  STRIPE: { text: "Cards in many currencies. A link stays open for 24 hours.", keys: "https://dashboard.stripe.com/apikeys", fields: [{ key: "secret", label: "Secret key", secret: true, hint: "Starts with sk_live_ or sk_test_." }] },
};
const ENDPOINT = "/api/v1/chat-payment-gateways";
const message = (error: unknown, fallback: string) => (error instanceof ApiClientError ? error.message : fallback);

export function ChatGateways() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Exclude<Gateway, "RAZORPAY"> | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [live, setLive] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get<Row[]>(ENDPOINT, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) { setRows(data); setError(""); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(message(cause, "Payment gateways could not be loaded.")); });
    return () => controller.abort();
  }, [attempt]);

  function open(gateway: Exclude<Gateway, "RAZORPAY">) {
    setEditing(gateway); setValues(gateway === "PHONEPE" ? { clientVersion: "1" } : {}); setLive(true); setError(""); setNotice("");
    dialog.current?.showModal();
  }
  function close() { if (!busy) { dialog.current?.close(); setValues({}); setEditing(null); } }

  async function run(work: () => Promise<Row[]>, done: string, fallback: string) {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      setRows(await work()); setNotice(done);
      return true;
    } catch (cause) {
      setError(message(cause, fallback));
      return false;
    } finally { setBusy(false); }
  }
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const body = { gateway: editing, ...values, ...(editing === "STRIPE" ? {} : { live }) };
    if (await run(() => api.post<Row[]>(ENDPOINT, body), "Connected. The keys work and are stored encrypted.", "The gateway could not be connected.")) {
      dialog.current?.close(); setValues({}); setEditing(null);
    }
  }

  const setup = editing && SETUP[editing];
  const editingName = rows?.find((row) => row.gateway === editing)?.name ?? "";
  return <section aria-labelledby="chat-gateways-heading" className="mb-8">
    <h2 id="chat-gateways-heading" className="text-lg font-semibold text-[var(--nx-text)]">Payment links in chat</h2>
    <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Connect your own account. Customers pay you directly, and the inbox and chatbots use the gateway you choose here.</p>
    {error && !editing && <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-rose-700 dark:text-rose-300">{error}{!rows && <button type="button" className="nx-workspace-button min-h-10" onClick={() => setAttempt((value) => value + 1)}>Try again</button>}</div>}
    <p role="status" className="mt-3 text-sm text-[var(--ag-green-strong)] empty:hidden">{notice}</p>
    {!rows && !error && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading gateways…</p>}
    {rows && <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rows.map((row) => <li key={row.gateway} className={`flex flex-col rounded-2xl border bg-[var(--nx-surface)] p-5 ${row.active ? "border-[var(--ag-green-strong)]" : "border-[var(--nx-border)]"}`}>
      <div className="flex items-center gap-3"><IntegrationLogo name={row.gateway} /><div className="min-w-0"><h3 className="font-semibold text-[var(--nx-text)]">{row.name}</h3>
        <p className="text-xs text-[var(--nx-muted)]">{row.connected ? `${row.live ? "Live" : "Test"} · key ${row.keyHint}` : "Not connected"}</p></div>
        {row.active && <span className="ms-auto rounded-md bg-[var(--nx-live-soft)] px-2 py-1 text-xs font-medium text-[var(--ag-green-strong)]">In use</span>}</div>
      <p className="mt-3 flex-1 text-sm text-[var(--nx-muted)]">{row.gateway === "RAZORPAY" ? "UPI, cards and net banking, with instant updates through your own webhook." : SETUP[row.gateway].text}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {row.gateway === "RAZORPAY" ? <Link href="/razorpay-payment-links" className={`nx-workspace-button min-h-10 ${row.connected ? "" : "nx-workspace-button-primary"}`}>{row.connected ? "Manage" : "Connect"}<span className="sr-only"> Razorpay</span></Link>
          : <button type="button" disabled={busy} onClick={() => open(row.gateway as Exclude<Gateway, "RAZORPAY">)} className={`nx-workspace-button min-h-10 ${row.connected ? "" : "nx-workspace-button-primary"}`}>{row.connected ? "Change keys" : "Connect"}<span className="sr-only"> {row.name}</span></button>}
        {row.connected && !row.active && <button type="button" disabled={busy} className="nx-workspace-button min-h-10" onClick={() => void run(() => api.post<Row[]>(`${ENDPOINT}/${row.gateway}/use`, {}), `New links now use ${row.name}.`, "The choice was not saved.")}>Use for new links<span className="sr-only">: {row.name}</span></button>}
        {row.connected && <button type="button" disabled={busy} className="nx-workspace-button min-h-10" onClick={() => { if (window.confirm(`Disconnect ${row.name}? Links you already sent can still be paid, but their orders will stop updating here.`)) void run(() => api.delete<Row[]>(`${ENDPOINT}/${row.gateway}`), `${row.name} is disconnected.`, "The gateway could not be disconnected."); }}>Disconnect<span className="sr-only"> {row.name}</span></button>}
      </div>
    </li>)}</ul>}
    <dialog ref={dialog} aria-labelledby="gateway-dialog-heading" onCancel={(event) => { event.preventDefault(); close(); }} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-black/50">
      {editing && setup && <form onSubmit={(event) => void connect(event)} className="space-y-4">
        <div className="flex items-center gap-3"><IntegrationLogo name={editing} /><h2 id="gateway-dialog-heading" className="text-lg font-semibold">Connect {editingName}</h2></div>
        <p className="text-sm text-[var(--nx-muted)]">Copy the keys from your <a href={setup.keys} target="_blank" rel="noreferrer" className="font-medium underline">{editingName} dashboard</a>. We test them before saving.</p>
        {editing !== "STRIPE" && <label className="block text-sm font-medium">Account mode<select className="nx-workspace-field nx-workspace-select mt-1 min-h-11 w-full" value={live ? "live" : "test"} onChange={(event) => setLive(event.target.value === "live")}><option value="live">Live</option><option value="test">Test</option></select></label>}
        {setup.fields.map((field) => <label key={field.key} className="block text-sm font-medium">{field.label}<input required maxLength={300} type={field.secret ? "password" : "text"} autoComplete={field.secret ? "new-password" : "off"} spellCheck={false} className="nx-workspace-field mt-1 min-h-11 w-full" value={values[field.key] ?? ""} onChange={(event) => setValues((old) => ({ ...old, [field.key]: event.target.value.trim() }))} />{field.hint && <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">{field.hint}</span>}</label>)}
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={close} className="nx-workspace-button min-h-10">Cancel</button><button disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10">{busy ? "Testing keys…" : "Test and connect"}</button></div>
      </form>}
    </dialog>
  </section>;
}
