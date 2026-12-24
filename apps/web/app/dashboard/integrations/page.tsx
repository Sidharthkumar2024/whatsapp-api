"use client";

// Tenant-scoped connector control plane: OAuth/manual connection, explicit
// import/export capabilities, signed inbound webhook setup and sync evidence.

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, Link2, Webhook } from "lucide-react";
import { Permissions, RolePermissions, type CommerceStarter, type CommerceStarterProvider, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { resolveApiBase } from "../../../src/lib/apiBase";
import { CommerceStarterPack } from "./CommerceStarterPack";
import { ShiprocketShipmentBindings } from "./ShiprocketShipmentBindings";
import { ConnectionEvents } from "./ConnectionEvents";
import { ChairManagePacks } from "./ChairManagePacks";

const apiBase = resolveApiBase();

interface Connector {
  provider: string;
  name: string;
  category: string;
  authType: "apikey" | "oauth" | "webhook";
  description: string;
  supportedDirections: Array<"IMPORT" | "EXPORT">;
  codeComplete: boolean;
}

interface Integration {
  id: string;
  provider: string;
  label: string;
  config: Record<string, unknown> | null;
  hasCredential: boolean;
  externalAccountLabel: string | null;
  status: "CONNECTED" | "DISABLED" | "ERROR";
  lastSyncedAt: string | null;
  error: string | null;
  authMethod: string;
  syncMode: string;
  tokenExpiresAt: string | null;
  lastAuthenticatedAt: string | null;
  nextSyncAt: string | null;
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
}

interface SyncRun {
  id: string;
  direction: "IMPORT" | "EXPORT";
  status: "RUNNING" | "SUCCEEDED" | "PARTIAL" | "FAILED";
  summary: Record<string, unknown> | null;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

const CATEGORY_LABELS: Record<string, string> = {
  ecommerce: "E-commerce",
  productivity: "Productivity",
  automation: "Automation",
  payments: "Payments",
  crm: "CRM",
  custom: "Custom",
};

const CATEGORY_ORDER = ["ecommerce", "crm", "productivity", "automation", "payments", "custom"];
const STARTER_PROVIDERS: Partial<Record<string, CommerceStarterProvider>> = {
  SHOPIFY: "shopify",
  WOOCOMMERCE: "woocommerce",
  SHIPROCKET: "shiprocket",
};
const COMMERCE_EVENTS: Partial<Record<string, { heading: string; labels: string[] }>> = {
  SHOPIFY: { heading: "Chatbot triggers", labels: ["Order created", "Order paid", "Order fulfilled", "Order cancelled", "Payment failed", "Cash on delivery"] },
  WOOCOMMERCE: { heading: "Chatbot triggers", labels: ["Order created", "Order completed", "Order cancelled", "Cash on delivery"] },
  SHIPROCKET: { heading: "Incoming tracking", labels: ["Shipment status", "Courier", "AWB", "Estimated delivery"] },
};
const STORE_SETUP_STEPS: Partial<Record<string, string[]>> = {
  SHOPIFY: [
    "Connect your store using its myshopify.com domain and approve access in Shopify.",
    "Order and checkout updates are turned on for you. The Shopify hub shows their status.",
    "Open Automation, choose a chatbot, and set the matching Shopify trigger.",
  ],
  WOOCOMMERCE: [
    "Enter your store's web address and approve access in WordPress. Order updates are turned on for you.",
    "Open Automation, choose a chatbot, and select a WooCommerce or cash on delivery trigger.",
  ],
  CALENDLY: [
    "Approve access in Calendly. Booking updates are turned on for you.",
    "Ask for a phone number on your booking form, so there is a number to message.",
    "Choose a chatbot and select the Calendly booking or cancellation trigger.",
  ],
};
const CONNECTOR_BRANDS: Record<string, { src: string; width: number; height: number }> = {
  SHOPIFY: { src: "/integrations/shopify.svg", width: 24, height: 27 },
  WOOCOMMERCE: { src: "/integrations/woocommerce.png", width: 68, height: 18 },
  SHIPROCKET: { src: "/integrations/shiprocket.png", width: 27, height: 27 },
  HUBSPOT: { src: "/integrations/hubspot.svg", width: 24, height: 24 },
  ZOHO_CRM: { src: "/integrations/zoho.svg", width: 55, height: 24 },
  GOOGLE_SHEETS: { src: "/integrations/google-sheets.svg", width: 24, height: 24 },
  GOOGLE_CALENDAR: { src: "/integrations/google-calendar.svg", width: 24, height: 24 },
  ZAPIER: { src: "/integrations/zapier.svg", width: 24, height: 24 },
  MAKE: { src: "/integrations/make.svg", width: 24, height: 24 },
  N8N: { src: "/integrations/n8n.svg", width: 24, height: 24 },
  RAZORPAY: { src: "/integrations/razorpay.svg", width: 24, height: 24 },
};
const COMMERCE_SETUP: Record<string, { detail: string; href: string; label: string }> = {
  SHOPIFY: { detail: "Abandoned checkout reminders recheck the checkout in Shopify before sending.", href: "/auto-reminders?recipe=abandoned-cart", label: "Set up checkout reminders" },
  SHIPROCKET: { detail: "Register the inbound webhook in Shiprocket to receive shipment tracking updates.", href: "https://apidocs.shiprocket.in/", label: "Shiprocket webhook setup" },
};

// A connector-specific non-secret config field the connect form collects,
// keyed to match exactly what the backend service reads (see
// googleSheetsSync.service.ts `config.csvUrl`, crmSync.service.ts
// `config.apiDomain`).
const CONFIG_FIELD: Record<
  string,
  { key: string; label: string; placeholder: string; required: boolean } | undefined
> = {
  GOOGLE_SHEETS: {
    key: "spreadsheetId",
    label: "Spreadsheet ID",
    placeholder: "1AbC… from the Google Sheets URL",
    required: true,
  },
  GOOGLE_CALENDAR: {
    key: "calendarId",
    label: "Calendar ID",
    placeholder: "you@yourcompany.com",
    required: false,
  },
  SHOPIFY: {
    key: "shopDomain",
    label: "Shopify store domain",
    placeholder: "mystore.myshopify.com",
    required: true,
  },
  WOOCOMMERCE: { key: "shopDomain", label: "Store web address", placeholder: "https://mystore.com", required: true },
  SHIPROCKET: {
    key: "channelName",
    label: "Shiprocket channel name (optional)",
    placeholder: "Primary Shiprocket account",
    required: false,
  },
  MAKE: {
    key: "webhookUrl",
    label: "Make webhook URL",
    placeholder: "https://hook.make.com/…",
    required: true,
  },
  N8N: {
    key: "webhookUrl",
    label: "n8n webhook URL",
    placeholder: "https://your-n8n.example.com/webhook/…",
    required: true,
  },
  PABBLY: { key: "webhookUrl", label: "Pabbly Connect webhook URL", placeholder: "https://connect.pabbly.com/workflow/sendwebhookdata/…", required: true },
  INTEGRATELY: { key: "webhookUrl", label: "Integrately webhook URL", placeholder: "https://webhooks.integrately.com/a/webhooks/…", required: true },
  VIASOCKET: { key: "webhookUrl", label: "viaSocket webhook URL", placeholder: "https://flow.sokt.io/func/…", required: true },
  ZOHO_FLOW: { key: "webhookUrl", label: "Zoho Flow webhook URL", placeholder: "https://flow.zoho.in/…/flow/webhook/incoming?zapikey=…", required: true },
  CUSTOM_WEBHOOK: {
    key: "webhookUrl",
    label: "Destination URL",
    placeholder: "https://example.com/webhook",
    required: true,
  },
  ZOHO_CRM: {
    key: "accountsUrl",
    label: "Zoho accounts region (optional)",
    placeholder: "https://accounts.zoho.in",
    required: false,
  },
};

// Providers that get an inbound-webhook-URL callout after connecting.
const INBOUND_WEBHOOK_PATH: Record<string, string> = {
  SHOPIFY: "shopify",
  WOOCOMMERCE: "woocommerce",
  SHIPROCKET: "tracking",
};

const SECRET_REQUIRED = new Set(["SHIPROCKET"]);

const OAUTH_PROVIDERS = new Set([
  "GOOGLE_SHEETS",
  "GOOGLE_CALENDAR",
  "HUBSPOT",
  "ZOHO_CRM",
  "PIPEDRIVE",
  "SALESFORCE",
  "SHOPIFY",
  "WOOCOMMERCE",
  "CALENDLY",
  "SLACK",
]);

const COUNT_LABELS: Record<string, string> = { total: "checked", created: "added", updated: "updated", synced: "sent", skipped: "unchanged", failed: "failed" };

/** One plain sentence about a finished sync. */
function syncNotice(direction: "IMPORT" | "EXPORT", status: string, summary: Record<string, unknown>) {
  if (summary.delivered === true) return "Test event sent. Check that your automation tool received it.";
  if (typeof summary.message === "string") return summary.message;
  const counts = Object.entries(COUNT_LABELS).filter(([key]) => typeof summary[key] === "number" && (summary[key] as number) > 0).map(([key, text]) => `${summary[key]} ${text}`);
  const heading = `${direction === "IMPORT" ? "Import" : "Export"} ${status === "SUCCEEDED" ? "finished" : status === "PARTIAL" ? "finished with some errors" : "did not finish"}`;
  return `${heading}: ${counts.join(", ") || "nothing new"}.${summary.more === true ? " There are more contacts; run the import again after this." : ""}`;
}

function StatusPill({ status }: { status: Integration["status"] }) {
  const map: Record<Integration["status"], { label: string; cls: string }> = {
    CONNECTED: { label: "Active", cls: "bg-emerald-100 text-emerald-700" },
    DISABLED: { label: "Disabled", cls: "bg-slate-100 text-slate-600" },
    ERROR: { label: "Error", cls: "bg-rose-100 text-rose-700" },
  };
  const m = map[status];
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${m.cls}`}>
      {m.label}
    </span>
  );
}

function isAutomation(connector: Connector) {
  return connector.category === "automation" || connector.category === "custom";
}

export default function IntegrationsPage() {
  const { user, access, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "SUPER_ADMIN"] });
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const connectTrigger = useRef<HTMLButtonElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [oauthReadiness, setOauthReadiness] = useState<Record<string, boolean>>({});
  const [runsByIntegration, setRunsByIntegration] = useState<Record<string, SyncRun[]>>({});
  const [historyState, setHistoryState] = useState<Record<string, { loading: boolean; error: string | null }>>({});
  const historyRequests = useRef(new Set<string>());
  const [copyState, setCopyState] = useState<Record<string, "copying" | "copied" | "error">>({});

  // Connect-form state
  const [label, setLabel] = useState("");
  const [configValue, setConfigValue] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function refresh() {
    try {
      const [catalog, list, readiness] = await Promise.all([
        api.get<Connector[]>("/api/v1/integrations/catalog"),
        api.get<Integration[]>("/api/v1/integrations"),
        api.get<Record<string, boolean>>("/api/v1/integrations/oauth/readiness"),
      ]);
      setConnectors(catalog);
      setIntegrations(list);
      setOauthReadiness(readiness);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to load integrations.");
    }
  }

  useEffect(() => {
    if (user) {
      void refresh();
      const outcome = new URLSearchParams(window.location.search).get("oauth");
      if (outcome === "success") setNotice("Connection authorized. Open the connector to see its available actions and any remaining setup.");
      const store = new URLSearchParams(window.location.search).get("success");
      if (store === "1") setNotice("Store approved. New orders will arrive here by themselves.");
      if (store === "0") setError("The store did not approve the connection.");
      if (store !== null) window.history.replaceState(null, "", window.location.pathname);
      if (outcome === "error") setError("OAuth connection failed or was cancelled.");
    }
  }, [user]);

  const grouped = useMemo(() => {
    if (!connectors) return [];
    const byCategory = new Map<string, Connector[]>();
    for (const c of connectors) {
      const list = byCategory.get(c.category) ?? [];
      list.push(c);
      byCategory.set(c.category, list);
    }
    return CATEGORY_ORDER.filter((cat) => byCategory.has(cat)).map((cat) => ({
      category: cat,
      connectors: byCategory.get(cat)!,
    }));
  }, [connectors]);

  function integrationsFor(provider: string): Integration[] {
    return (integrations ?? []).filter((i) => i.provider === provider);
  }

  function openConnectForm(provider: string) {
    setConnectingProvider(provider);
    setLabel("");
    setConfigValue("");
    setSecretValue("");
    setError(null);
    setNotice(null);
  }

  async function submitConnect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!connectingProvider) return;
    const connector = connectors?.find((c) => c.provider === connectingProvider);
    const field = CONFIG_FIELD[connectingProvider];
    if (field?.required && !configValue.trim()) {
      setError(`${field.label} is required.`);
      return;
    }
    if (SECRET_REQUIRED.has(connectingProvider) && !secretValue.trim()) {
      setError("Shiprocket requires the same security token you configure as its x-api-key.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const config = field && configValue.trim() ? { [field.key]: configValue.trim() } : undefined;
      if (OAUTH_PROVIDERS.has(connectingProvider)) {
        if (!oauthReadiness[connectingProvider]) {
          setError(`${connector?.name ?? connectingProvider} OAuth is not configured by the platform operator.`);
          return;
        }
        const result = await api.post<{ authorizationUrl: string }>(
          "/api/v1/integrations/oauth/start",
          {
            provider: connectingProvider,
            label: label.trim() || undefined,
            config,
            syncMode: connector?.supportedDirections.length === 2 ? "BIDIRECTIONAL" : "IMPORT",
          },
          !["HUBSPOT", "ZOHO_CRM"].includes(connectingProvider)
            ? { credentials: "include" }
            : undefined,
        );
        window.location.assign(result.authorizationUrl);
        return;
      }
      let secretId: string | null = null;
      if (secretValue.trim()) {
        const secret = await api.post<{ id: string }>("/api/v1/secret-vault", {
          provider: "CUSTOM",
          label: `${connector?.name ?? connectingProvider} credential`,
          value: secretValue.trim(),
        });
        secretId = secret.id;
      }
      const created = await api.post<Integration>("/api/v1/integrations", {
        provider: connectingProvider,
        label: label.trim() || undefined,
        config,
        secretId,
      });
      setConnectingProvider(null);
      const path = INBOUND_WEBHOOK_PATH[connectingProvider];
      setNotice(
        path
          ? `Connection saved. Paste the signed webhook URL below into your ${connector?.name} admin and send a test delivery.`
          : `Connected "${created.label}".`,
      );
      await refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to connect.");
    } finally {
      setSubmitting(false);
    }
  }

  async function setConnectionActive(integration: Integration) {
    setBusyId(integration.id);
    setError(null);
    try {
      await api.patch(`/api/v1/integrations/${integration.id}`, {
        status: integration.status === "CONNECTED" ? "DISABLED" : "CONNECTED",
      });
      await refresh();
    } catch (error) {
      setError(error instanceof ApiClientError ? error.message : "Unable to change integration status.");
    } finally {
      setBusyId(null);
    }
  }

  async function disconnect(id: string) {
    if (!window.confirm("Disconnect this integration? Any stored credential reference is removed.")) {
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      await api.delete(`/api/v1/integrations/${id}`);
      await refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to disconnect.");
    } finally {
      setBusyId(null);
    }
  }

  async function syncNow(id: string, direction: "IMPORT" | "EXPORT") {
    const integration = integrations?.find((item) => item.id === id);
    if (direction === "EXPORT" && integration?.provider === "GOOGLE_SHEETS" &&
        !window.confirm("Export contacts to the connected spreadsheet? Existing cells in the configured range can be overwritten.")) return;
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<{ status: string; summary: Record<string, unknown> }>(`/api/v1/integrations/${id}/sync`, { direction });
      setNotice(syncNotice(direction, result.status, result.summary));
      await loadHistory(id);
      await refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Sync failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function loadHistory(id: string) {
    if (historyRequests.current.has(id)) return;
    historyRequests.current.add(id);
    setHistoryState((current) => ({ ...current, [id]: { loading: true, error: null } }));
    try {
      const runs = await api.get<SyncRun[]>(`/api/v1/integrations/${id}/sync-runs?take=5`);
      setRunsByIntegration((current) => ({ ...current, [id]: runs }));
      setHistoryState((current) => ({ ...current, [id]: { loading: false, error: null } }));
    } catch (e) {
      setHistoryState((current) => ({ ...current, [id]: { loading: false, error: e instanceof ApiClientError ? e.message : "Unable to load sync history." } }));
    } finally {
      historyRequests.current.delete(id);
    }
  }

  async function copyWebhookUrl(id: string, provider: string) {
    setCopyState((current) => ({ ...current, [id]: "copying" }));
    try {
      await navigator.clipboard.writeText(`${apiBase}/webhooks/integrations/${INBOUND_WEBHOOK_PATH[provider]}/${id}`);
      setCopyState((current) => ({ ...current, [id]: "copied" }));
    } catch {
      setCopyState((current) => ({ ...current, [id]: "error" }));
    }
  }

  if (loading || !user) return null;

  const connectingConnector = connectors?.find((c) => c.provider === connectingProvider);
  const connectingField = connectingProvider ? CONFIG_FIELD[connectingProvider] : undefined;
  const usesOAuth = connectingProvider !== null && OAUTH_PROVIDERS.has(connectingProvider);
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const starterKinds: CommerceStarter["kind"][] = [];
  if (user.tenantId && features?.integrations !== false && can(Permissions.INTEGRATION_MANAGE)) {
    if (can(Permissions.TEMPLATE_SUBMIT)) starterKinds.push("template");
    if (can(Permissions.FLOW_PUBLISH) && features?.flows !== false && products?.chatbot_builder !== false) starterKinds.push("chatbot");
    if (can(Permissions.TEAM_MANAGE)) starterKinds.push("form");
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="nx-surface mb-6 flex items-start gap-3 p-4 sm:p-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800">
          <Link2 size={20} aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Integrations</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">
            Connect your store, spreadsheets, calendars and automation tools. Manage each connection and its sync history here.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/incoming-webhooks" className="nx-workspace-button min-h-10">Incoming webhooks <ArrowUpRight size={14} aria-hidden="true" /></Link>
            <Link href="/razorpay-payment-links" className="nx-workspace-button min-h-10">Razorpay payment links <ArrowUpRight size={14} aria-hidden="true" /></Link>
            <Link href="/sheet-rows" className="nx-workspace-button min-h-10">Google Sheets row messages <ArrowUpRight size={14} aria-hidden="true" /></Link>
            {features?.aiStudio !== false && can(Permissions.AI_PROVIDER_MANAGE) && (
              <Link href="/ai-providers" className="nx-workspace-button min-h-10">AI creative providers <ArrowUpRight size={14} aria-hidden="true" /></Link>
            )}
          </div>
        </div>
      </header>

      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && !connectingProvider && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {features?.integrations !== false && <ChairManagePacks kinds={starterKinds} />}

      {connectors === null ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-40 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {grouped.map(({ category, connectors: items }) => (
            <section key={category}>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                {CATEGORY_LABELS[category] ?? category}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((connector) => {
                  const connected = integrationsFor(connector.provider);
                  const brand = CONNECTOR_BRANDS[connector.provider];
                  const commerceSetup = COMMERCE_SETUP[connector.provider];
                  const commerceEvents = COMMERCE_EVENTS[connector.provider];
                  const setupSteps = STORE_SETUP_STEPS[connector.provider];
                  const starterProvider = STARTER_PROVIDERS[connector.provider];
                  return (
                    <section
                      key={connector.provider}
                      id={connector.provider === "SHOPIFY" ? "shopify" : undefined}
                      className="nx-surface flex min-w-0 flex-col p-4 sm:p-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {brand ? <span className="mb-2 inline-flex h-10 items-center rounded-xl border border-[var(--nx-border)] bg-white px-2"><Image {...brand} alt="" unoptimized /></span> : connector.provider === "CUSTOM_WEBHOOK" && <span className="mb-2 inline-grid size-10 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--nx-text)]"><Webhook size={20} aria-hidden="true" /></span>}
                          <h3 className="break-words text-base font-semibold text-[var(--nx-text)]">{connector.name}</h3>
                        </div>
                        {connected.length > 0 ? (
                          <StatusPill status={connected[0].status} />
                        ) : (
                          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">
                            Inactive
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-sm text-[var(--nx-muted)]">
                        {connector.provider === "SHOPIFY"
                          ? "Use signed order events to start a chatbot flow for a consenting customer."
                          : connector.description}
                      </p>
                      {connector.provider === "SHOPIFY" && <Link href="/integrations/shopify" className="nx-workspace-button mt-3 min-h-10 self-start">Open Shopify hub <ArrowUpRight size={14} aria-hidden="true" /></Link>}
                      {commerceEvents && (
                        <div className="mt-3 space-y-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-xs">
                          <p className="font-semibold text-[var(--nx-text)]">{commerceEvents.heading}</p>
                          <ul className="flex flex-wrap gap-1.5">
                            {commerceEvents.labels.map((trigger) => (
                              <li key={trigger} className="rounded-full bg-[var(--nx-control-selected)] px-2 py-1 text-[var(--nx-text)]">{trigger}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {setupSteps && (
                        <div className="mt-3 space-y-2">
                          <details className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm">
                            <summary className="cursor-pointer rounded text-sm font-semibold text-[var(--nx-text)]">Setup instructions</summary>
                            <ol className="mt-2 list-decimal space-y-2 ps-5 text-xs leading-5 text-[var(--nx-muted)]">
                              {setupSteps.map((step) => <li key={step}>{step}</li>)}
                            </ol>
                          </details>
                        </div>
                      )}
                      {commerceSetup && <div className="mt-3 text-xs text-[var(--nx-muted)]">
                        <p>{commerceSetup.detail}</p>
                        <Link href={commerceSetup.href} className="nx-workspace-button nx-workspace-button-primary mt-2 min-h-10 gap-2">{commerceSetup.label} <ArrowUpRight aria-hidden="true" size={13} /></Link>
                      </div>}
                      {commerceEvents && (
                        <div className="mt-3 flex flex-wrap items-start gap-2 rounded-xl border border-[var(--nx-border)] p-3">
                          {starterProvider && starterKinds.length > 0 && (
                            <CommerceStarterPack provider={starterProvider} providerName={connector.name} kinds={starterKinds} />
                          )}
                          <details className="min-w-0">
                            <summary className="nx-workspace-button min-h-10 cursor-pointer">Set up automation</summary>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <Link href="/chatbot" className="nx-workspace-button min-h-10">Chatbot library</Link>
                              <Link href="/dashboard/templates" className="nx-workspace-button min-h-10">WhatsApp templates</Link>
                              <Link href="/whatsapp-forms" className="nx-workspace-button min-h-10">WhatsApp forms</Link>
                              <Link href="/settings/auto-replies" className="nx-workspace-button min-h-10">Welcome &amp; away replies</Link>
                              <Link href="/settings/automation" className="nx-workspace-button min-h-10">Inbox rules</Link>
                              <Link href={connector.provider === "SHOPIFY" ? "/auto-reminders?recipe=abandoned-cart" : "/auto-reminders"} className="nx-workspace-button min-h-10">Auto reminders</Link>
                            </div>
                          </details>
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {!isAutomation(connector) && connector.supportedDirections.map((direction) => (
                          <span key={direction} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            {direction.toLowerCase()}
                          </span>
                        ))}
                        {!connector.codeComplete && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                            credential setup only
                          </span>
                        )}
                      </div>

                      {connected.length > 0 && (
                        <ul className="mt-3 space-y-2">
                          {connected.map((integration) => (
                            <li
                              key={integration.id}
                              className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-medium text-slate-700">
                                  {integration.label}
                                </span>
                                <StatusPill status={integration.status} />
                              </div>
                              {integration.error && (
                                <p className="mt-1 text-rose-600">{integration.error}</p>
                              )}
                              {integration.lastSyncedAt && !commerceSetup && !setupSteps && (
                                <p className="mt-1 text-slate-400">
                                  Last synced {new Date(integration.lastSyncedAt).toLocaleString()}
                                </p>
                              )}
                              {INBOUND_WEBHOOK_PATH[connector.provider] && integration.authMethod !== "OAUTH" && (
                                <div className="mt-2 rounded-xl border border-slate-200 bg-white p-2">
                                  <p className="font-medium text-slate-600">Signed inbound webhook</p>
                                  <input
                                    readOnly
                                    aria-label={`Signed webhook URL for ${integration.label}`}
                                    value={`${apiBase}/webhooks/integrations/${INBOUND_WEBHOOK_PATH[connector.provider]}/${integration.id}`}
                                    onFocus={(event) => event.currentTarget.select()}
                                    className="nx-workspace-field mt-1 block min-h-10 w-full min-w-0 font-mono text-[11px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void copyWebhookUrl(integration.id, connector.provider)}
                                    disabled={copyState[integration.id] === "copying"}
                                    aria-label={`Copy webhook URL for ${integration.label}`}
                                    className="nx-workspace-button mt-2 min-h-10"
                                  >
                                    {copyState[integration.id] === "copying" ? "Copying…" : "Copy URL"}
                                  </button>
                                  {copyState[integration.id] === "copied" && <p role="status" className="mt-2 text-[var(--nx-muted)]">Webhook URL copied.</p>}
                                  {copyState[integration.id] === "error" && <p role="alert" className="mt-2 text-[var(--nx-muted)]">Could not copy. Select the webhook URL above and copy it manually, or try again.</p>}
                                </div>
                              )}
                              {isAutomation(connector) && <ConnectionEvents key={JSON.stringify(integration.config?.events ?? null)} id={integration.id} label={integration.label} config={integration.config} onSaved={refresh} />}
                              {connector.category === "crm" && integration.authMethod === "OAUTH" && integration.status !== "DISABLED" && <p className="mt-1 text-[var(--nx-muted)]">Syncs by itself about every 15 minutes.</p>}
                              <p className="mt-1 text-slate-400">
                                {integration.authMethod.toLowerCase()} · {integration.syncMode.toLowerCase()}
                                {integration.consecutiveFailures > 0 ? ` · ${integration.consecutiveFailures} failure(s)` : ""}
                              </p>
                              {connector.provider === "SHIPROCKET" && integration.status === "CONNECTED" && can(Permissions.CONVERSATION_READ) && can(Permissions.COMMERCE_MANAGE) && <ShiprocketShipmentBindings integrationId={integration.id} />}
                              <div className="mt-2 flex flex-wrap gap-2">
                                {!commerceSetup && !setupSteps && connector.supportedDirections.map((direction) => (
                                  <button
                                    key={direction}
                                    onClick={() => void syncNow(integration.id, direction)}
                                    disabled={busyId === integration.id}
                                    className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
                                  >
                                    {busyId === integration.id ? "Working…" : isAutomation(connector) ? "Send test" : direction === "IMPORT" ? "Import" : "Export"}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => void loadHistory(integration.id)}
                                  disabled={historyState[integration.id]?.loading}
                                  aria-controls={`integration-history-${integration.id}`}
                                  aria-expanded={Boolean(historyState[integration.id])}
                                  aria-label={`View sync history for ${integration.label}`}
                                  className="nx-workspace-button min-h-10"
                                >
                                  {historyState[integration.id]?.loading ? "Loading history…" : historyState[integration.id] ? "Refresh history" : "History"}
                                </button>
                                {commerceEvents && integration.status !== "ERROR" && (
                                  <button type="button" onClick={() => void setConnectionActive(integration)}
                                    disabled={busyId === integration.id}
                                    className={`nx-workspace-button min-h-10 ${integration.status === "CONNECTED" ? "nx-action-danger" : "nx-action-positive"}`}>
                                    {integration.status === "CONNECTED" ? "Disable" : "Activate"}
                                  </button>
                                )}
                                <button
                                  onClick={() => void disconnect(integration.id)}
                                  disabled={busyId === integration.id}
                                  className="rounded-md border border-slate-300 px-2 py-1 font-medium text-rose-600 hover:bg-white disabled:opacity-50"
                                >
                                  Disconnect
                                </button>
                              </div>
                              {historyState[integration.id] && <section id={`integration-history-${integration.id}`} aria-label={`Sync history for ${integration.label}`} aria-busy={historyState[integration.id].loading} className="mt-3 border-t border-[var(--nx-border)] pt-3 text-[var(--nx-muted)]">
                                <h4 className="font-semibold text-[var(--nx-text)]">Recent sync history</h4>
                                {historyState[integration.id].loading && <p role="status" className="mt-2">Loading sync history…</p>}
                                {historyState[integration.id].error && <div className="mt-2 space-y-2">
                                  <p role="alert">{historyState[integration.id].error}</p>
                                  {runsByIntegration[integration.id] !== undefined && <p>Previously loaded history is shown below.</p>}
                                  <button type="button" onClick={() => void loadHistory(integration.id)} className="nx-workspace-button min-h-10">Retry history</button>
                                </div>}
                                {!historyState[integration.id].loading && !historyState[integration.id].error && runsByIntegration[integration.id]?.length === 0 && <p className="mt-2">No sync runs recorded for this connection.</p>}
                              {runsByIntegration[integration.id]?.length > 0 && (
                                <ul className="mt-2 space-y-2 text-[11px]">
                                  {runsByIntegration[integration.id].map((run) => (
                                    <li key={run.id} className="flex items-center justify-between gap-2">
                                      <span>{run.direction.toLowerCase()} · {new Date(run.startedAt).toLocaleString()}</span>
                                      <span className={run.status === "SUCCEEDED" ? "font-semibold text-emerald-700" : run.status === "FAILED" ? "font-semibold text-rose-700" : "font-semibold text-amber-700"}>
                                        {run.status.toLowerCase()}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              </section>}
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="mt-auto pt-4">
                        {connector.provider === "ZAPIER" ? (
                          <Link href="/integrations/zapier" className="nx-workspace-button nx-workspace-button-primary min-h-8 rounded-xl px-3 text-xs">
                            Set up Zapier
                          </Link>
                        ) : <button
                          onClick={(event) => {
                            connectTrigger.current = event.currentTarget;
                            openConnectForm(connector.provider);
                          }}
                          disabled={!connector.codeComplete && connected.length === 0}
                          className="nx-workspace-button nx-workspace-button-primary min-h-9"
                        >
                          {!connector.codeComplete ? "Adapter unavailable" : connected.length > 0 ? "Add another connection" : "Connect"}
                        </button>}
                      </div>
                    </section>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {connectingProvider && connectingConnector && (
        <Dialog.Root open onOpenChange={(open) => { if (!open && !submitting) setConnectingProvider(null); }}>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/40" />
          <Dialog.Content
            className="nx-surface fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-5 shadow-xl sm:p-6"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              connectTrigger.current?.focus();
            }}
          >
            <Dialog.Title className="text-base font-semibold text-[var(--nx-text)]">
              Connect {connectingConnector.name}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-[var(--nx-muted)]">
              {usesOAuth ? `Continue to ${connectingConnector.name} to authorize this connection.` : connectingConnector.description}
            </Dialog.Description>
            <form onSubmit={submitConnect} className="mt-4 space-y-3">
              {!OAUTH_PROVIDERS.has(connectingProvider) && <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">
                  Label (optional)
                </span>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={connectingConnector.name}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-200"
                />
              </label>}
              {connectingField && (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">
                    {connectingField.label}
                    {connectingField.required && " *"}
                  </span>
                  <input
                    value={configValue}
                    onChange={(e) => setConfigValue(e.target.value)}
                    placeholder={connectingField.placeholder}
                    required={connectingField.required}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-200"
                  />
                </label>
              )}
              {!usesOAuth && <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">
                  API key / access token / webhook secret
                  {SECRET_REQUIRED.has(connectingProvider) ? " *" : " (optional)"}
                </span>
                <input
                  type="password"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder="Stored encrypted in the Secret Vault"
                  required={SECRET_REQUIRED.has(connectingProvider)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-200"
                />
              </label>}
              {usesOAuth && !oauthReadiness[connectingProvider] && (
                <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">OAuth is awaiting platform setup. Contact Support to enable this connector.</p>
              )}
              {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConnectingProvider(null)}
                  className="nx-workspace-button min-h-9"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || (OAUTH_PROVIDERS.has(connectingProvider) && !oauthReadiness[connectingProvider])}
                  className="nx-workspace-button nx-workspace-button-primary min-h-9"
                >
                  {submitting ? "Connecting…" : OAUTH_PROVIDERS.has(connectingProvider) ? `Continue with ${connectingConnector.name}` : "Connect"}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </DashboardShell>
  );
}
