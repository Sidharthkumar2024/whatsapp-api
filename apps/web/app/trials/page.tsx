"use client";

import { ArrowUpRight, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import {
  PartnerOpsBadge, PartnerOpsEmpty, PartnerOpsFacts, PartnerOpsFeedback,
  PartnerOpsField, PartnerOpsHeader, partnerOpsButton, partnerOpsDate, partnerOpsField,
} from "../../src/components/PartnerOperationsUI";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

type State = "in_trial" | "ending_soon" | "activated" | "lapsed";
interface Trial {
  customerId: string; customerName: string; partnerId: string; partnerName: string;
  source: "domain_signup" | "added_by_partner"; planName: string | null;
  startedAt: string; trialEndsAt: string | null; daysLeft: number | null; state: State;
  ownerEmail: string | null; ownerVerified: boolean; activatedAt: string | null;
}

interface TrialBoard {
  rows: Trial[];
  summary: { inTrial: number; endingSoon: number; activated: number; lapsed: number; conversionPercent: number | null };
}

const states = {
  in_trial: { label: "In trial", tone: "neutral" },
  ending_soon: { label: "Ending soon", tone: "warning" },
  activated: { label: "Activated", tone: "good" },
  lapsed: { label: "Lapsed", tone: "bad" },
} as const;

export default function TrialsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [days, setDays] = useState(30);
  const [state, setState] = useState<State | "">("");
  const [partner, setPartner] = useState("");
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ days: number; data?: TrialBoard; error?: string } | null>(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    const abort = new AbortController();
    void api.get<TrialBoard>(`/api/v1/admin/trials?days=${days}`, { signal: abort.signal })
      .then((data) => { if (!abort.signal.aborted) setResult({ days, data }); })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) setResult({ days, error: error instanceof ApiClientError ? error.message : "Unable to load trials." });
      });
    return () => abort.abort();
  }, [userId, days, attempt]);

  if (loading || !user) return <p className="p-8 text-sm text-[var(--nx-muted)]">Loading trials…</p>;

  const current = result?.days === days ? result : null;
  const data = current?.data;
  const summary = data?.summary;
  const partners = [...new Map(data?.rows.map((row) => [row.partnerId, row.partnerName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const query = search.trim().toLowerCase();
  const rows = data?.rows.filter((row) => (!state || row.state === state)
    && (!partner || row.partnerId === partner)
    && (!query || [row.customerName, row.partnerName, row.ownerEmail ?? ""].some((value) => value.toLowerCase().includes(query))));

  return (
    <DashboardShell user={user} signOut={signOut}>
      <PartnerOpsHeader title="Trials" description="Track partner-sourced trials, upcoming expiry dates and paid activations.">
        <PartnerOpsField label="Started in the last">
          <select value={days} onChange={(event) => { setDays(Number(event.target.value)); setPartner(""); }} className={partnerOpsField}>
            <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">Year</option>
          </select>
        </PartnerOpsField>
      </PartnerOpsHeader>

      {summary && (
        <section aria-label="Trial summary" className="nx-surface mb-5 p-4">
          <PartnerOpsFacts items={[
            ["In trial", summary.inTrial], ["Ending in 2 days", summary.endingSoon], ["Activated", summary.activated], ["Lapsed", summary.lapsed],
            ["Conversion rate", summary.conversionPercent == null ? "—" : `${summary.conversionPercent}%`],
          ]} />
        </section>
      )}

      <div className="nx-surface mb-5 grid items-end gap-4 p-4 sm:grid-cols-2 xl:grid-cols-[1fr_15rem_15rem]">
        <PartnerOpsField label="Search trials">
          <span className="relative">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-[var(--nx-muted)]" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Customer, partner or email"
              className={`${partnerOpsField} pl-9`} />
          </span>
        </PartnerOpsField>
        <PartnerOpsField label="Status">
          <select value={state} onChange={(event) => setState(event.target.value as State | "")} className={partnerOpsField}>
            <option value="">All statuses</option>
            {Object.entries(states).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
          </select>
        </PartnerOpsField>
        <PartnerOpsField label="Partner">
          <select value={partner} onChange={(event) => setPartner(event.target.value)} className={partnerOpsField}>
            <option value="">All partners</option>
            {partners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </PartnerOpsField>
      </div>

      {current?.error && (
        <div className="mb-5">
          <PartnerOpsFeedback error={current.error} />
          <button type="button" className={partnerOpsButton} onClick={() => { setResult(null); setAttempt((value) => value + 1); }}>Retry</button>
        </div>
      )}
      {!current && <PartnerOpsEmpty>Loading trials…</PartnerOpsEmpty>}
      {rows?.length === 0 && <PartnerOpsEmpty>{query || state || partner ? "No trials match your filters." : "No trials started in this period."}</PartnerOpsEmpty>}
      {rows && rows.length > 0 && (
        <ul className="grid gap-4 2xl:grid-cols-2">
          {rows.map((row) => (
            <li key={row.customerId} className="nx-surface min-w-0 p-4 sm:p-5">
              <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words font-semibold text-[var(--nx-text)]">{row.customerName}</h2>
                  {row.ownerEmail && <p className="mt-1 break-all text-sm text-[var(--nx-muted)]">{row.ownerEmail}</p>}
                  {row.ownerEmail && !row.ownerVerified && <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">Email verification pending</p>}
                </div>
                <PartnerOpsBadge tone={states[row.state].tone}>{states[row.state].label}</PartnerOpsBadge>
              </header>
              <PartnerOpsFacts items={[
                ["Partner", row.partnerName],
                ["Source", row.source === "domain_signup" ? "Partner website" : "Added by partner"],
                ["Plan", row.planName ?? "—"],
                ["Started", partnerOpsDate(row.startedAt)],
                [row.state === "activated" ? "Paid since" : "Trial ends", partnerOpsDate(row.state === "activated" ? row.activatedAt : row.trialEndsAt)],
                ...(row.daysLeft != null && row.state !== "activated" ? [["Time remaining", `${row.daysLeft} ${row.daysLeft === 1 ? "day" : "days"}`] as const] : []),
              ]} />
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link href={`/tenants/${row.customerId}`} className={partnerOpsButton}>Open customer <ArrowUpRight size={16} aria-hidden="true" /></Link>
                <Link href={`/tenants/${row.partnerId}`} className={partnerOpsButton}>Open partner <ArrowUpRight size={16} aria-hidden="true" /></Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </DashboardShell>
  );
}
