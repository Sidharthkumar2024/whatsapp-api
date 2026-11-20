import { useEffect, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../lib/api";

const endpoint = "/api/v1/partner/program/managed-subdomain";

type ManagedAddress = {
  hostname: string | null;
  status: "NOT_ELIGIBLE" | "UNAVAILABLE" | "NOT_RESERVED" | "PENDING_INFRASTRUCTURE";
  loginUrl: string;
};

export function ManagedResellerAddress() {
  const [session] = useState(captureBrowserSession);
  const [address, setAddress] = useState<ManagedAddress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<ManagedAddress>(endpoint, { cache: "no-store", signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setAddress(result);
    }).catch(() => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setError("Could not load your reseller address. Reload Partner plan to try again.");
    });
    return () => controller.abort();
  }, [session]);

  async function reserve() {
    if (busy || !browserSessionIsCurrent(session)) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<ManagedAddress>(endpoint, {});
      if (browserSessionIsCurrent(session)) setAddress(result);
    } catch (failure) {
      if (browserSessionIsCurrent(session)) {
        setError(failure instanceof ApiClientError ? failure.message : "Could not reserve your reseller address.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (address?.status === "NOT_ELIGIBLE") return null;
  return (
    <section aria-labelledby="reseller-address-title" className="nx-surface space-y-3 p-4">
      <h2 id="reseller-address-title" className="text-sm font-semibold text-[var(--nx-text)]">Reseller sign-in address</h2>
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {!address && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking your address…</p>}
      {address?.hostname && <p className="break-all text-sm font-medium text-[var(--nx-text)]">{address.hostname}</p>}
      {address?.status === "PENDING_INFRASTRUCTURE" && (
        <p className="text-sm text-[var(--nx-muted)]">Address reserved. DNS, HTTPS and portal routing are pending.</p>
      )}
      {address?.status === "UNAVAILABLE" && (
        <p className="text-sm text-[var(--nx-muted)]">Managed addresses are unavailable on this deployment.</p>
      )}
      {address && <div className="flex flex-wrap gap-2">
        {address.status === "NOT_RESERVED" && (
          <button type="button" disabled={busy} onClick={() => void reserve()} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-3">
            {busy ? "Reserving…" : "Reserve address"}
          </button>
        )}
        <a href={address.loginUrl} target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-11 px-3">Open Nexa Flow sign-in</a>
      </div>}
    </section>
  );
}
