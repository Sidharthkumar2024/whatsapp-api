"use client";

import Link from "next/link";
import { PortalLoading } from "../../src/components/PortalLoading";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { whatsappAdsError, whatsappAdsRequest, type WhatsAppAdsOptions } from "../../src/lib/whatsappAds";
import { WhatsAppAdSetupPanel } from "./WhatsAppAdSetupPanel";
import { WhatsAppAdResultsPanel } from "./WhatsAppAdResultsPanel";
import { WhatsAppAdFollowUpUnavailable } from "./WhatsAppAdFollowUpUnavailable";

const tabs = [{ key: "guide", label: "How it works" }, { key: "setup", label: "Setup" }, { key: "results", label: "Ad results" }, { key: "follow-up", label: "Lead follow-up" }] as const;
type Tab = typeof tabs[number]["key"];

export default function WhatsAppAdsPage() {
  const { user, access, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (loading || !user) return <PortalLoading />;
  const canView = [Permissions.META_ADS_VIEW, Permissions.CONVERSATION_READ].every(permission => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission)));
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <header className="mb-6"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">WhatsApp ads</h1><p className="mt-1 text-sm text-[var(--nx-muted)]">Prepare your WhatsApp handoff, then review the conversations recorded from ads.</p></header>
    {canView && features?.adsIntegration !== false ? <WhatsAppAdsWorkspace key={`${user.tenantId}:${user.id}`} /> : <p className="nx-surface p-5 text-sm text-[var(--nx-muted)]">WhatsApp ad tools are unavailable for this account or role.</p>}
  </DashboardShell>;
}

function WhatsAppAdsWorkspace() {
  const [session] = useState(captureBrowserSession);
  const [options, setOptions] = useState<WhatsAppAdsOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accountChanged, setAccountChanged] = useState(false);
  const [active, setActive] = useState<Tab>("guide");
  const [selectedNumberId, setSelectedNumberId] = useState("");
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const load = useCallback(async () => {
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null);
    try {
      const data = await whatsappAdsRequest<WhatsAppAdsOptions>("get", "/options", session, undefined, controller.signal);
      if (!controller.signal.aborted && mounted.current && browserSessionIsCurrent(session)) setOptions(data);
    } catch (cause) {
      if (!controller.signal.aborted && mounted.current && browserSessionIsCurrent(session)) {
        setError(whatsappAdsError(cause, "WhatsApp ad options could not load."));
        if (cause instanceof ApiClientError && [401, 403].includes(cause.status)) setOptions(null);
      }
    } finally { if (mounted.current && request.current === controller && browserSessionIsCurrent(session)) setLoading(false); }
  }, [session]);
  useEffect(() => {
    mounted.current = true;
    const readHash = () => { const hash = window.location.hash.slice(1); if (tabs.some(tab => tab.key === hash)) setActive(hash as Tab); };
    const check = () => { if (!browserSessionIsCurrent(session)) { request.current?.abort(); setOptions(null); setAccountChanged(true); } };
    readHash(); void load(); window.addEventListener("hashchange", readHash); window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, check); window.addEventListener("storage", check);
    return () => { mounted.current = false; request.current?.abort(); window.removeEventListener("hashchange", readHash); window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, check); window.removeEventListener("storage", check); };
  }, [load, session]);
  function changeTab(index: number, event: KeyboardEvent<HTMLButtonElement>) {
    let next: number | undefined;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    if (next !== undefined) { event.preventDefault(); setActive(tabs[next].key); tabButtons.current[next]?.focus(); }
  }
  if (accountChanged) return <p role="alert" className="nx-status-danger rounded-xl border p-4 text-sm">The browser account changed. Reopen WhatsApp ads before continuing.</p>;
  return <div className="min-w-0 space-y-5">
    <div role="tablist" aria-label="WhatsApp ad tools" className="nx-workspace-tabs flex flex-wrap gap-1 rounded-xl p-1">{tabs.map((tab, index) => <button key={tab.key} ref={node => { tabButtons.current[index] = node; }} id={`wa-ads-tab-${tab.key}`} type="button" role="tab" aria-controls={`wa-ads-panel-${tab.key}`} aria-selected={active === tab.key} tabIndex={active === tab.key ? 0 : -1} onClick={() => setActive(tab.key)} onKeyDown={event => changeTab(index, event)} className={`nx-workspace-tab min-h-11 rounded-lg px-4 py-2 text-sm font-semibold ${active === tab.key ? "nx-workspace-tab-active" : ""}`}>{tab.label}</button>)}</div>
    {error && <p role="alert" className="nx-status-danger rounded-xl border p-4 text-sm">{error}</p>}
    {loading && !options && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading WhatsApp ad tools…</p>}
    {!options && !loading && <button type="button" className="nx-workspace-button min-h-10 rounded-xl border px-4 py-2 text-sm" onClick={() => void load()}>Retry ad options</button>}
    <div id="wa-ads-panel-guide" role="tabpanel" aria-labelledby="wa-ads-tab-guide" hidden={active !== "guide"} className="nx-surface space-y-4 p-5">
      <h2 className="text-lg font-semibold">From an ad to a WhatsApp conversation</h2>
      <ol className="list-decimal space-y-3 pl-5 text-sm text-[var(--nx-muted)]"><li>Choose an available WhatsApp number and write the message customers will see when they open WhatsApp.</li><li>Copy the message and open Meta Ads Manager to build and review your ad. Your advertising budget and payment stay with Meta.</li><li>A customer opens the ad and chooses whether to send the message. The conversation appears in your shared Inbox.</li><li>Review the first attribution saved on those conversations in Ad results. Existing chatbots and reminders keep their own settings.</li></ol>
      <p className="text-sm text-[var(--nx-muted)]">Prepare the setup with your connected WhatsApp number. Saving it keeps the message for later; publication and review happen in Meta Ads Manager. These manual setup and results tools do not require AI.</p><p className="text-sm text-[var(--nx-muted)]">Meta Ads connects your advertising account for campaign reporting. This WhatsApp Ads workspace prepares the opening message and reports saved WhatsApp conversation attribution; it does not create a paid ad.</p>
      <div className="flex flex-wrap gap-3"><button type="button" onClick={() => setActive("setup")} className="nx-workspace-button-primary min-h-10 rounded-xl border px-4 py-2 text-sm font-semibold">Prepare ad setup</button><Link href="/inbox" className="nx-workspace-button inline-flex min-h-10 items-center rounded-xl border px-4 py-2 text-sm">Open shared Inbox</Link></div>
    </div>
    <div id="wa-ads-panel-setup" role="tabpanel" aria-labelledby="wa-ads-tab-setup" hidden={active !== "setup"}>{options && <WhatsAppAdSetupPanel options={options} session={session} refreshOptions={() => void load()} onNumberChange={setSelectedNumberId} />}</div>
    <div id="wa-ads-panel-results" role="tabpanel" aria-labelledby="wa-ads-tab-results" hidden={active !== "results"}>{options && <WhatsAppAdResultsPanel options={options} session={session} active={active === "results"} />}</div>
    <div id="wa-ads-panel-follow-up" role="tabpanel" aria-labelledby="wa-ads-tab-follow-up" hidden={active !== "follow-up"} data-selected-number={selectedNumberId || undefined}><WhatsAppAdFollowUpUnavailable /></div>
  </div>;
}
