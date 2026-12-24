"use client";

// Partner channels — REAL backend integration.
//
// Lists every child tenant's WhatsApp connection state. Read-only:
// partners can't directly manage a customer's WABA (Meta requires
// the customer to authorize their own number); we surface the status
// so a partner can spot broken connections + nudge customers.
//
// The previous version hard-coded "waba-01"/"waba-02" entries in
// localStorage. This rewrite pulls real data from
// GET /api/v1/partner/channels.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { RefreshCw, Search } from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Channel {
  id: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED" | "INACTIVE" | "TRIAL";
  wabaPhoneNumber: string | null;
  wabaId: string | null;
  wabaBusinessName: string | null;
  wabaBusinessVertical: string | null;
  wabaTokenExpiresAt: string | null;
  wabaBusinessProfileSyncedAt: string | null;
  isConnected: boolean;
  tokenExpiringSoon: boolean;
  tokenExpired: boolean;
  createdAt: string;
  _count: { conversations: number; contacts: number };
}

function statusBadge(c: Channel): { color: string; label: string } {
  if (!c.isConnected) return { color: "bg-[var(--nx-surface-raised)] text-[var(--nx-text)]", label: "Setup needed" };
  if (c.tokenExpired) return { color: "bg-red-100 text-red-800", label: "Reconnect needed" };
  if (c.tokenExpiringSoon) return { color: "bg-amber-100 text-amber-800", label: "Needs attention" };
  if (c.status !== "ACTIVE") return { color: "bg-amber-100 text-amber-800", label: c.status };
  return { color: "bg-emerald-100 text-emerald-800", label: "Connected" };
}

export default function ChannelManagerPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });

  const [channels, setChannels] = useState<Channel[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "connected" | "issues">("all");
  const [search, setSearch] = useState("");

  async function refresh() {
    setBusy(true);
    setErr(null);
    try {
      const data = await api.get<Channel[]>("/api/v1/partner/channels");
      setChannels(data);
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to load channels: ${e.message}`
          : "Failed to load channels.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  const statusChannels =
    filter === "all"
      ? channels
      : filter === "connected"
        ? channels.filter(
            (c) =>
              c.isConnected && !c.tokenExpired && !c.tokenExpiringSoon && c.status === "ACTIVE",
          )
        : channels.filter(
            (c) =>
              !c.isConnected ||
              c.tokenExpired ||
              c.tokenExpiringSoon ||
              c.status !== "ACTIVE",
          );

  const query = search.trim().toLowerCase();
  const filteredChannels = statusChannels.filter((channel) => !query ||
    [channel.name, channel.wabaPhoneNumber, channel.wabaBusinessName].some((value) => value?.toLowerCase().includes(query)));

  const stats = {
    total: channels.length,
    connected: channels.filter(
      (c) =>
        c.isConnected && !c.tokenExpired && !c.tokenExpiringSoon && c.status === "ACTIVE",
    ).length,
    issues: channels.filter(
      (c) =>
        !c.isConnected ||
        c.tokenExpired ||
        c.tokenExpiringSoon ||
        c.status !== "ACTIVE",
    ).length,
  };

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Customer connections
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            See which customers are ready to work and which need help connecting
            their WhatsApp number.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={busy}
          className="nx-button nx-button-secondary min-h-12"
        >
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {/* Stat cards */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard label="Customer accounts" value={stats.total} accent="slate" />
        <StatCard
          label="Healthy connections"
          value={stats.connected}
          accent="emerald"
        />
        <StatCard
          label="Need attention"
          value={stats.issues}
          accent={stats.issues > 0 ? "red" : "slate"}
        />
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <label className="relative block w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-muted)]" />
          <span className="sr-only">Search customer connections</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search customer or phone number" className="nx-input min-h-12 pl-10" />
        </label>
        <div className="flex flex-wrap gap-2 text-sm">
        {(["all", "connected", "issues"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`min-h-11 rounded-xl border px-4 py-2 font-medium ${
              filter === f
                ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
                : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)]"
            }`}
          >
            {f === "all" ? "All" : f === "connected" ? "Healthy" : "Need attention"}
          </button>
        ))}
        </div>
      </div>

      {/* Channel table */}
      <section className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
        {busy && channels.length === 0 && <p role="status" className="px-5 py-10 text-center text-sm text-[var(--nx-muted)]">Loading customer connections…</p>}
        {filteredChannels.length === 0 && !busy && (
          <div className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">
            {channels.length === 0
              ? "Add your first customer to track their connection health here."
              : "No customers match this search and filter."}
          </div>
        )}
        {filteredChannels.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                <tr>
                  <th className="px-4 py-4 font-semibold">Customer</th>
                  <th className="px-4 py-4 font-semibold">Status</th>
                  <th className="px-4 py-4 font-semibold">Phone number</th>
                  <th className="px-4 py-4 font-semibold">Business</th>
                  <th className="px-4 py-4 text-right font-semibold">Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {filteredChannels.map((c) => {
                  const badge = statusBadge(c);
                  return (
                    <tr key={c.id} className="hover:bg-[var(--nx-surface-raised)]">
                      <td className="px-4 py-4">
                        <Link
                          href={`/partner/customers`}
                          className="font-medium text-[var(--nx-text)] hover:text-emerald-700"
                        >
                          {c.name}
                        </Link>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${badge.color}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-[var(--nx-text)]">
                        {c.wabaPhoneNumber ?? (
                          <span className="text-[var(--nx-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-xs text-[var(--nx-text)]">
                        {c.wabaBusinessName ? (
                          <>
                            <div className="font-medium">{c.wabaBusinessName}</div>
                            {c.wabaBusinessVertical && (
                              <div className="text-[10px] text-[var(--nx-muted)]">
                                {c.wabaBusinessVertical}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-[var(--nx-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-right text-xs text-[var(--nx-muted)]">
                        <div>
                          {c._count.conversations.toLocaleString()} convos
                        </div>
                        <div className="text-[10px] text-[var(--nx-muted)]">
                          {c._count.contacts.toLocaleString()} contacts
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="mt-4 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-[11px] text-[var(--nx-muted)]">
        Customers manage their number connection inside their own workspace.
        Use this overview to spot accounts that need onboarding or support.
      </div>
    </PartnerShell>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: "slate" | "emerald" | "red";
}) {
  const accents = {
    slate: "border-[var(--nx-border)] bg-[var(--nx-surface)]",
    emerald: "border-emerald-200 bg-emerald-50",
    red: "border-red-200 bg-red-50",
  } as const;
  const numColor = {
    slate: "text-[var(--nx-text)]",
    emerald: "text-emerald-800",
    red: "text-red-800",
  } as const;
  return (
    <div className={`rounded-lg border p-4 ${accents[accent]}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
        {label}
      </div>
      <div className={`mt-1 font-mono text-2xl font-semibold ${numColor[accent]}`}>
        {value.toLocaleString()}
      </div>
    </div>
  );
}
