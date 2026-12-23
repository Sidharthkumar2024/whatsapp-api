"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "../lib/api";
import { useScopedUiSession } from "../hooks/useScopedUiSession";
import { refreshCustomerToolPresentation } from "../hooks/useCustomerToolPresentation";
import {
  CUSTOMER_TOOL_KEYS, CUSTOMER_TOOL_POLICY_SLUG, DEFAULT_CUSTOMER_TOOL_POLICY,
  customerToolPolicyData, parseCustomerToolPolicy, type CustomerToolKey, type CustomerToolPolicy,
} from "../lib/customerToolPresentation";

type RecordRow = { id: string; type: string; slug: string; locale: string; status: string; updatedAt: string; data: unknown };
const labels: Record<CustomerToolKey, string> = {
  adsPlanner: "Ads planner", googleAds: "Google Ads", reviewRequests: "Ask for Reviews", socialPublishing: "Social publishing",
};
const endpoint = "/api/v1/admin/cms?type=PAGE&locale=en";

function findPolicy(rows: RecordRow[]) {
  const matches = rows.filter(row => row.type === "PAGE" && row.slug === CUSTOMER_TOOL_POLICY_SLUG && row.locale === "en");
  if (matches.length > 1) throw new Error("More than one menu configuration was returned. Reload before editing.");
  const record = matches[0] ?? null;
  if (record && (typeof record.id !== "string" || !record.id || typeof record.updatedAt !== "string" ||
    !["DRAFT", "PUBLISHED", "ARCHIVED"].includes(record.status))) throw new Error("The menu configuration could not be verified.");
  const policy = record ? parseCustomerToolPolicy(record.data) : DEFAULT_CUSTOMER_TOOL_POLICY;
  if (!policy) throw new Error("The saved menu configuration contains unsupported values. It cannot be overwritten here.");
  return { record, policy };
}

export function CustomerToolAvailabilityEditor({ canWrite }: { canWrite: boolean }) {
  const { isCurrent, invalidated } = useScopedUiSession();
  const [record, setRecord] = useState<RecordRow | null>(null);
  const [draft, setDraft] = useState<CustomerToolPolicy>(DEFAULT_CUSTOMER_TOOL_POLICY);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const readVersion = useRef(0);
  const writeInFlight = useRef(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const version = ++readVersion.current;
    setReady(false);
    try {
      const result = findPolicy(await api.get<RecordRow[]>(endpoint, { cache: "no-store", signal }));
      if (!isCurrent() || signal?.aborted || version !== readVersion.current) return;
      setRecord(result.record); setDraft(result.policy); setError(null); setReady(true);
    } catch (err) {
      if (isCurrent() && !signal?.aborted && version === readVersion.current) {
        setError(err instanceof Error ? err.message : "Menu availability could not be loaded.");
      }
    }
  }, [isCurrent]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function save() {
    if (!canWrite || !ready || invalidated || writeInFlight.current || !isCurrent()) return;
    writeInFlight.current = true; setSaving(true); setError(null); setNotice(null);
    try {
      // Detect an already-changed document before writing. The existing CMS API remains authoritative.
      const latest = findPolicy(await api.get<RecordRow[]>(endpoint, { cache: "no-store" }));
      if (!isCurrent()) return;
      if (latest.record?.id !== record?.id || latest.record?.updatedAt !== record?.updatedAt) {
        setReady(false);
        throw new Error("Menu settings changed in another session. Reload them before saving.");
      }
      const data = customerToolPolicyData(draft);
      if (record) await api.patch(`/api/v1/admin/cms/${encodeURIComponent(record.id)}`, { data, status: "PUBLISHED" });
      else await api.post("/api/v1/admin/cms", {
        type: "PAGE", slug: CUSTOMER_TOOL_POLICY_SLUG, locale: "en", title: "Customer menu availability",
        data, status: "PUBLISHED",
      });
      if (!isCurrent()) return;
      const saved = findPolicy(await api.get<RecordRow[]>(endpoint, { cache: "no-store" }));
      if (!isCurrent()) return;
      if (!saved.record || saved.record.status !== "PUBLISHED" ||
        CUSTOMER_TOOL_KEYS.some(key => saved.policy[key] !== draft[key])) {
        setReady(false);
        throw new Error("The saved menu settings could not be confirmed. Reload before trying again.");
      }
      setRecord(saved.record); setDraft(saved.policy);
      const publicResult = await refreshCustomerToolPresentation(true);
      if (!isCurrent()) return;
      setNotice(publicResult.status === "ready" && CUSTOMER_TOOL_KEYS.every(key => publicResult.policy[key] === saved.policy[key])
        ? "Menu availability saved. Other open workspaces refresh when focused or navigated."
        : "Settings saved, but the customer view could not be refreshed. Reload to check availability.");
    } catch (err) {
      if (isCurrent()) setError(err instanceof ApiClientError || err instanceof Error ? err.message : "Menu availability could not be saved.");
    } finally {
      if (isCurrent()) { writeInFlight.current = false; setSaving(false); }
    }
  }

  return <section aria-labelledby="customer-menu-availability-heading" className="nx-surface mb-6 space-y-4 p-4 sm:p-5">
    <div><h2 id="customer-menu-availability-heading" className="text-lg font-semibold">Customer menu availability</h2>
      <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">Choose which tools appear in customer and branded workspaces. These controls do not change account permissions, provider approval, existing records or background work. WhatsApp and independent YouTube tools remain available through their existing access checks.</p></div>
    {invalidated ? <p role="status">The browser account changed. Reopen this page to continue.</p> : <>
      {!record && ready && <p className="text-sm text-[var(--nx-muted)]">All four entries are hidden until settings are saved.</p>}
      {record && record.status !== "PUBLISHED" && <p role="status" className="text-sm text-[var(--nx-muted)]">The saved settings are unpublished. Customers currently use the hidden defaults; save to apply your choices.</p>}
      <fieldset disabled={!canWrite || !ready || saving} className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Show customer tool entries</legend>
        {CUSTOMER_TOOL_KEYS.map(key => <label key={key} className="flex min-h-12 items-center gap-3 rounded-xl border border-[var(--nx-border)] p-3 text-sm font-medium">
          <input type="checkbox" checked={draft[key]} onChange={event => { const checked = event.target.checked; setDraft(value => ({ ...value, [key]: checked })); }} />{labels[key]}
        </label>)}
      </fieldset>
      {!canWrite && <p role="status" className="text-sm text-[var(--nx-muted)]">Changes require Owner or Operations access.</p>}
      {error && <p role="alert" className="nx-action-danger text-sm">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void save()} disabled={!canWrite || !ready || saving} className="nx-workspace-button nx-workspace-button-primary min-h-11">{saving ? "Saving…" : "Save menu availability"}</button>
        <button type="button" onClick={() => void load()} disabled={saving} className="nx-workspace-button min-h-11">{ready ? "Reload settings" : "Retry settings"}</button></div>
    </>}
  </section>;
}
