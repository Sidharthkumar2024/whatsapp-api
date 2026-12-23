"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  Clock3,
  ExternalLink,
  RefreshCw,
  Search,
  Smartphone,
} from "lucide-react";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";
import { useScopedPlatformApi } from "../../src/hooks/useScopedPlatformApi";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { ApiClientError } from "../../src/lib/api";

type CaseState =
  | "NOT_CONNECTED"
  | "APPROVED"
  | "PENDING"
  | "ACTION_REQUIRED"
  | "ERROR"
  | "UNKNOWN";

interface DisplayNameCase {
  tenantId: string;
  tenantName: string;
  tenantType: "DIRECT" | "BUSINESS";
  tenantStatus: "ACTIVE" | "SUSPENDED";
  connected: boolean;
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  displayNameStatus: string | null;
  state: CaseState;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

interface DisplayNameList {
  items: DisplayNameCase[];
  summary: {
    total: number;
    approved: number;
    pending: number;
    actionRequired: number;
    notConnected: number;
    unknown: number;
  };
}

const STATE_LABEL: Record<CaseState, string> = {
  NOT_CONNECTED: "Not connected",
  APPROVED: "Approved",
  PENDING: "Pending review",
  ACTION_REQUIRED: "Action required",
  ERROR: "Sync failed",
  UNKNOWN: "Status unknown",
};

const STATE_CLASS: Record<CaseState, string> = {
  NOT_CONNECTED: "border-slate-200 bg-slate-50 text-slate-600",
  APPROVED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PENDING: "border-amber-200 bg-amber-50 text-amber-700",
  ACTION_REQUIRED: "border-red-200 bg-red-50 text-red-700",
  ERROR: "border-red-200 bg-red-50 text-red-700",
  UNKNOWN: "border-blue-200 bg-blue-50 text-blue-700",
};

function formatSyncTime(value: string | null): string {
  if (!value) return "Never synced";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ state }: { state: CaseState }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${STATE_CLASS[state]}`}
    >
      {STATE_LABEL[state]}
    </span>
  );
}

export default function DisplayNameStatusPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading…</p>;
  return <DisplayNameStatusWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} auth={auth} />;
}

function DisplayNameStatusWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, signOut } = auth;
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const canManage = canEditPlatformOperations(user?.platformRole) && !invalidated;

  const loadSequence = useRef(0);
  const [data, setData] = useState<DisplayNameList | null>(null);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"ALL" | CaseState>("ALL");
  const [busy, setBusy] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isCurrent()) return;
    const sequence = ++loadSequence.current;
    setBusy(true);
    setError(null);
    try {
      const data = await api.get<DisplayNameList>(
          "/api/v1/admin/platform-settings/display-name-cases",
        );
      if (!isCurrent() || sequence !== loadSequence.current) return;
      setData(data);
    } catch (caught) {
      if (!isCurrent() || sequence !== loadSequence.current) return;
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Display-name statuses could not be loaded.",
      );
    } finally {
      if (!isCurrent() || sequence !== loadSequence.current) return;
      setBusy(false);
    }
  }, [api, isCurrent]);

  useEffect(() => {
    if (user) void load();
  }, [load, user]);

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data?.items ?? []).filter((item) => {
      if (stateFilter !== "ALL" && item.state !== stateFilter) return false;
      if (!needle) return true;
      return [
        item.tenantName,
        item.displayPhoneNumber,
        item.verifiedName,
        item.wabaId,
        item.phoneNumberId,
      ].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [data?.items, query, stateFilter]);

  async function syncCase(item: DisplayNameCase) {
    if (!canManage || !isCurrent()) return;
    setSyncingId(item.tenantId);
    setError(null);
    setNotice(null);
    try {
      await api.post(
        `/api/v1/admin/platform-settings/display-name-cases/${encodeURIComponent(item.tenantId)}/sync`,
        {},
      );
      if (!isCurrent()) return;
      setNotice(`${item.tenantName} status synced from Meta.`);
      await load();
    } catch (caught) {
      if (!isCurrent()) return;
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Meta status sync failed.",
      );
    } finally {
      if (!isCurrent()) return;
      setSyncingId(null);
    }
  }

  if (invalidated || !user) return <p role="status" className="p-5 text-sm">The browser account changed. Reopen this page to continue.</p>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      {!canManage && <p role="status" className="mb-4 text-sm text-slate-600">Read-only: your platform role can inspect this page but cannot change operational state.</p>}
      <div className="mx-auto max-w-[1500px] space-y-6">
        <header className="overflow-hidden rounded-3xl bg-slate-950 px-6 py-7 text-white shadow-xl sm:px-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-emerald-300">
                <BadgeCheck className="h-4 w-4" /> Meta operations
              </div>
              <h1 className="mt-3 text-3xl font-bold tracking-tight !text-white">
                WhatsApp display names
              </h1>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
                Track the verified display name and Meta review state for every
                customer number. Name-change requests still originate in
                WhatsApp Manager; this screen monitors and remediates the result.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/whatsapp-api"
                className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10"
              >
                WhatsApp API setup <ExternalLink className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => void load()}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>
        </header>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard icon={Building2} label="Customer accounts" value={data?.summary.total ?? 0} />
          <MetricCard icon={BadgeCheck} label="Approved" value={data?.summary.approved ?? 0} tone="emerald" />
          <MetricCard icon={Clock3} label="Pending review" value={data?.summary.pending ?? 0} tone="amber" />
          <MetricCard icon={AlertTriangle} label="Needs action" value={data?.summary.actionRequired ?? 0} tone="red" />
          <MetricCard icon={Smartphone} label="Not connected" value={data?.summary.notConnected ?? 0} />
        </div>

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}
        {notice ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block w-full sm:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search account, number, WABA or name"
                className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 text-sm outline-none ring-emerald-500 focus:ring-2"
              />
            </label>
            <select
              value={stateFilter}
              onChange={(event) => setStateFilter(event.target.value as "ALL" | CaseState)}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 outline-none ring-emerald-500 focus:ring-2"
            >
              <option value="ALL">All review states</option>
              {Object.entries(STATE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Account</th>
                  <th className="px-5 py-3 font-semibold">WhatsApp number</th>
                  <th className="px-5 py-3 font-semibold">Verified name</th>
                  <th className="px-5 py-3 font-semibold">Meta state</th>
                  <th className="px-5 py-3 font-semibold">Last sync</th>
                  <th className="px-5 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((item) => (
                  <tr key={item.tenantId} className="align-top hover:bg-slate-50/80">
                    <td className="px-5 py-4">
                      <Link href={`/tenants/${item.tenantId}`} className="font-semibold text-slate-950 hover:text-emerald-700">
                        {item.tenantName}
                      </Link>
                      <p className="mt-1 text-xs text-slate-500">{item.tenantType} · {item.tenantStatus}</p>
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-medium text-slate-800">{item.displayPhoneNumber ?? "Not available"}</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">ID {item.phoneNumberId ?? "—"}</p>
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-medium text-slate-800">{item.verifiedName ?? "Not synced"}</p>
                      <p className="mt-1 text-xs text-slate-500">{item.displayNameStatus ?? "No Meta status"}</p>
                      {item.lastSyncError ? <p className="mt-2 max-w-xs text-xs text-red-600">{item.lastSyncError}</p> : null}
                    </td>
                    <td className="px-5 py-4"><StatusBadge state={item.state} /></td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">{formatSyncTime(item.lastSyncedAt)}</td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => void syncCase(item)}
                        disabled={!canManage || !item.connected || busy || syncingId === item.tenantId}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncingId === item.tenantId ? "animate-spin" : ""}`} />
                        Sync Meta
                      </button>
                    </td>
                  </tr>
                ))}
                {!busy && visibleItems.length === 0 ? (
                  <tr><td colSpan={6} className="px-5 py-14 text-center text-sm text-slate-500">No customer numbers match this filter.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-3">
          <RemediationStep number="01" title="Request in Meta" body="Submit the business display-name change inside WhatsApp Manager." />
          <RemediationStep number="02" title="Wait for review" body="Meta reviews the name and publishes a pending, approved, declined, or expired state." />
          <RemediationStep number="03" title="Sync and register" body="Refresh here. After approval, complete the phone-number registration step required by Meta." />
        </section>
      </div>
    </DashboardShell>
  );
}

function MetricCard({ icon: Icon, label, value, tone = "slate" }: { icon: typeof Building2; label: string; value: number; tone?: "slate" | "emerald" | "amber" | "red" }) {
  const tones = { slate: "bg-slate-100 text-slate-600", emerald: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-700", red: "bg-red-50 text-red-700" };
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-[.1em] text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold text-slate-950">{value.toLocaleString()}</p></div><span className={`rounded-xl p-2.5 ${tones[tone]}`}><Icon className="h-5 w-5" /></span></div></div>;
}

function RemediationStep({ number, title, body }: { number: string; title: string; body: string }) {
  return <div className="flex gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-950 text-xs font-bold text-white">{number}</span><div><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-1 text-sm leading-6 text-slate-500">{body}</p></div></div>;
}
