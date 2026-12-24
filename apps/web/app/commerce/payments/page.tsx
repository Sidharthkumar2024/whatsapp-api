"use client";

import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";

import { ArrowUpRight, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api } from "../../../src/lib/api";
import { IntegrationLogo } from "../../../src/components/IntegrationLogo";
import { ChatGateways } from "./ChatGateways";
import { CommerceTabs } from "../CommerceTabs";

type Provider = "razorpay" | "payu";
type NumberOption = { id: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean; status: string };
type Configuration = { provider: Provider; name: string; status: "active" | "needs_connecting" | "needs_testing" | "unknown" };
type Result = { numberId: string; configurations: Configuration[] } | { numberId: string; error: string };

const providers = [
  { id: "razorpay", label: "Razorpay", dashboard: "https://dashboard.razorpay.com/", guide: "https://razorpay.com/docs/payments/whatsapp/integrate/" },
  { id: "payu", label: "PayU", dashboard: "https://onboarding.payu.in/app/account/signin", guide: "https://docs.payu.in/docs/link-payu-with-whatsapp-business-account" },
] as const;

const statusLabels: Record<Configuration["status"], string> = {
  active: "Active in Meta",
  needs_connecting: "Authorization pending",
  needs_testing: "Test payment required",
  unknown: "Check status in WhatsApp Manager",
};

function PaymentSetup() {
  const [numbers, setNumbers] = useState<NumberOption[] | null>(null);
  const [numbersError, setNumbersError] = useState("");
  const [numberAttempt, setNumberAttempt] = useState(0);
  const [numberId, setNumberId] = useState("");
  const [request, setRequest] = useState<{ numberId: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const checking = request?.numberId === numberId;
  const currentResult = result?.numberId === numberId ? result : null;
  const configurations = currentResult && "configurations" in currentResult ? currentResult.configurations : null;

  useEffect(() => {
    const controller = new AbortController();
    void api.get<NumberOption[]>("/api/v1/whatsapp/numbers", { signal: controller.signal })
      .then((items) => {
        if (controller.signal.aborted) return;
        const active = items.filter(({ status }) => status === "ACTIVE");
        setNumbers(active);
        setNumberId(active.find(({ isPrimary }) => isPrimary)?.id ?? active[0]?.id ?? "");
      })
      .catch(() => {
        if (!controller.signal.aborted) setNumbersError("Could not load your WhatsApp numbers.");
      });
    return () => controller.abort();
  }, [numberAttempt]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void api.get<{ configurations: Configuration[] }>(
      `/api/v1/commerce/numbers/${encodeURIComponent(request.numberId)}/payment-configurations`,
      { signal: controller.signal },
    ).then(({ configurations }) => {
      if (!controller.signal.aborted) setResult({ numberId: request.numberId, configurations });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setResult({ numberId: request.numberId, error: cause instanceof Error ? cause.message : "Could not check payment configurations." });
    }).finally(() => {
      if (!controller.signal.aborted) setRequest(null);
    });
    return () => controller.abort();
  }, [request]);

  return (
    <>
      <section aria-labelledby="check-payment-heading" className="nx-card mb-4 p-4 sm:p-5">
        <h2 id="check-payment-heading" className="text-lg font-semibold">WhatsApp payment configuration</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">In WhatsApp Manager, choose your business account and open Payment Methods → India. Add a direct pay method, give it a configuration name, choose your gateway, and authorize it with your merchant account.</p>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          {numbers && numbers.length > 0 && (
            <label className="min-w-0 text-sm font-semibold">
              WhatsApp number
              <select value={numberId} className="nx-workspace-field nx-workspace-select min-h-10 mt-1 block w-full max-w-full sm:min-w-60" onChange={(event) => {
                setRequest(null);
                setResult(null);
                setNumberId(event.target.value);
              }}>
                {numbers.map((number) => <option key={number.id} value={number.id}>{[number.label, number.displayPhoneNumber].filter(Boolean).join(" · ") || "WhatsApp number"}</option>)}
              </select>
            </label>
          )}
          {numberId && (
            <button type="button" disabled={checking} className="nx-workspace-button nx-workspace-button-primary min-h-10" onClick={() => {
              setResult(null);
              setRequest({ numberId });
            }}>
              <RefreshCw aria-hidden="true" className="size-4" />
              {checking ? "Checking…" : "Check configurations"}
            </button>
          )}
          <a href="https://business.facebook.com/wa/manage/" target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">
            Open WhatsApp Manager
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        </div>
        {numbersError && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{numbersError}</p>
            <button type="button" className="nx-workspace-button" onClick={() => {
              setNumbersError("");
              setNumberAttempt((attempt) => attempt + 1);
            }}>Retry numbers</button>
          </div>
        )}
        {!numbers && !numbersError && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading WhatsApp numbers…</p>}
        {numbers?.length === 0 && (
          <p className="mt-3 text-sm text-[var(--nx-muted)]">Connect a WhatsApp number in <Link href="/whatsapp-settings" className="font-semibold underline">WhatsApp setup</Link> to check its payment methods.</p>
        )}
        {checking && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Checking the selected account in Meta…</p>}
        {currentResult && "error" in currentResult && <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">{currentResult.error}</p>}
        {configurations && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Meta returned {configurations.length} {configurations.length === 1 ? "configuration" : "configurations"} for Razorpay and PayU.</p>}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {providers.map(({ id, label, dashboard, guide }) => {
          const matches = configurations?.filter(({ provider }) => provider === id);
          return (
            <section key={id} aria-labelledby={`payment-provider-${id}`} className="nx-card flex flex-col p-5 sm:p-6">
              <h2 id={`payment-provider-${id}`} className="flex items-center gap-3 text-xl font-semibold">
                <IntegrationLogo name={id.toUpperCase()} />
                {label}
              </h2>
              {!matches && <p className="mt-1 text-sm text-[var(--nx-muted)]">Check the selected number to see its {label} configuration names and status.</p>}
              {matches?.length === 0 && <p className="mt-1 text-sm text-[var(--nx-muted)]">Meta returned no {label} configurations for this account.</p>}
              {!!matches?.length && <ul className="mt-3 space-y-2">
                {matches.map(({ name, status }) => (
                  <li key={name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nx-border)] px-3 py-2">
                    <span className="min-w-0 break-all text-sm font-semibold">{name}</span>
                    <span className={`text-xs font-medium ${status === "active" ? "text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)]"}`}>{statusLabels[status]}</span>
                  </li>
                ))}
              </ul>}
              <div className="mt-auto flex flex-wrap gap-2 pt-5">
                <a href={dashboard} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">Open {label} <ArrowUpRight aria-hidden="true" className="size-4" /></a>
                <a href={guide} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">Setup guide <ArrowUpRight aria-hidden="true" className="size-4" /></a>
                {id === "razorpay" && <Link href="/razorpay-payment-links" className="nx-workspace-button nx-workspace-button-primary min-h-10">Manage link webhook</Link>}
              </div>
            </section>
          );
        })}
      </div>

    </>
  );
}

export default function CommercePaymentsPage() {
  const { user, loading, features, products, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  if (loading || !user) return <PortalLoading label="Loading payments…" />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5">
        <h1 className="nx-display text-3xl font-semibold">Payments</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Collect money in the chat, by payment link or inside WhatsApp.</p>
      </header>
      <CommerceTabs current="payments" />
      <ChatGateways />
      <h2 className="text-lg font-semibold text-[var(--nx-text)]">Pay inside WhatsApp (India)</h2>
      <p className="mb-4 mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Meta supports Razorpay and PayU here. You approve them in WhatsApp Manager.</p>
      <PaymentSetup key={`${user.tenantId}:${user.id}`} />
    </DashboardShell>
  );
}
