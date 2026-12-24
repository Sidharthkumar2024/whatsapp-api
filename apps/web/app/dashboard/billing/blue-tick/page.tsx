"use client";

import Link from "next/link";
import { PortalLoading } from "../../../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { useAuth } from "../../../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, tokenStore } from "../../../../src/lib/api";
import { isImpersonating } from "../../../../src/lib/jwtDecode";

const endpoint = "/api/v1/billing/blue-tick";

interface Quote {
  subtotalInPaisa: number;
  taxInPaisa: number;
  amountInPaisa: number;
  currency: "INR";
}

interface Order extends Quote {
  id: string;
  status: "CREATED" | "PENDING" | "PAID" | "REVIEW" | "EXPIRED";
  paymentUrl: string | null;
  supportTicketId: string | null;
  createdAt: string;
}

interface AssistanceBilling {
  quote: Quote | null;
  orders: Order[];
}

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError && error.message ? error.message : fallback;
}

function hostedPaymentUrl(order: Order) {
  if (order.status !== "PENDING" || !order.paymentUrl) return null;
  try {
    const url = new URL(order.paymentUrl);
    return url.protocol === "https:" && !url.port && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function blocksNewOrder(order: Order) {
  return order.status === "CREATED" || order.status === "PENDING" || order.status === "REVIEW" ||
    (order.status === "PAID" && !order.supportTicketId);
}

export default function BlueTickAssistancePage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const account = user ? `${user.tenantId}:${user.id}` : null;
  const impersonating = isImpersonating(tokenStore.getAccess());
  const [loaded, setLoaded] = useState<{ account: string; billing: AssistanceBilling | null; error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const actionInFlight = useRef(false);
  const checkedReturn = useRef<string | null>(null);
  const purchaseKey = useRef<{ amount: number; key: string } | null>(null);
  const billing = loaded?.account === account ? loaded.billing : null;
  const loadError = loaded?.account === account ? loaded.error : null;

  useEffect(() => {
    if (!account || impersonating) return;
    const session = captureBrowserSession();
    const request = new AbortController();
    void api.get<AssistanceBilling>(endpoint, { signal: request.signal })
      .then(data => {
        if (!request.signal.aborted && browserSessionIsCurrent(session)) setLoaded({ account, billing: data });
      })
      .catch(error => {
        if (!request.signal.aborted && browserSessionIsCurrent(session)) {
          setLoaded({ account, billing: null, error: errorMessage(error, "Could not load Blue Tick assistance.") });
        }
      });
    return () => request.abort();
  }, [account, impersonating, reload]);

  const performOrderAction = useCallback(async (
    key: string,
    request: () => Promise<Order>,
    onSuccess?: (order: Order) => void,
  ) => {
    if (actionInFlight.current || !account) return;
    const session = captureBrowserSession();
    if (isImpersonating(session.access)) return;
    actionInFlight.current = true;
    setBusy(key);
    setError(null);
    try {
      const order = await request();
      if (!browserSessionIsCurrent(session)) return;
      setLoaded(current => {
        if (!current?.billing || current.account !== account) return current;
        const { orders, quote } = current.billing;
        const nextOrders = orders.some(existing => existing.id === order.id)
          ? orders.map(existing => existing.id === order.id ? order : existing)
          : [order, ...orders];
        return { account, billing: { quote, orders: nextOrders } };
      });
      if (order.status === "EXPIRED" || order.supportTicketId) purchaseKey.current = null;
      onSuccess?.(order);
    } catch (error) {
      if (browserSessionIsCurrent(session)) setError(errorMessage(error, "Could not update this order. Try again."));
    } finally {
      actionInFlight.current = false;
      setBusy(null);
    }
  }, [account]);

  const checkStatus = useCallback((orderId: string) => performOrderAction(
    orderId, () => api.post<Order>(`${endpoint}/${encodeURIComponent(orderId)}/check-status`, {}),
  ), [performOrderAction]);

  useEffect(() => {
    if (!billing || impersonating) return;
    const url = new URL(window.location.href);
    const orderId = url.searchParams.get("order");
    if (!orderId || checkedReturn.current === orderId || !billing.orders.some(order => order.id === orderId)) return;
    checkedReturn.current = orderId;
    url.searchParams.delete("order");
    window.history.replaceState(null, "", url);
    void checkStatus(orderId);
  }, [billing, checkStatus, impersonating]);

  function startCheckout(quote: Quote) {
    if (actionInFlight.current) return;
    const key = purchaseKey.current?.amount === quote.amountInPaisa
      ? purchaseKey.current.key : window.crypto.randomUUID();
    purchaseKey.current = { amount: quote.amountInPaisa, key };
    void performOrderAction("purchase", () => api.post<Order>(endpoint, {
      expectedAmountInPaisa: quote.amountInPaisa,
      idempotencyKey: key,
    }), order => {
      const url = hostedPaymentUrl(order);
      if (url) window.location.assign(url);
      else if (order.status === "PENDING" && order.paymentUrl) setError("This payment link is unavailable. Check your order status.");
    });
  }

  function submitDetails(orderId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void performOrderAction(orderId, () => api.post<Order>(`${endpoint}/${encodeURIComponent(orderId)}/details`, {
      name: String(fields.get("name") ?? "").trim(),
      whatsappNumber: String(fields.get("whatsappNumber") ?? "").trim(),
      email: String(fields.get("email") ?? "").trim(),
    }));
  }

  if (loading || !user) return <PortalLoading />;

  const quote = billing?.quote;
  const orderInProgress = billing?.orders.some(blocksNewOrder);
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <section className="mx-auto max-w-3xl space-y-5">
        <header>
          <Link href="/dashboard/billing" className="text-sm font-semibold text-[var(--nx-muted)] underline">Back to Billing</Link>
          <h1 className="mt-3 text-2xl font-semibold text-[var(--nx-text)]">WhatsApp Blue Tick assistance</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Get help preparing your verification request. Meta decides whether to approve the badge.</p>
        </header>
        {impersonating ? (
          <p className="nx-surface p-5 text-sm text-[var(--nx-muted)]">Sign in to your own workspace to manage an assistance purchase.</p>
        ) : loadError ? (
          <div className="nx-surface p-5">
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">{loadError}</p>
            <button type="button" className="nx-workspace-button mt-3 min-h-10" onClick={() => { setLoaded(null); setReload(value => value + 1); }}>Retry</button>
          </div>
        ) : !billing ? (
          <p role="status" className="text-sm text-[var(--nx-muted)]">Loading assistance and orders…</p>
        ) : (
          <>
            {error && <p role="alert" className="rounded-lg border border-red-200 p-4 text-sm text-red-700 dark:border-red-900 dark:text-red-300">{error}</p>}
            {quote ? (
              <section aria-labelledby="assistance-purchase" className="nx-surface p-5 sm:p-6">
                <h2 id="assistance-purchase" className="text-lg font-semibold text-[var(--nx-text)]">Purchase assistance</h2>
                <dl className="mt-3 max-w-sm space-y-2 text-sm text-[var(--nx-muted)]">
                  <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>{currency.format(quote.subtotalInPaisa / 100)}</dd></div>
                  <div className="flex justify-between gap-3"><dt>GST</dt><dd>{currency.format(quote.taxInPaisa / 100)}</dd></div>
                  <div className="flex justify-between gap-3 border-t border-[var(--nx-border)] pt-2 font-semibold text-[var(--nx-text)]">
                    <dt>Total</dt><dd>{currency.format(quote.amountInPaisa / 100)}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-sm text-[var(--nx-muted)]">
                  {orderInProgress ? "Finish the order below before starting another purchase." : "After payment is verified, enter your name, WhatsApp number and email for Support."}
                </p>
                <button type="button" className="nx-workspace-button nx-workspace-button-primary mt-4 min-h-10"
                  disabled={Boolean(busy) || orderInProgress} onClick={() => startCheckout(quote)}>
                  {busy === "purchase" ? "Opening checkout…" : "Buy Now"}
                </button>
              </section>
            ) : (
              <p className="nx-surface p-5 text-sm text-[var(--nx-muted)]">New assistance purchases are currently unavailable.</p>
            )}
            {billing.orders.map(order => {
              const pending = order.status === "PENDING" || order.status === "CREATED";
              const url = hostedPaymentUrl(order);
              return (
                <section key={order.id} aria-label="Blue Tick assistance order" className="nx-surface p-5 sm:p-6">
                  <p className="text-sm font-semibold text-[var(--nx-text)]">Assistance order · {currency.format(order.amountInPaisa / 100)}</p>
                  {order.status === "PAID" ? order.supportTicketId ? (
                    <p role="status" className="mt-2 text-sm text-[var(--nx-muted)]">Payment confirmed. Support has received your details.</p>
                  ) : (
                    <AssistanceDetails disabled={Boolean(busy)} onSubmit={event => submitDetails(order.id, event)} />
                  ) : order.status === "REVIEW" ? (
                    <p className="mt-2 text-sm text-[var(--nx-muted)]">Support is reviewing this payment.</p>
                  ) : order.status === "EXPIRED" ? (
                    <p className="mt-2 text-sm text-[var(--nx-muted)]">This checkout has expired.</p>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--nx-muted)]">Waiting for payment verification.</p>
                  )}
                  {pending && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {url && !busy && <a href={url} className="nx-workspace-button nx-workspace-button-primary min-h-10">Continue payment</a>}
                      <button type="button" className="nx-workspace-button min-h-10" disabled={Boolean(busy)} onClick={() => void checkStatus(order.id)}>
                        {busy === order.id ? "Checking…" : "Check payment status"}
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </>
        )}
      </section>
    </DashboardShell>
  );
}

function AssistanceDetails({ disabled, onSubmit }: { disabled: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <form aria-label="Blue Tick assistance details" onSubmit={onSubmit} className="mt-3 space-y-3">
      <p className="text-sm text-[var(--nx-muted)]">Payment confirmed. Send the details for the WhatsApp account you want help with.</p>
      <label className="grid gap-1 text-sm font-semibold text-[var(--nx-text)]">
        Name
        <input name="name" type="text" required minLength={2} maxLength={100} autoComplete="name" className="nx-workspace-input min-h-11" />
      </label>
      <label className="grid gap-1 text-sm font-semibold text-[var(--nx-text)]">
        WhatsApp number
        <input name="whatsappNumber" type="tel" required maxLength={25} autoComplete="tel" placeholder="+91…" className="nx-workspace-input min-h-11" />
      </label>
      <label className="grid gap-1 text-sm font-semibold text-[var(--nx-text)]">
        Email
        <input name="email" type="email" required maxLength={254} autoComplete="email" className="nx-workspace-input min-h-11" />
      </label>
      <button type="submit" className="nx-workspace-button nx-workspace-button-primary min-h-10" disabled={disabled}>Send to Support</button>
    </form>
  );
}
