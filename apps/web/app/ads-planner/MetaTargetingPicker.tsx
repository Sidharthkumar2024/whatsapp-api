"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

const kinds = { INTEREST: "Interest", LOCATION: "Location", DEMOGRAPHIC: "Demographic" } as const;
type Kind = keyof typeof kinds;
export type MetaTarget = { id: string; name: string; kind: Kind; countryCode?: string; category?: string };
type Results = { choices: MetaTarget[]; accountId: string; truncated?: boolean };

export function MetaTargetingPicker({
  locationsOnly, chosen, accountId, onChange,
}: {
  locationsOnly: boolean;
  chosen: MetaTarget[];
  accountId?: string;
  onChange: (options: MetaTarget[], accountId?: string) => void;
}) {
  const [kind, setKind] = useState<Kind>(locationsOnly ? "LOCATION" : "INTEREST");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Results | null>(null);
  const [option, selectOption] = useState("");
  const [error, setError] = useState("");
  const [connect, showConnect] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    selectOption("");
    setError("");
    showConnect(false);
  }

  async function search() {
    if (query.trim().length < 2) return;
    reset();
    const controller = new AbortController();
    const session = captureBrowserSession();
    request.current = controller;
    setBusy(true);
    try {
      const params = new URLSearchParams({ kind, q: query.trim() });
      const response = await api.get<Results>(`/api/v1/meta-ads/targeting-search?${params}`, { signal: controller.signal, cache: "no-store" });
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setResult(response);
    } catch (error) {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
        setError(error instanceof ApiClientError ? error.message : "Meta targeting search could not load.");
        showConnect(error instanceof ApiClientError && [400, 401, 403, 404].includes(error.status));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function add() {
    const selected = result?.choices.find(candidate => candidate.id === option);
    if (!selected || !result || chosen.length >= 12) return;
    if (accountId && chosen.length && result.accountId !== accountId) {
      setError("The connected Meta account changed. Remove the old options before adding results from this account.");
      return;
    }
    setError("");
    if (!chosen.some(entry => entry.kind === selected.kind && entry.id === selected.id)) {
      onChange([...chosen, selected], result.accountId);
      selectOption("");
    }
  }

  const field = "nx-workspace-field min-h-10 w-full";
  const button = "nx-workspace-button min-h-10 px-3";
  return <section className="space-y-3 rounded-xl border border-[var(--nx-border)] p-4" aria-label="Meta targeting search">
    <h3 className="font-semibold">Find targeting options on Meta</h3>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
      {!locationsOnly && <label className="grid gap-1 text-sm">Targeting category
        <select className={field} value={kind} onChange={event => { reset(); setKind(event.target.value as Kind); }}>
          {Object.entries(kinds).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      </label>}
      <label className="grid gap-1 text-sm">Search Meta
        <input type="search" className={field} maxLength={80} value={query} onChange={event => { reset(); setQuery(event.target.value); }}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} />
      </label>
      <button type="button" className={button} onClick={() => void search()} disabled={busy || query.trim().length < 2}>
        {busy ? "Searching Meta…" : "Search"}
      </button>
    </div>
    {error && <div role="alert" className="nx-status-danger space-y-2 rounded-xl border p-3 text-sm">
      <p>{error}</p>{connect && <Link href="/meta-ads" target="_blank" rel="noopener noreferrer" className={button}>Open Meta Ads connection</Link>}
    </div>}
    {result && (result.choices.length ? (
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="grid gap-1 text-sm">Meta search results
          <select className={field} value={option} onChange={event => selectOption(event.target.value)}>
            <option value="">Select a result</option>
            {result.choices.map(entry => <option key={entry.id} value={entry.id}>
              {entry.name}{entry.countryCode ? ` · ${entry.countryCode}` : ""}{entry.category ? ` · ${entry.category}` : ""}
            </option>)}
          </select>
        </label>
        <button type="button" className={button} onClick={add} disabled={!option || chosen.length >= 12}>Add option</button>
      </div>
    ) : <p role="status" className="text-sm text-[var(--nx-muted)]">Meta returned no matches in this search.</p>)}
    {result?.truncated && <p role="status" className="text-sm text-[var(--nx-muted)]">Results are limited. Refine the search to find a specific option.</p>}
    {chosen.length > 0 && <ul aria-label="Selected Meta options" className="space-y-2">
      {chosen.map(entry => <li key={`${entry.kind}:${entry.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--nx-border)] px-3 py-2">
        <span className="text-sm">{entry.name} <span className="text-[var(--nx-muted)]">· {kinds[entry.kind]}</span></span>
        <button type="button" className={button} aria-label={`Remove ${entry.name}`} onClick={() => {
          const next = chosen.filter(item => item.kind !== entry.kind || item.id !== entry.id);
          onChange(next, next.length ? accountId : undefined);
        }}>Remove</button>
      </li>)}
    </ul>}
  </section>;
}
