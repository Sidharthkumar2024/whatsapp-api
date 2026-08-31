"use client";

import { useCallback, useEffect, useState } from "react";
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
import {
  CUSTOMER_SETTINGS_NAV,
  SettingsConsoleFrame,
  SettingsStatusPill,
} from "../../../src/components/SettingsConsoleFrame";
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
    try {
      await navigator.clipboard.writeText(issued.pin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy failed. Select the PIN and copy it manually.");
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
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
      <SettingsConsoleFrame
        activeKey="support-access"
        navItems={CUSTOMER_SETTINGS_NAV}
        eyebrow="Security & support"
        title="Customer-approved support access"
        description="Create a short-lived, single-use PIN when you want an authorised NexaFlow or agency operator to inspect your WhatsApp workspace."
        pagesCount={CUSTOMER_SETTINGS_NAV.length}
        workspaceLabel="Customer-controlled access"
      >
        <section className="nx-surface overflow-hidden">
          <div className="flex flex-col gap-4 border-b border-[#ececf1] bg-gradient-to-br from-[#f8f7ff] via-white to-[#f1fbf7] p-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#eeedff] text-[#5147c3]">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div>
                <p className="nx-mono text-[10px] font-bold">Consent gate</p>
                <h2 className="mt-1 text-lg font-bold text-[#17171f]">
                  Support session PIN
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6c6c78]">
                  Only create a PIN while speaking with support. They must enter
                  both this code and an audit reason before your workspace
                  opens.
                </p>
              </div>
            </div>
            <SettingsStatusPill
              enabled={Boolean(status?.active)}
              label={status?.active ? "PIN active" : "No active PIN"}
            />
          </div>

          <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div>
              {issued ? (
                <div className="rounded-[20px] border border-[#cfcdf7] bg-[#f8f7ff] p-6 text-center">
                  <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#6c64c9]">
                    Share this PIN once
                  </p>
                  <p className="mt-4 select-all font-mono text-4xl font-black tracking-[0.34em] text-[#262255] sm:text-5xl">
                    {issued.pin.slice(0, 3)} {issued.pin.slice(3)}
                  </p>
                  <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => void copyPin()}
                      className="nx-button nx-button-brand"
                    >
                      {copied ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      {copied ? "Copied" : "Copy PIN"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void revokePin()}
                      disabled={busy !== null}
                      className="nx-button nx-button-danger"
                    >
                      {busy === "revoke" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                      Revoke now
                    </button>
                  </div>
                  <p className="mt-4 text-xs text-[#6c6c78]">
                    The raw PIN is shown only on this screen. Refreshing will
                    hide it.
                  </p>
                </div>
              ) : (
                <div className="rounded-[20px] border border-dashed border-[#d8d7e4] bg-[#fbfbfd] p-8 text-center">
                  <KeyRound className="mx-auto h-8 w-8 text-[#8178de]" />
                  <h3 className="mt-4 font-bold text-[#252530]">
                    {status?.active
                      ? "A support PIN is already active"
                      : "No support PIN is active"}
                  </h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#777783]">
                    Creating a new PIN immediately replaces any older code for
                    this workspace.
                  </p>
                  <button
                    type="button"
                    onClick={() => void issuePin()}
                    disabled={busy !== null}
                    className="nx-button nx-button-primary mt-5"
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
              className="mx-6 mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          ) : null}

          <footer className="flex flex-col gap-2 border-t border-[#ececf1] bg-[#fbfbfd] px-6 py-4 text-xs leading-5 text-[#6c6c78] sm:flex-row sm:items-center sm:justify-between">
            <span>
              Every successful or failed access attempt is recorded in the audit
              log.
            </span>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={busy !== null}
              className="nx-button nx-button-secondary"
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
      </SettingsConsoleFrame>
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
    <div className="rounded-2xl border border-[#e4e4eb] bg-white p-4">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#8b8b97]">
        <Icon className="h-4 w-4 text-[#5c52d6]" />
        {label}
      </div>
      <p className="mt-2 text-sm font-semibold leading-6 text-[#33333d]">
        {value}
      </p>
    </div>
  );
}
