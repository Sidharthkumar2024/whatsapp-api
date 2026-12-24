"use client";

import { useCallback, useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import {
  Check,
  Clock3,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface PinStatus {
  active: boolean;
  expiresAt: string | null;
  attemptsRemaining: number;
}

interface IssuedPin {
  pin: string;
  expiresAt: string;
  maxAttempts: number;
}

export default function SupportAccessSettingsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [status, setStatus] = useState<PinStatus | null>(null);
  const [issued, setIssued] = useState<IssuedPin | null>(null);
  const [busy, setBusy] = useState<"load" | "issue" | "revoke" | null>("load");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setBusy("load");
    try {
      const next = await api.get<PinStatus>("/api/v1/support-access/pin");
      setStatus(next);
      setIssued((current) => next.active && current?.expiresAt === next.expiresAt ? current : null);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Could not load support access status.",
      );
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    if (user) void refresh();
  }, [refresh, user]);

  async function issuePin() {
    setBusy("issue");
    setCopied(false);
    try {
      const next = await api.post<IssuedPin>("/api/v1/support-access/pin", {});
      setIssued(next);
      setStatus({
        active: true,
        expiresAt: next.expiresAt,
        attemptsRemaining: next.maxAttempts,
      });
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Could not create a support PIN.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function revokePin() {
    setBusy("revoke");
    try {
      await api.delete<{ revoked: boolean }>("/api/v1/support-access/pin");
      setIssued(null);
      setStatus({ active: false, expiresAt: null, attemptsRemaining: 0 });
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Could not revoke the support PIN.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function copyPin() {
    if (!issued) return;
    setCopied(false);
    try {
      await navigator.clipboard.writeText(issued.pin);
      setCopied(true);
      setError(null);
    } catch {
      setError("Copy failed. Select the PIN and copy it manually.");
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  const expiry = status?.expiresAt
    ? new Date(status.expiresAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Customer-approved support access</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">Create a single-use PIN to let an authorised Nexadly or agency support operator inspect your WhatsApp account.</p>
      </header>
        <section aria-labelledby="support-pin-heading" className="nx-surface w-full overflow-hidden">
          <div className="flex flex-col gap-4 border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
                <ShieldCheck aria-hidden="true" className="size-6" />
              </span>
              <div className="min-w-0">
                <h2 id="support-pin-heading" className="text-lg font-semibold text-[var(--nx-text)]">
                  Support session PIN
                </h2>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
                  Only create a PIN while speaking with support. They must enter
                  both this code and an audit reason to open your account.
                </p>
              </div>
            </div>
            <span role="status" className={`inline-flex min-h-8 w-fit shrink-0 items-center rounded-full border border-[var(--nx-border)] px-3 text-sm font-semibold ${status?.active ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface)] text-[var(--nx-muted)]"}`}>
              {status === null ? (busy === "load" ? "Checking PIN status…" : "Status unavailable") : status.active ? "PIN active" : "No active PIN"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,18rem)]">
            <div className="min-w-0">
              {issued ? (
                <div className="rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] p-4 text-center sm:p-6">
                  <p className="text-sm font-semibold text-[var(--ag-green-strong)]">
                    Share this PIN once
                  </p>
                  <p className="mt-3 select-all font-mono text-3xl font-bold tracking-[0.15em] text-[var(--nx-text)] sm:text-5xl">
                    {issued.pin.slice(0, 3)} {issued.pin.slice(3)}
                  </p>
                  <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => void copyPin()}
                      className="nx-workspace-button nx-workspace-button-primary min-h-10"
                    >
                      {copied ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      <span aria-live="polite">{copied ? "Copied" : "Copy PIN"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void revokePin()}
                      disabled={busy !== null}
                      className="nx-workspace-button nx-action-danger min-h-10"
                    >
                      {busy === "revoke" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                      Revoke now
                    </button>
                  </div>
                  <p className="mt-4 text-xs text-[var(--nx-muted)]">
                    The raw PIN is shown only on this screen. Refreshing will
                    hide it.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] p-5 text-center sm:p-8">
                  <KeyRound aria-hidden="true" className="mx-auto size-8 text-[var(--ag-green-strong)]" />
                  <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[var(--nx-muted)]">
                    Creating a new PIN immediately replaces any older code for
                    this account.
                  </p>
                  <button
                    type="button"
                    onClick={() => void issuePin()}
                    disabled={busy !== null}
                    className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-10"
                  >
                    {busy === "issue" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound className="h-4 w-4" />
                    )}
                    {status?.active ? "Replace PIN" : "Generate support PIN"}
                  </button>
                </div>
              )}
            </div>

            <aside className="space-y-3">
              <SecurityFact
                icon={Clock3}
                label="Expiry"
                value={
                  expiry ? `Today at ${expiry}` : "10 minutes after creation"
                }
              />
              <SecurityFact
                icon={RefreshCw}
                label="Usage"
                value="Single-use; consumed when access starts"
              />
              <SecurityFact
                icon={ShieldCheck}
                label="Failed attempts"
                value={
                  status?.active
                    ? `${status.attemptsRemaining} remaining`
                    : "Locks after 5 attempts"
                }
              />
            </aside>
          </div>

          {error ? (
            <div
              role="alert"
              className="mx-4 mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-200 sm:mx-6"
            >
              {error}
            </div>
          ) : null}

          <footer className="flex flex-col gap-3 border-t border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm leading-5 text-[var(--nx-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>
              Every successful or failed access attempt is recorded in the audit
              log.
            </span>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={busy !== null}
              className="nx-workspace-button min-h-10 self-start"
            >
              {busy === "load" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Refresh status
            </button>
          </footer>
        </section>
    </DashboardShell>
  );
}

function SecurityFact({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Clock3;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-muted)]">
        <Icon aria-hidden="true" className="size-4 text-[var(--ag-green-strong)]" />
        {label}
      </div>
      <p className="mt-1 text-sm font-semibold leading-6 text-[var(--nx-text)]">
        {value}
      </p>
    </div>
  );
}
