"use client";

import { Search, X } from "lucide-react";
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import type { TenantSummary, Wallet, WalletListResponse, WalletType } from "./walletTypes";

export type WalletAction = "adjust" | "transfer" | "settings";

const fieldClass = "nx-workspace-field min-h-11 w-full";
const maxCredits = 2_147_483_647;
const formatter = new Intl.NumberFormat("en-IN");

const titles = {
  adjust: "Adjust balance",
  transfer: "Transfer credits",
  settings: "Wallet settings",
} as const;

interface Confirmation {
  endpoint: string;
  body: Record<string, unknown>;
  summary: string;
  reason: string;
}

export function PlatformWalletActionDialog({ action, tenant, wallet, type, label, onClose, onRecheck, onSuccess }: {
  action: WalletAction;
  tenant: TenantSummary;
  wallet?: Wallet;
  type: WalletType;
  label: string;
  onClose: () => void;
  onRecheck: () => void;
  onSuccess: (message: string) => void;
}) {
  const titleId = useId();
  const summaryId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  const [session] = useState(captureBrowserSession);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsRecheck, setNeedsRecheck] = useState(false);
  const [review, setReview] = useState<Confirmation | null>(null);
  const [showAutoRecharge, setShowAutoRecharge] = useState(false);
  const [destination, setDestination] = useState<TenantSummary | null>(null);
  const adjustmentEndpoint = `/api/v1/wallets/${tenant.id}/adjust`;
  const settingsEndpoint = `/api/v1/wallets/${tenant.id}/settings`;

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);

  async function save(endpoint: string, body: Record<string, unknown>, method: "post" | "patch", message: string) {
    if (inFlight.current || !browserSessionIsCurrent(session)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await api[method](endpoint, body);
      if (browserSessionIsCurrent(session)) onSuccess(message);
    } catch (caught) {
      if (browserSessionIsCurrent(session)) {
        const knownClientError = caught instanceof ApiClientError && caught.status >= 400 && caught.status < 500;
        if (method === "post" && !knownClientError) {
          setNeedsRecheck(true);
          setError("The result could not be confirmed. Check the refreshed ledger before trying again.");
        } else {
          setError(caught instanceof ApiClientError ? caught.message : "Could not save wallet settings.");
        }
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function dismiss() {
    if (needsRecheck) onRecheck();
    else onClose();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    if (action === "settings") {
      if (!showAutoRecharge) {
        void save(settingsEndpoint, {
          walletType: type,
          status: form.get("status"),
          billingMode: form.get("billingMode"),
          creditLimit: Number(form.get("creditLimit")),
          lowBalanceThreshold: Number(form.get("threshold")),
        }, "patch", "Wallet settings saved.");
        return;
      }
      const enabled = form.get("autoRecharge") === "on";
      const amount = Number(form.get("autoAmount"));
      const provider = String(form.get("provider") ?? "") || null;
      const token = String(form.get("token") ?? "").trim();
      const removeToken = form.get("removeToken") === "on";

      if (enabled && (amount <= 0 || !provider || removeToken || !(token || wallet?.autoRechargePaymentMethodToken))) {
        setError("An amount above zero, a provider and a saved payment method are required to enable auto-recharge.");
        return;
      }
      if (enabled && provider !== wallet?.autoRechargePaymentProvider && !token) {
        setError("Enter a saved payment method token for the new provider.");
        return;
      }
      void save(settingsEndpoint, {
        walletType: type,
        autoRechargeEnabled: enabled,
        autoRechargeAmountCredits: amount,
        autoRechargePaymentProvider: provider,
        ...(removeToken ? { autoRechargePaymentMethodToken: null } : token ? { autoRechargePaymentMethodToken: token } : {}),
      }, "patch", "Auto-recharge settings saved.");
      return;
    }

    const direction = form.get("direction") === "DEBIT" ? "DEBIT" : "CREDIT";
    const amountCredits = Number(form.get("amount"));
    const reason = String(form.get("reason") ?? "").trim();
    if (!Number.isSafeInteger(amountCredits) || amountCredits < 1 || amountCredits > maxCredits || reason.length < 3) {
      setError("Enter a positive whole number of credits and a reason of at least three characters.");
      return;
    }
    if (action === "transfer") {
      if (!destination) {
        setError("Choose the destination workspace.");
        return;
      }
      setReview({
        endpoint: "/api/v1/wallets/transfer",
        body: { walletType: type, fromTenantId: tenant.id, toTenantId: destination.id, amountCredits, reason },
        summary: `Move ${formatter.format(amountCredits)} credits from ${tenant.name} to ${destination.name}.`,
        reason,
      });
      return;
    }
    setReview({
      endpoint: adjustmentEndpoint,
      body: { walletType: type, amountCredits, direction, reason },
      summary: `${direction === "CREDIT" ? "Credit" : "Debit"} ${formatter.format(amountCredits)} credits ${direction === "CREDIT" ? "to" : "from"} ${tenant.name}.`,
      reason,
    });
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={summaryId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) dismiss();
    }} className="fixed inset-0 m-auto max-h-[min(44rem,calc(100dvh-2rem))] w-[min(34rem,calc(100%-2rem))] overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/55 sm:p-6">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-xl font-semibold">{titles[action]}</h2>
          <p id={summaryId} className="mt-1 break-words text-sm text-[var(--nx-muted)]">{tenant.name} · {label}</p>
        </div>
        <button type="button" disabled={busy} aria-label="Close wallet action" onClick={dismiss} className="nx-workspace-button min-h-10 min-w-10">
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      {error && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{error}</p>}

      {action === "transfer" && !review && (
        <DestinationPicker source={tenant.id} selected={destination} onSelect={setDestination} />
      )}

      <form className="mt-5" onSubmit={handleSubmit} hidden={Boolean(review)}>
        {action === "settings" ? (
          <>
            <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Wallet settings section">
              <button type="button" aria-pressed={!showAutoRecharge} className="nx-workspace-button min-h-10" onClick={() => {
                setError("");
                setShowAutoRecharge(false);
              }}>General</button>
              <button type="button" aria-pressed={showAutoRecharge} className="nx-workspace-button min-h-10" onClick={() => {
                setError("");
                setShowAutoRecharge(true);
              }}>Auto-recharge</button>
            </div>
            <fieldset className={showAutoRecharge ? "space-y-4" : "hidden"} disabled={busy || !showAutoRecharge}>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <input name="autoRecharge" type="checkbox" defaultChecked={wallet?.autoRechargeEnabled} className="h-4 w-4 accent-emerald-700" />
                Enable auto-recharge
              </label>
              <Field label="Top-up amount (credits)">
                <input name="autoAmount" type="number" min={0} max={1_000_000} defaultValue={wallet?.autoRechargeAmountCredits ?? 0} required className={fieldClass} />
              </Field>
              <Field label="Payment provider">
                <select name="provider" defaultValue={wallet?.autoRechargePaymentProvider ?? ""} className={fieldClass}>
                  <option value="">Choose a provider</option>
                  <option value="razorpay">Razorpay</option>
                  <option value="stripe">Stripe</option>
                </select>
              </Field>
              <Field label="New saved payment method token">
                <input name="token" type="password" maxLength={200} autoComplete="off" className={fieldClass}
                  placeholder={wallet?.autoRechargePaymentMethodToken ? "Leave blank to keep the existing token" : "Enter the provider token"} />
              </Field>
              {wallet?.autoRechargePaymentMethodToken && <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" name="removeToken" className="h-4 w-4 accent-emerald-700" />
                Remove the existing token
              </label>}
              <p className="text-sm leading-6 text-[var(--nx-muted)]">
                The gateway must verify the saved payment method before the worker can charge it.
              </p>
            </fieldset>
            <fieldset className={showAutoRecharge ? "hidden" : "grid gap-4 sm:grid-cols-2"} disabled={busy || showAutoRecharge}>
              <Field label="Status">
                <select name="status" defaultValue={wallet?.status ?? "ACTIVE"} className={fieldClass}>
                  <option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option>
                </select>
              </Field>
              <Field label="Billing mode">
                <select name="billingMode" defaultValue={wallet?.billingMode ?? "PREPAID"} className={fieldClass}>
                  <option value="PREPAID">Prepaid</option><option value="POSTPAID">Postpaid</option>
                </select>
              </Field>
              <Field label="Credit limit">
                <input type="number" name="creditLimit" min={0} max={maxCredits} required defaultValue={wallet?.creditLimit ?? 0} className={fieldClass} />
              </Field>
              <Field label="Low-balance alert">
                <input type="number" name="threshold" min={0} max={maxCredits} required defaultValue={wallet?.lowBalanceThreshold ?? 100} className={fieldClass} />
              </Field>
            </fieldset>
          </>
        ) : (
          <fieldset className="space-y-4" disabled={Boolean(review) || busy}>
            {action === "adjust" && <Field label="Direction">
              <select name="direction" className={fieldClass}>
                <option value="CREDIT">Credit</option><option value="DEBIT">Debit</option>
              </select>
            </Field>}
            <Field label="Amount (credits)">
              <input type="number" name="amount" min={1} max={maxCredits} required className={fieldClass} />
            </Field>
            <Field label="Reason for the ledger">
              <textarea name="reason" rows={3} minLength={3} maxLength={500} required className={`${fieldClass} py-2`} />
            </Field>
          </fieldset>
        )}
        <footer className="mt-6 flex flex-wrap justify-end gap-2.5 border-t border-[var(--nx-border)] pt-4">
          <button type="button" onClick={dismiss} disabled={busy} className="nx-workspace-button min-h-11 px-4">Cancel</button>
          <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">
            {busy ? "Saving…" : action === "settings" ? "Save settings" : action === "adjust" ? "Review adjustment" : "Review transfer"}
          </button>
        </footer>
      </form>

      {review && (
        <div className="mt-5">
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
            <h3 ref={reviewHeading} tabIndex={-1} className="break-words font-semibold">{review.summary}</h3>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-[var(--nx-muted)]">{review.reason}</p>
          </div>
          <footer className="mt-6 flex flex-wrap justify-end gap-2.5 border-t border-[var(--nx-border)] pt-4">
            {needsRecheck ? (
              <button type="button" onClick={onRecheck} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">Close and refresh</button>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => { setError(""); setReview(null); }}
                  className="nx-workspace-button min-h-11 px-4">Back</button>
                <button type="button" disabled={busy}
                  onClick={() => void save(review.endpoint, review.body, "post", action === "transfer" ? "Credits transferred and both ledgers updated." : "Wallet adjusted and transaction recorded.")}
                  className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">
                  {busy ? "Recording…" : action === "transfer" ? "Confirm transfer" : "Record adjustment"}
                </button>
              </>
            )}
          </footer>
        </div>
      )}
    </dialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const controlId = isValidElement<{ id?: string }>(children) ? children.props.id ?? id : id;
  return <div className="grid gap-1.5 text-sm font-medium text-[var(--nx-text)]">
    <label htmlFor={controlId}>{label}</label>
    {isValidElement<{ id?: string }>(children) ? cloneElement(children, { id: controlId }) : children}
  </div>;
}

function DestinationPicker({ source, selected, onSelect }: {
  source: string; selected: TenantSummary | null; onSelect: (tenant: TenantSummary | null) => void;
}) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ search: string; items?: TenantSummary[]; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = result?.search === search ? result : null;

  useEffect(() => {
    if (!search) return;
    const abort = new AbortController();
    const query = new URLSearchParams({ search, limit: "12" });
    void api.get<WalletListResponse>(`/api/v1/wallets?${query}`, { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) setResult({ search, items: data.items.map(({ tenant }) => tenant).filter((tenant) => tenant.id !== source) });
      })
      .catch((caught: unknown) => {
        if (!abort.signal.aborted) setResult({ search, error: caught instanceof ApiClientError ? caught.message : "Could not find workspaces." });
      });
    return () => abort.abort();
  }, [source, search, attempt]);

  return (
    <div className="mt-5 space-y-2">
      <form role="search" aria-label="Find a destination workspace" onSubmit={(event) => {
        event.preventDefault();
        setSearch(input.trim());
        setAttempt((previous) => previous + 1);
        onSelect(null);
      }}>
        <label className="block text-sm font-medium" htmlFor="wallet-transfer-destination">Destination workspace</label>
        <div className="mt-1.5 flex gap-2">
          <input id="wallet-transfer-destination" type="search" className={fieldClass} value={input} maxLength={120}
            onChange={(event) => setInput(event.target.value)} placeholder="Search by name" />
          <button type="submit" disabled={!input.trim()} className="nx-workspace-button min-h-11 min-w-11" aria-label="Search destinations"><Search size={16} aria-hidden="true" /></button>
        </div>
      </form>
      {search && !current && <p role="status" className="text-sm text-[var(--nx-muted)]">Looking for workspaces…</p>}
      {current?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{current.error}</p>}
      {current?.items?.length === 0 && <p className="text-sm text-[var(--nx-muted)]">No destinations match this search.</p>}
      {current?.items && current.items.length > 0 && (
        <div role="group" aria-label="Search results" className="grid max-h-40 gap-2 overflow-auto">
          {current.items.map((tenant) => (
            <button type="button" key={tenant.id} aria-pressed={selected?.id === tenant.id} onClick={() => onSelect(tenant)}
              className="nx-workspace-button min-h-10 justify-start break-words px-3 text-left">{tenant.name}</button>
          ))}
        </div>
      )}
      {selected && !current?.items?.some((tenant) => tenant.id === selected.id) &&
        <p className="break-words text-sm font-medium">Selected workspace · {selected.name}</p>}
    </div>
  );
}
