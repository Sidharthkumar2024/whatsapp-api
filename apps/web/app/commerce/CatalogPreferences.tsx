"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../src/lib/api";

type NumberOption = { id: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean; status: string };
type Preferences = { catalogVisible: boolean; cartEnabled: boolean };
const numberConnectionError = "Select a connected WhatsApp number.";

export function CatalogPreferences() {
  const [numbers, setNumbers] = useState<NumberOption[] | null>(null);
  const [selected, setSelected] = useState("");
  const [saved, setSaved] = useState<Preferences | null>(null);
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (numbers !== null) return;
    const controller = new AbortController();
    void api.get<NumberOption[]>("/api/v1/whatsapp/numbers", { signal: controller.signal }).then((rows) => {
      if (controller.signal.aborted) return;
      const available = rows.filter(({ status }) => status === "ACTIVE");
      setNumbers(available);
      setSelected(available.find(({ isPrimary }) => isPrimary)?.id ?? available[0]?.id ?? "");
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load WhatsApp numbers.");
    });
    return () => controller.abort();
  }, [attempt, numbers]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    void api.get<Preferences>(`/api/v1/commerce/numbers/${encodeURIComponent(selected)}/preferences`, { signal: controller.signal }).then((settings) => {
      if (controller.signal.aborted) return;
      setSaved(settings);
      setDraft(settings);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load commerce settings.");
    });
    return () => controller.abort();
  }, [attempt, selected]);

  const dirty = draft && saved && (draft.catalogVisible !== saved.catalogVisible || draft.cartEnabled !== saved.cartEnabled);

  function reset() {
    setSaved(null);
    setDraft(null);
    setError("");
    setNotice("");
  }

  async function save() {
    if (!dirty || !draft || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await api.patch<Preferences>(`/api/v1/commerce/numbers/${encodeURIComponent(selected)}/preferences`, draft);
      setSaved(result);
      setDraft(result);
      if (result.catalogVisible === draft.catalogVisible && result.cartEnabled === draft.cartEnabled) {
        setNotice("Commerce settings confirmed by Meta.");
      } else {
        setError("Meta returned different settings. Review the current values before trying again.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save commerce settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="catalog-preferences-heading" className="mb-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="catalog-preferences-heading" className="font-semibold text-[var(--nx-text)]">WhatsApp catalog settings</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose what customers can see and do on a connected number.</p>
        </div>
        {numbers && numbers.length > 0 && <label className="grid w-full gap-2 text-sm font-semibold text-[var(--nx-text)] sm:w-auto">
          WhatsApp number
          <select className="nx-workspace-field nx-workspace-select min-h-12 w-full sm:min-w-64" value={selected} disabled={saving} onChange={(event) => {
            reset();
            setSelected(event.target.value);
          }}>
            {numbers.map(({ id, label, displayPhoneNumber }) => <option value={id} key={id}>{[label, displayPhoneNumber].filter(Boolean).join(" · ") || "WhatsApp number"}</option>)}
          </select>
        </label>}
      </div>
      {numbers?.length === 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-[var(--nx-muted)]">Connect a WhatsApp number to manage profile and cart settings.</p>
          <Link href="/whatsapp-settings" className="nx-workspace-button min-h-10">Connect a WhatsApp number</Link>
        </div>
      )}
      {!draft && !error && (selected || numbers === null) && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading commerce settings…</p>}
      {draft && <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {([
          ["catalogVisible", "Show the catalog on your WhatsApp profile"],
          ["cartEnabled", "Let customers add to cart and send orders"],
        ] as const).map(([key, label]) => <label key={key} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-[var(--nx-border)] p-3 text-sm text-[var(--nx-text)] has-[:disabled]:cursor-not-allowed">
          <input type="checkbox" role="switch" checked={draft[key]} disabled={saving} className="peer sr-only" onChange={(event) => {
            setNotice("");
            setDraft({ ...draft, [key]: event.target.checked });
          }} />
          <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-60" />
          {label}
        </label>)}
      </div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {draft && <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save commerce settings"}</button>}
        {error && (
          <>
            {error === numberConnectionError ? (
              <Link href="/whatsapp-settings" className="nx-workspace-button nx-workspace-button-primary min-h-10">
                Select a connected WhatsApp number
              </Link>
            ) : (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
            )}
            <button type="button" className="nx-workspace-button min-h-10" onClick={() => { reset(); setAttempt((value) => value + 1); }}>
              Reload from Meta
            </button>
          </>
        )}
        {notice && <p role="status" className="text-sm text-[var(--ag-green-strong)]">{notice}</p>}
      </div>
    </section>
  );
}
