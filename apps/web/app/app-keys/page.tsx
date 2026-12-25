"use client";

import Link from "next/link";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Check, ChevronDown, Copy, ExternalLink, ShieldCheck } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { IntegrationLogo } from "../../src/components/IntegrationLogo";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canRevealPlatformSecrets } from "../../src/lib/platformNavigation";

const ROUTE = "/api/v1/admin/app-keys";
const GROUPS = ["Integrations", "Ads and social", "Payments", "Calls and voice"] as const;
const LOGOS: Record<string, string> = {
  google: "GOOGLE_SHEETS", shopify: "SHOPIFY", hubspot: "HUBSPOT", zoho: "ZOHO_CRM", slack: "SLACK", calendly: "CALENDLY",
  pipedrive: "PIPEDRIVE", salesforce: "SALESFORCE", "google-ads": "GOOGLE_ADS", razorpay: "RAZORPAY", stripe: "STRIPE",
};
// Keys that already have their own page.
const ELSEWHERE = [
  { href: "/platform-settings", label: "WhatsApp and Meta app" },
  { href: "/ai-providers", label: "AI providers" },
  { href: "/payments", label: "SwiftUPI payments" },
  { href: "/smtp-config", label: "Email delivery" },
  { href: "/google-login-config", label: "Google sign-in" },
  { href: "/storage-config", label: "Media storage" },
];

type Field = { name: string; label: string; secret: boolean; optional?: boolean; placeholder?: string; hint?: string; saved: boolean; last4: string | null; value: string | null };
type App = {
  id: string; label: string; group: (typeof GROUPS)[number]; unlocks: string; consoleUrl: string; callbackLabel?: string;
  source: "panel" | "server" | "none"; callbackUrls: string[]; fields: Field[];
};

const message = (error: unknown, fallback: string) => error instanceof ApiClientError ? error.message : fallback;
const input = "nx-workspace-field mt-1 min-h-11 w-full px-3 text-sm";
const button = "nx-workspace-button inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60";

export default function AppKeysPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [apps, setApps] = useState<App[] | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const isOwner = canRevealPlatformSecrets(user?.platformRole);

  useEffect(() => {
    if (!user || !isOwner) return;
    const abort = new AbortController();
    setError("");
    api.get<App[]>(ROUTE, { signal: abort.signal })
      .then(data => { if (!abort.signal.aborted) setApps(data); })
      .catch(err => { if (!abort.signal.aborted) setError(message(err, "Could not load the keys.")); });
    return () => abort.abort();
  }, [user, isOwner, revision]);

  if (loading || !user) return <PortalLoading />;
  const ready = apps?.filter(app => app.source !== "none").length ?? 0;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="space-y-6 text-[var(--nx-text)]">
        <header>
          <h1 className="text-2xl font-semibold">App keys</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Add the keys from your developer accounts here. Once a service has its keys, your customers connect it with one click.</p>
        </header>

        {!isOwner ? <p className="nx-surface p-4 text-sm">Only the platform owner can manage app keys.</p> : <>
          <div className="nx-surface flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
            <p className="flex items-center gap-2 text-sm"><ShieldCheck size={18} aria-hidden="true" className="shrink-0 text-[var(--ag-green-strong)]" />Keys are stored encrypted. A saved secret is never shown again.</p>
            {apps && <p className="text-sm font-semibold sm:ml-auto">{ready} of {apps.length} set up</p>}
          </div>

          {error && <div role="alert" className="nx-surface flex flex-wrap items-center gap-3 p-4 text-sm"><span>{error}</span><button type="button" className={button} onClick={() => setRevision(value => value + 1)}>Try again</button></div>}
          {!apps && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading keys…</p>}

          {apps && GROUPS.map(group => {
            const members = apps.filter(app => app.group === group);
            if (!members.length) return null;
            return <section key={group} aria-labelledby={`group-${group}`}>
              <h2 id={`group-${group}`} className="mb-3 text-base font-semibold">{group}</h2>
              <ul className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
                {members.map(app => <li key={app.id} className="min-w-0"><AppCard app={app} onSaved={setApps} /></li>)}
              </ul>
            </section>;
          })}

          <section aria-labelledby="keys-elsewhere">
            <h2 id="keys-elsewhere" className="text-base font-semibold">Keys with their own page</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {ELSEWHERE.map(item => <Link key={item.href} href={item.href} className={button}>{item.label}</Link>)}
            </div>
          </section>
        </>}
      </div>
    </DashboardShell>
  );
}

function AppCard({ app, onSaved }: { app: App; onSaved: (apps: App[]) => void }) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = app.source === "panel" ? "Ready" : app.source === "server" ? "Set on server" : "Not set up";
  const changed = app.fields.some(field => (draft[field.name] ?? "").trim() !== (field.secret ? "" : field.value ?? "") && draft[field.name] !== undefined);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !changed) return;
    setBusy(true); setError("");
    try {
      onSaved(await api.put<App[]>(`${ROUTE}/${app.id}`, { values: draft }));
      setDraft({});
    } catch (err) { setError(message(err, "Could not save these keys.")); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (busy || !window.confirm(`Remove the ${app.label} keys? Customers will not be able to connect ${app.label}, and existing connections can stop working.`)) return;
    setBusy(true); setError("");
    try { onSaved(await api.delete<App[]>(`${ROUTE}/${app.id}`)); setDraft({}); }
    catch (err) { setError(message(err, "Could not remove these keys.")); }
    finally { setBusy(false); }
  }

  return (
    <article className="nx-surface min-w-0" aria-label={app.label}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(value => !value)} className="flex min-h-16 w-full items-center gap-3 p-4 text-left">
          <IntegrationLogo name={LOGOS[app.id] ?? app.id} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{app.label}</span>
            <span className="block text-sm font-normal text-[var(--nx-muted)]">{app.unlocks}</span>
          </span>
          <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold ${app.source === "none" ? "text-[var(--nx-muted)]" : "text-[var(--ag-green-strong)]"}`}>
            {app.source !== "none" && <Check size={14} aria-hidden="true" />}{status}
          </span>
          <ChevronDown size={18} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      </h3>
      {open && <div id={panel} className="space-y-4 border-t border-[var(--nx-border)] p-4">
        <a href={app.consoleUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[var(--ag-green-strong)] underline underline-offset-4">Open the {app.label} developer page <ExternalLink size={14} aria-hidden="true" /></a>
        {app.callbackUrls.map(url => <CopyRow key={url} label={app.callbackLabel ?? "Redirect address"} value={url} />)}
        {app.source === "server" && <p className="text-sm text-[var(--nx-muted)]">These keys come from the server settings. Keys you save here are used instead.</p>}
        <form onSubmit={save} className="space-y-4" autoComplete="off">
          {app.fields.map(field => <label key={field.name} className="block text-sm font-medium">
            {field.label}{field.optional && <span className="font-normal text-[var(--nx-muted)]"> (optional)</span>}
            <input
              type={field.secret ? "password" : "text"} autoComplete={field.secret ? "new-password" : "off"} spellCheck={false} maxLength={2000}
              value={draft[field.name] ?? (field.secret ? "" : field.value ?? "")} disabled={busy}
              placeholder={field.secret && field.saved ? `Saved${field.last4 ? ` · ends in ${field.last4}` : ""}` : field.placeholder}
              onChange={event => { setDraft(current => ({ ...current, [field.name]: event.target.value })); setError(""); }}
              className={input}
            />
            {field.secret && field.saved ? <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Leave blank to keep the saved one.</span>
              : field.hint && <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">{field.hint}</span>}
          </label>)}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-200">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !changed} className={`${button} nx-workspace-button-primary`}>{busy ? "Saving…" : "Save keys"}</button>
            {app.source === "panel" && <button type="button" disabled={busy} onClick={() => void remove()} className={button}>Remove keys</button>}
          </div>
        </form>
      </div>}
    </article>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setCopied(false); }
  }
  return <div>
    <p className="text-sm font-medium">{label}</p>
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 rounded-lg border border-[var(--nx-border)] px-3 py-2 text-xs [overflow-wrap:anywhere]">{value}</code>
      <button type="button" onClick={() => void copy()} aria-label={`Copy ${label.toLowerCase()}`} className={button}><Copy size={16} aria-hidden="true" />{copied ? "Copied" : "Copy"}</button>
    </div>
    <p className="mt-1 text-xs text-[var(--nx-muted)]">Paste this in the developer account first.</p>
  </div>;
}
