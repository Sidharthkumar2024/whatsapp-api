"use client";

// Integrations Hub — connect the 12 catalog connectors (apps/api/src/services/
// integrations.service.ts CONNECTOR_CATALOG) to this tenant. The backend has
// been fully built for a while (integrations.routes.ts CRUD + per-connector
// sync/webhook handling); this page was the missing piece.
//
// Real, wired-up behavior per connector (matches the actual backend, not
// aspirational copy):
//   - Shopify / WooCommerce: connecting reveals a webhook URL to paste into
//     the store; inbound order/checkout events land automatically.
//   - Google Sheets: config.csvUrl + a "Sync now" button imports contacts.
//   - HubSpot / Zoho CRM: a "Sync now" button pushes all contacts to the CRM.
//   - Everything else (Google Calendar, Zapier, Make, n8n, PayPal, PayU,
//     Custom Webhook): connect/store credentials only — no sync action is
//     shown because no worker consumes them yet.

import { FormEvent, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { resolveApiBase } from "../../../src/lib/apiBase";

const apiBase = resolveApiBase();

interface Connector {
  provider: string;
  name: string;
  category: string;
  authType: "apikey" | "oauth" | "webhook";
  description: string;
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
  createdAt: string;
  updatedAt: string;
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

// A connector-specific non-secret config field the connect form collects,
// keyed to match exactly what the backend service reads (see
// googleSheetsSync.service.ts `config.csvUrl`, crmSync.service.ts
// `config.apiDomain`).
const CONFIG_FIELD: Record<
  string,
  { key: string; label: string; placeholder: string; required: boolean } | undefined
> = {
  GOOGLE_SHEETS: {
    key: "csvUrl",
    label: "Published CSV URL",
    placeholder: "https://docs.google.com/spreadsheets/d/…/pub?output=csv",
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
    label: "Shop domain (reference only)",
    placeholder: "mystore.myshopify.com",
    required: false,
  },
  WOOCOMMERCE: {
    key: "shopDomain",
    label: "Store domain (reference only)",
    placeholder: "mystore.com",
    required: false,
  },
  ZAPIER: {
    key: "webhookUrl",
    label: "Zapier catch hook URL",
    placeholder: "https://hooks.zapier.com/hooks/catch/…",
    required: true,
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
  CUSTOM_WEBHOOK: {
    key: "webhookUrl",
    label: "Destination URL",
    placeholder: "https://example.com/webhook",
    required: true,
  },
  ZOHO_CRM: {
    key: "apiDomain",
    label: "Zoho API domain (optional — defaults to zohoapis.com)",
    placeholder: "https://www.zohoapis.com",
    required: false,
  },
};

// Providers that get an inbound-webhook-URL callout after connecting.
const INBOUND_WEBHOOK_PATH: Record<string, string> = {
  SHOPIFY: "shopify",
  WOOCOMMERCE: "woocommerce",
};

// Providers with a real "Sync now" action wired server-side.
const SYNC_ENABLED = new Set(["GOOGLE_SHEETS", "HUBSPOT", "ZOHO_CRM"]);

function StatusPill({ status }: { status: Integration["status"] }) {
  const map: Record<Integration["status"], { label: string; cls: string }> = {
    CONNECTED: { label: "Connected", cls: "bg-emerald-100 text-emerald-700" },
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

export default function IntegrationsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Connect-form state
  const [label, setLabel] = useState("");
  const [configValue, setConfigValue] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function refresh() {
    try {
      const [catalog, list] = await Promise.all([
        api.get<Connector[]>("/api/v1/integrations/catalog"),
        api.get<Integration[]>("/api/v1/integrations"),
      ]);
      setConnectors(catalog);
      setIntegrations(list);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to load integrations.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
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
    setSubmitting(true);
    setError(null);
    try {
      let secretId: string | null = null;
      if (secretValue.trim()) {
        const secret = await api.post<{ id: string }>("/api/v1/secret-vault", {
          provider: "CUSTOM",
          label: `${connector?.name ?? connectingProvider} credential`,
          value: secretValue.trim(),
        });
        secretId = secret.id;
      }
      const config = field ? { [field.key]: configValue.trim() } : undefined;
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
          ? `Connected. Paste this webhook URL into your ${connector?.name} admin: ${apiBase}/webhooks/integrations/${path}/${created.id}`
          : `Connected "${created.label}".`,
      );
      await refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to connect.");
    } finally {
      setSubmitting(false);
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

  async function syncNow(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<Record<string, unknown>>(`/api/v1/integrations/${id}/sync`, {});
      setNotice(`Sync complete: ${JSON.stringify(result)}`);
      await refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Sync failed.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading || !user) return null;

  const connectingConnector = connectors?.find((c) => c.provider === connectingProvider);
  const connectingField = connectingProvider ? CONFIG_FIELD[connectingProvider] : undefined;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-indigo-600">Operations</p>
        <h1 className="text-2xl font-semibold text-slate-950">Integrations</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Connect e-commerce stores, CRMs, spreadsheets, calendars, payment
          providers, and automation tools. Each connection is scoped to your
          workspace and its credential is stored encrypted in the Secret Vault.
        </p>
      </div>

      {notice && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {connectors === null ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-40 animate-pulse rounded-lg border border-slate-200 bg-slate-50" />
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
                  return (
                    <section
                      key={connector.provider}
                      className="flex flex-col rounded-lg border border-slate-200 bg-white p-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-base font-semibold text-slate-900">{connector.name}</h3>
                        {connected.length > 0 ? (
                          <StatusPill status={connected[0].status} />
                        ) : (
                          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">
                            Not connected
                          </span>
                        )}
                      </div>
                      <p className="mt-2 flex-1 text-sm text-slate-600">{connector.description}</p>

                      {connected.length > 0 && (
                        <ul className="mt-3 space-y-2">
                          {connected.map((integration) => (
                            <li
                              key={integration.id}
                              className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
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
                              {integration.lastSyncedAt && (
                                <p className="mt-1 text-slate-400">
                                  Last synced {new Date(integration.lastSyncedAt).toLocaleString()}
                                </p>
                              )}
                              <div className="mt-2 flex gap-2">
                                {SYNC_ENABLED.has(connector.provider) && (
                                  <button
                                    onClick={() => void syncNow(integration.id)}
                                    disabled={busyId === integration.id}
                                    className="rounded-md border border-slate-300 px-2 py-1 font-medium text-slate-600 hover:bg-white disabled:opacity-50"
                                  >
                                    {busyId === integration.id ? "Syncing…" : "Sync now"}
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
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="mt-4">
                        <button
                          onClick={() => openConnectForm(connector.provider)}
                          className="inline-flex items-center rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                        >
                          {connected.length > 0 ? "Add another connection" : "Connect"}
                        </button>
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onClick={() => setConnectingProvider(null)}
        >
          <div
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-slate-900">
              Connect {connectingConnector.name}
            </h3>
            <p className="mt-1 text-sm text-slate-500">{connectingConnector.description}</p>
            <form onSubmit={submitConnect} className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">
                  Label (optional)
                </span>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={connectingConnector.name}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-200"
                />
              </label>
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
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-200"
                  />
                </label>
              )}
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">
                  API key / access token / webhook secret (optional)
                </span>
                <input
                  type="password"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder="Stored encrypted in the Secret Vault"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-200"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConnectingProvider(null)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  {submitting ? "Connecting…" : "Connect"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
