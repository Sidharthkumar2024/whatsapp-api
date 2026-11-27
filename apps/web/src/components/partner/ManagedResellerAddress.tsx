"use client";

import { NEXADLY_ORIGINS } from "@nexaflow/shared";
import { useEffect, useRef, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../lib/api";

const endpoint = "/api/v1/partner/program/managed-subdomain";

type ManagedAddress = {
  hostname: string | null;
  status: "NOT_ELIGIBLE" | "UNAVAILABLE" | "NOT_RESERVED" | "PENDING_INFRASTRUCTURE" | "PROVISIONING" | "ACTIVE";
  loginUrl: string;
};

export function ManagedResellerAddress() {
  const [session] = useState(captureBrowserSession);
  const [address, setAddress] = useState<ManagedAddress | null>(null);
  const [busy, setBusy] = useState<"reserve" | "refresh" | null>(null);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<ManagedAddress>(endpoint, { cache: "no-store", signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setAddress(result);
    }).catch(() => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setError("Could not load your reseller address.");
    });
    return () => controller.abort();
  }, [session]);

  async function updateAddress(action: "reserve" | "refresh") {
    if (inFlight.current || !browserSessionIsCurrent(session)) return;
    inFlight.current = true;
    setBusy(action);
    setError(null);
    try {
      const result = action === "reserve"
        ? await api.post<ManagedAddress>(endpoint, {})
        : await api.get<ManagedAddress>(endpoint, { cache: "no-store" });
      if (browserSessionIsCurrent(session)) setAddress(result);
    } catch (failure) {
      if (browserSessionIsCurrent(session)) {
        setError(failure instanceof ApiClientError ? failure.message
          : action === "reserve" ? "Could not reserve your reseller address." : "Could not check your reseller address.");
      }
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  if (address?.status === "NOT_ELIGIBLE") return null;
  const progressing = address?.status === "PENDING_INFRASTRUCTURE" || address?.status === "PROVISIONING";
  const active = address?.status === "ACTIVE";
  const resellerLogin = active && address.hostname && /^reseller-[a-z0-9-]+\.nexadly\.com$/.test(address.hostname) &&
    address.loginUrl === `https://${address.hostname}/login` ? address.loginUrl : null;
  const loginUrl = active ? resellerLogin ?? `${NEXADLY_ORIGINS.login}/login` : address?.loginUrl;
  return (
    <section aria-labelledby="reseller-address-title" className="nx-surface space-y-3 p-4">
      <h2 id="reseller-address-title" className="text-sm font-semibold text-[var(--nx-text)]">Reseller sign-in address</h2>
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {!address && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking your address…</p>}
      {address?.hostname && <p className="break-all text-sm font-medium text-[var(--nx-text)]">{address.hostname}</p>}
      {address?.status === "PENDING_INFRASTRUCTURE" && (
        <p role="status" className="text-sm text-[var(--nx-muted)]">Address reserved. DNS, HTTPS and portal routing are pending.</p>
      )}
      {address?.status === "PROVISIONING" && (
        <p role="status" className="text-sm text-[var(--nx-muted)]">Setting up DNS and HTTPS. You can sign in through Nexa Flow while setup finishes.</p>
      )}
      {resellerLogin && (
        <p role="status" className="text-sm text-[var(--nx-muted)]">Your reseller sign-in address is ready.</p>
      )}
      {address?.status === "UNAVAILABLE" && (
        <p className="text-sm text-[var(--nx-muted)]">Managed addresses are unavailable on this deployment.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {address?.status === "NOT_RESERVED" && (
          <button type="button" disabled={Boolean(busy)} onClick={() => void updateAddress("reserve")} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-3">
            {busy === "reserve" ? "Reserving…" : "Reserve address"}
          </button>
        )}
        {(progressing || (!address && error) || busy === "refresh") && (
          <button type="button" disabled={Boolean(busy)} onClick={() => void updateAddress("refresh")} className="nx-workspace-button min-h-11 px-3">
            {busy === "refresh" ? "Checking…" : "Check status"}
          </button>
        )}
        {loginUrl && (
          <a href={loginUrl} target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-11 px-3">
            {resellerLogin ? "Open reseller sign-in" : "Open Nexa Flow sign-in"}
          </a>
        )}
      </div>
    </section>
  );
}
