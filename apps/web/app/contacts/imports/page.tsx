"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface ContactImport { id: string; label: string; total: number; created: number; skipped: number; invalid: number; left: number; error: string | null; status: "DONE" | "RUNNING" | "STOPPED"; by: string | null; createdAt: string }
const STATUS = { DONE: "Done", RUNNING: "Importing", STOPPED: "Stopped early" } as const;

function Imports() {
  const [imports, setImports] = useState<ContactImport[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setImports(await api.get<ContactImport[]>("/api/v1/contacts/imports")); setError(""); }
    catch (cause) { setError(cause instanceof ApiClientError ? cause.message : "Unable to load imports."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Import history</h1><p className="text-sm leading-6 text-[var(--nx-muted)]">Your last 100 contact imports. If one stopped early, import the same file again; saved contacts are skipped.</p></div>
      <div className="flex gap-2"><button type="button" className="nx-workspace-button min-h-10" onClick={() => void load()}>Refresh</button><Link href="/contacts" className="nx-workspace-button min-h-10">Back to contacts</Link></div>
    </header>
    {error && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {!imports ? !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading imports…</p> : !imports.length ? <p className="nx-surface p-10 text-center text-sm text-[var(--nx-muted)]">No imports yet. Files you import from Contacts will be listed here.</p>
      : <div className="nx-surface overflow-x-auto" role="region" aria-label="Imports" tabIndex={0}><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="text-xs text-[var(--nx-muted)]"><tr>{["Import", "Status", "Added", "Already saved", "Invalid", "Not imported"].map((title) => <th key={title} scope="col" className="px-4 py-3 font-medium">{title}</th>)}</tr></thead>
        <tbody>{imports.map((item) => <tr key={item.id} className="border-t border-[var(--nx-border)] align-top">
          <th scope="row" className="max-w-xs break-words px-4 py-3 font-medium">{item.label}<span className="block text-xs font-normal text-[var(--nx-muted)]">{new Date(item.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}{item.by ? ` · ${item.by}` : ""}</span></th>
          <td className="max-w-xs px-4 py-3">{STATUS[item.status]}{item.error && <span className="block text-xs text-rose-700 dark:text-rose-300">{item.error}</span>}</td>
          {[item.created, item.skipped, item.invalid, item.left].map((value, index) => <td key={index} className="px-4 py-3 tabular-nums">{value.toLocaleString("en-IN")}</td>)}
        </tr>)}</tbody></table></div>}
  </div>;
}

export default function ContactImportsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (loading || !user) return <PortalLoading />;
  return <DashboardShell user={user} features={features} signOut={signOut}><Imports key={user.id} /></DashboardShell>;
}
