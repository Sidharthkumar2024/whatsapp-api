"use client";

// The customer's own on/off switches (ADR-131). Only features the platform
// allows are listed; what Meta does not offer to apps yet is marked as such.

import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Switch { key: string; enabled: boolean }
const GROUPS: Array<{ title: string; items: Array<[string, string, string]> }> = [
  { title: "Messaging and automation", items: [
    ["campaigns", "Broadcasts", "Send and schedule campaigns. While off, scheduled campaigns do not go out."],
    ["flows", "Chatbots and automation", "Flow builder, triggers and drip messages. While off, bots stop replying."],
    ["autopilot", "Campaign autopilot", "Suggested campaigns based on your results."],
    ["retentionEngine", "Win back customers", "Finds customers who stopped buying and follows up."],
    ["appointments", "Appointments", "Booking page, reminders and calendar."],
  ] },
  { title: "AI", items: [
    ["aiAssistant", "Ask Vani", "Ask by voice who to call and how the day is going."],
    ["aiAgents", "AI agents", "AI that answers customers in chat."],
    ["knowledgeBase", "Knowledge base", "Documents your AI agents answer from."],
    ["replySuggest", "Reply suggestions", "Ready replies for your team in the inbox."],
    ["aiStudio", "AI writing and images", "Messages, templates and campaign images."],
    ["smartSegment", "Smart segments", "Build a customer list by describing it."],
    ["sentiment", "Customer mood", "Marks unhappy customers in the inbox."],
  ] },
  { title: "Sales", items: [
    ["crm", "Leads and pipeline", "Leads, deals and follow-ups."],
    ["leadScoring", "Lead scoring", "Ranks leads by how likely they are to buy."],
    ["followUpRecommendations", "Follow-up suggestions", "Suggests the next step for each lead."],
    ["adsIntegration", "Ads", "Click-to-WhatsApp ads and lead forms."],
  ] },
  { title: "Connections", items: [
    ["integrations", "Integrations", "Shopify, WooCommerce, CRM and other apps. While off, orders and leads stop syncing."],
    ["webhooks", "Webhooks", "Send events to your own systems."],
    ["developerPortal", "API access", "API keys, Meta direct APIs and AI apps."],
  ] },
];
const SOON: Array<[string, string]> = [
  ["WhatsApp Status and Channels posts", "Meta has no way for apps to post here yet."],
  ["WhatsApp groups", "Meta offers this only to Official Business Accounts, with up to 8 people in a group."],
  ["AI that talks on WhatsApp calls", "Calls work today with your team. An AI voice is being prepared."],
];

export default function FeatureSettingsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [switches, setSwitches] = useState<Record<string, boolean> | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const apply = (rows: Switch[]) => setSwitches(Object.fromEntries(rows.map((row) => [row.key, row.enabled])));

  const load = useCallback(async () => {
    setError("");
    try { apply(await api.get<Switch[]>("/api/v1/feature-settings")); } catch (e) { setError(e instanceof ApiClientError ? e.message : "Your features could not be loaded."); }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  if (loading || !user) return <PortalLoading />;

  async function change(key: string, label: string, enabled: boolean) {
    if (saving) return;
    setSaving(key); setError(""); setNotice("");
    try {
      apply(await api.patch<Switch[]>("/api/v1/feature-settings", { feature: key, enabled }));
      setNotice(`${label} is ${enabled ? "on" : "off"} for your whole team. Menus update when a page is reloaded.`);
    } catch (e) { setError(e instanceof ApiClientError ? e.message : "The change was not saved. Try again."); } finally { setSaving(null); }
  }

  const row = "flex min-h-16 items-center justify-between gap-4 px-5 py-3";
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto max-w-3xl">
        <header className="mb-6"><h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Features</h1><p className="mt-1 text-sm text-[var(--nx-muted)]">Turn off what your team does not use. Nothing is deleted, and you can turn it back on any time.</p></header>
        {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-3 text-sm text-[var(--nx-danger-text)]">{error}{!switches && <button type="button" onClick={() => void load()} className="nx-workspace-button min-h-10 px-4">Try again</button>}</div>}
        <p role="status" className={notice ? "mb-4 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] p-3 text-sm text-[var(--nx-text)]" : "sr-only"}>{notice}</p>
        {!switches && !error && <p role="status" className="nx-surface p-6 text-sm text-[var(--nx-muted)]">Loading your features…</p>}
        {switches && GROUPS.map((group) => {
          const items = group.items.filter(([key]) => key in switches);
          return items.length > 0 && (
            <section key={group.title} aria-label={group.title} className="mb-8">
              <h2 className="mb-3 text-lg font-semibold text-[var(--nx-text)]">{group.title}</h2>
              <div className="nx-surface divide-y divide-[var(--nx-border)]">
                {items.map(([key, label, detail]) => (
                  <label key={key} className={`${row} cursor-pointer`}>
                    <span><span className="block text-sm font-medium text-[var(--nx-text)]">{label}</span><span id={`${key}-detail`} className="block text-sm text-[var(--nx-muted)]">{detail}</span></span>
                    <input type="checkbox" role="switch" aria-label={label} aria-describedby={`${key}-detail`} checked={switches[key]} disabled={saving !== null} onChange={(event) => void change(key, label, event.target.checked)} className="peer sr-only" />
                    <span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full bg-[var(--nx-border-strong)] transition-colors after:absolute after:start-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-[#126641] peer-checked:after:translate-x-5 rtl:peer-checked:after:-translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--nx-focus-ring)] ${saving === key ? "opacity-50" : ""}`} />
                  </label>
                ))}
              </div>
            </section>
          );
        })}
        <section aria-label="Coming soon" className="mb-8">
          <h2 className="mb-3 text-lg font-semibold text-[var(--nx-text)]">Coming soon</h2>
          <div className="nx-surface divide-y divide-[var(--nx-border)]">{SOON.map(([label, detail]) => <div key={label} className={row}><span><span className="block text-sm font-medium text-[var(--nx-text)]">{label}</span><span className="block text-sm text-[var(--nx-muted)]">{detail}</span></span><span className="shrink-0 rounded-md bg-[var(--nx-surface-raised)] px-2 py-1 text-xs font-medium text-[var(--nx-muted)]">Coming soon</span></div>)}</div>
        </section>
      </div>
    </DashboardShell>
  );
}
