"use client";

import { ArrowUpRight } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, browserSessionIsCurrent, captureBrowserSession } from "../../lib/api";
import { hostedHttpsUrl } from "../../lib/hostedHttpsUrl";
import { isImpersonating } from "../../lib/jwtDecode";

const endpoint = "/api/v1/partner/wallet-top-up";
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const credits = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

type TopUp = {
  available: boolean;
  minimumPaise: number;
  maximumPaise: number;
  order: {
    id: string;
    status: "CREATED" | "PENDING" | "SUCCEEDED" | "FAILED" | "EXPIRED" | "CANCELLED";
    amountPaise: number;
    walletCredits: number;
    checkoutUrl: string | null;
    expiresAt: string | null;
  } | null;
};

function readAmount(value: string) {
  const amount = value.trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(amount)) return null;
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function PartnerWalletTopUp({ onSettled }: { onSettled: () => void }) {
  const [topUp, setTopUp] = useState<TopUp | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<"checkout" | "verify" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const actionStarted = useRef(false);
  const responseVersion = useRef(0);
  const checkedReturn = useRef<string | null>(null);
  const observedSettlement = useRef<string | null>(null);
  const checkoutKey = useRef<{ amountPaise: number; previousOrder: string | null; key: string } | null>(null);
  const order = topUp?.order;
  const orderId = order?.id;
  const pendingOrder = order?.status === "CREATED" || order?.status === "PENDING";
  const isPaid = order?.status === "SUCCEEDED";
  const checkoutUrl = order?.status === "PENDING" ? hostedHttpsUrl(order.checkoutUrl) : null;

  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    const version = responseVersion.current;
    void api.get<TopUp>(endpoint, { signal: controller.signal })
      .then((status) => {
        if (!controller.signal.aborted && version === responseVersion.current && browserSessionIsCurrent(session)) {
          setTopUp(status);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && version === responseVersion.current && browserSessionIsCurrent(session)) {
          setError("Could not load wallet checkout. Refresh its status and try again.");
        }
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!pendingOrder || busy) return;
    const timeout = window.setTimeout(() => setReload((value) => value + 1), 6000);
    return () => window.clearTimeout(timeout);
  }, [busy, pendingOrder, reload]);

  useEffect(() => {
    if (!orderId || !isPaid || observedSettlement.current === orderId) return;
    observedSettlement.current = orderId;
    onSettled();
  }, [isPaid, onSettled, orderId]);

  const doAction = useCallback(async (
    action: "checkout" | "verify",
    request: () => Promise<TopUp>,
  ) => {
    if (actionStarted.current) return;
    const session = captureBrowserSession();
    if (isImpersonating(session.access)) return;
    actionStarted.current = true;
    responseVersion.current += 1;
    setBusy(action);
    setError(null);
    try {
      const result = await request();
      if (!browserSessionIsCurrent(session)) return;
      setTopUp(result);
      if (action === "checkout" && result.order?.status === "PENDING") {
        const target = hostedHttpsUrl(result.order.checkoutUrl);
        if (target) window.location.assign(target.href);
        else setError("This checkout link is unavailable. Check the order status.");
      }
    } catch {
      if (browserSessionIsCurrent(session)) {
        setError(action === "verify"
          ? "SwiftUPI has not confirmed this top-up yet. Check again in a moment."
          : "Wallet checkout could not be opened. Try again to resume the same order.");
        setReload((value) => value + 1);
      }
    } finally {
      actionStarted.current = false;
      setBusy(null);
    }
  }, []);

  const verifyOrder = useCallback((id: string) => doAction(
    "verify", () => api.post<TopUp>(`${endpoint}/orders/${encodeURIComponent(id)}/verify`, {}),
  ), [doAction]);

  useEffect(() => {
    if (!pendingOrder || !orderId || checkedReturn.current === orderId ||
        new URLSearchParams(window.location.search).get("topUpOrder") !== orderId) return;
    checkedReturn.current = orderId;
    const url = new URL(window.location.href);
    url.searchParams.delete("topUpOrder");
    window.history.replaceState(null, "", url);
    void verifyOrder(orderId);
  }, [orderId, pendingOrder, verifyOrder]);

  function openCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topUp?.available || order?.status === "PENDING" || actionStarted.current) return;
    const amountPaise = order?.status === "CREATED" ? order.amountPaise : readAmount(amount);
    if (amountPaise === null || amountPaise < topUp.minimumPaise || amountPaise > topUp.maximumPaise) {
      setError(`Enter an amount from ${rupees.format(topUp.minimumPaise / 100)} to ${rupees.format(topUp.maximumPaise / 100)}.`);
      return;
    }
    const previousOrder = orderId ?? null;
    const key = checkoutKey.current?.amountPaise === amountPaise && checkoutKey.current.previousOrder === previousOrder
      ? checkoutKey.current.key : window.crypto.randomUUID();
    checkoutKey.current = { amountPaise, previousOrder, key };
    void doAction("checkout", () => api.post<TopUp>(`${endpoint}/checkout`, {
      amountPaise,
      idempotencyKey: key,
    }));
  }

  return (
    <section className="nx-surface p-5 sm:p-6" aria-labelledby="partner-wallet-topups">
      <h2 id="partner-wallet-topups" className="font-semibold text-[var(--nx-text)]">Add partner credits</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Pay via SwiftUPI. Credits appear in your partner wallet after payment is verified.</p>
      {!topUp && !error && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Checking checkout availability…</p>}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--nx-text)]">{error}</p>}
      {!topUp && error && (
        <button type="button" className="nx-workspace-button mt-3 min-h-10 px-3"
          onClick={() => { setError(null); setReload((value) => value + 1); }}>Refresh checkout</button>
      )}
      {topUp && !topUp.available && !pendingOrder && <p className="mt-3 rounded-lg bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">Online wallet checkout is currently unavailable.</p>}
      {isPaid && order && <p role="status" className="mt-3 rounded-lg bg-[var(--nx-live-soft)] p-3 text-sm font-medium text-[var(--nx-text)]">Payment confirmed. {credits.format(order.walletCredits)} credits added.</p>}
      {order?.status === "PENDING" && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Waiting for SwiftUPI to confirm {rupees.format(order.amountPaise / 100)}.</p>}
      {(order?.status === "FAILED" || order?.status === "EXPIRED" || order?.status === "CANCELLED") && (
        <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">The previous top-up was not completed. Start a new payment when ready.</p>
      )}
      {topUp?.available && order?.status !== "PENDING" && (
        <form onSubmit={openCheckout} className="mt-4 space-y-3" aria-label="Partner credit top-up">
          {order?.status === "CREATED" ? (
            <p className="text-sm text-[var(--nx-text)]">Continue the existing {rupees.format(order.amountPaise / 100)} top-up.</p>
          ) : (
            <label className="block text-sm font-medium text-[var(--nx-text)]">
              Top-up amount (₹)
              <input autoComplete="off" inputMode="decimal" name="amount" maxLength={12} required
                value={amount} onChange={(event) => setAmount(event.target.value)}
                className="nx-workspace-field mt-2 min-h-11 w-full" />
            </label>
          )}
          <button type="submit" disabled={Boolean(busy)} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 disabled:opacity-60">
            {busy === "checkout" ? "Opening checkout…" : order?.status === "CREATED" ? "Resume top-up checkout" : "Pay with SwiftUPI"}
          </button>
        </form>
      )}
      {pendingOrder && orderId && (
        <div className="mt-4 flex flex-wrap gap-2">
          {checkoutUrl && (
            <a href={checkoutUrl.href} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">
              Continue payment <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </a>
          )}
          <button type="button" disabled={Boolean(busy)} onClick={() => void verifyOrder(orderId)}
            className="nx-workspace-button min-h-10 px-4 disabled:opacity-60">
            {busy === "verify" ? "Checking payment…" : "Check top-up status"}
          </button>
        </div>
      )}
    </section>
  );
}
