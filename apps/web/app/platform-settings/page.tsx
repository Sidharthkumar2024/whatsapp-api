"use client";

// SuperAdmin — Platform Settings (T-050). Configure the platform domain +
// Meta app-level credentials from the panel so a fresh install isn't tied to
// hardcoded env. Backed by GET/PUT /api/v1/admin/platform-settings.
// The Meta app secret is write-only (never returned).

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Network,
  RadioTower,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
  Webhook,
} from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations, showPlatformLink } from "../../src/lib/platformNavigation";
import { MetaCreditLineSetup } from "./MetaCreditLineSetup";
import { ChannelAvailabilitySettings } from "./ChannelAvailabilitySettings";

const platformTools = [
  { href: "/provider-routes", label: "Provider incidents" },
  { href: "/platform-monitor", label: "Security monitor" },
  { href: "/platform-operations", label: "Backups & releases" },
  { href: "/secret-vault", label: "API keys" },
  { href: "/storage-config", label: "Media storage" },
  { href: "/domains", label: "White-label domains" },
  { href: "/cms", label: "Website content" },
  { href: "/languages", label: "Platform languages" },
] as const;

interface SettingsView {
  webUrl: string | null;
  apiUrl: string | null;
  metaAppId: string | null;
  metaConfigId: string | null;
  hasMetaWebhookVerifyToken: boolean;
  hasMetaAppSecret: boolean;
  reviewRequest: {
    enabled: boolean;
    wabaId: string | null;
    phoneNumberId: string | null;
    hasAccessToken: boolean;
    templateIds: string[];
  };
  whatsappNotifications: {
    enabled: boolean;
    loginAlertTemplateId: string | null;
    inboundReplyTemplateId: string | null;
    reportReadyTemplateId: string | null;
    newCustomerTemplateId: string | null;
    appointmentBookedTemplateId: string | null;
    appointmentReminderTemplateId: string | null;
    shopifyOrderTemplateId: string | null;
    wooCommerceOrderTemplateId: string | null;
    shiprocketShipmentTemplateId: string | null;
  };
  effective: { webUrl: string; apiUrl: string };
}

interface TemplateLite {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  bodyText: string;
  templateType?: string | null;
  headerType?: string | null;
  buttons?: unknown;
  offer?: unknown;
}

interface ReviewConnectionResult {
  connected: true;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  codeVerificationStatus: string | null;
  enabledTemplates: number;
}

interface WhatsAppApiOverview {
  readiness: {
    status: "READY" | "ACTION_REQUIRED";
    missing: string[];
    appIdConfigured: boolean;
    appSecretConfigured: boolean;
    embeddedSignupConfigured: boolean;
    webhookVerifyTokenConfigured: boolean;
    webhookHttpsReady: boolean;
  };
  endpoints: {
    graphApiBase: string;
    webhookCallbackUrl: string;
    customerSetupUrl: string;
  };
  permissions: Array<{ key: string; required: boolean; purpose: string }>;
  workspaces: {
    total: number;
    connected: number;
    pending: number;
    needsAttention: number;
    tokenExpiring: number;
    qualityAtRisk: number;
  };
  routing: { configured: number; active: number; openIncidents: number };
}

interface MetaAppConnectionResult {
  connected: true;
  appId: string;
  appName: string | null;
  graphApiBase: string;
}

function templateVariableCount(bodyText: string): number {
  let max = 0;
  for (const match of bodyText.matchAll(/\{\{(\d+)\}\}/g)) max = Math.max(max, Number(match[1]));
  return max;
}

export default function PlatformSettingsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  const [data, setData] = useState<SettingsView | null>(null);
  const [overview, setOverview] = useState<WhatsAppApiOverview | null>(null);
  const [form, setForm] = useState({
    webUrl: "",
    apiUrl: "",
    metaAppId: "",
    metaConfigId: "",
    metaWebhookVerifyToken: "",
    metaAppSecret: "",
    reviewRequestEnabled: false,
    reviewWabaId: "",
    reviewWabaPhoneNumberId: "",
    reviewWabaAccessToken: "",
    reviewTemplateIds: [] as string[],
    whatsappNotificationsEnabled: false,
    loginAlertTemplateId: "",
    inboundReplyTemplateId: "",
    reportReadyTemplateId: "",
    newCustomerTemplateId: "",
    appointmentBookedTemplateId: "",
    appointmentReminderTemplateId: "",
    shopifyOrderTemplateId: "",
    wooCommerceOrderTemplateId: "",
    shiprocketShipmentTemplateId: "",
  });
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [appTestBusy, setAppTestBusy] = useState(false);
  const [connection, setConnection] = useState<ReviewConnectionResult | null>(null);
  const [appConnection, setAppConnection] =
    useState<MetaAppConnectionResult | null>(null);
  const canConfigure = canEditPlatformOperations(user?.platformRole);
  const canEdit = canConfigure && data !== null && !loadingSettings && !busy && !testBusy && !appTestBusy;

  const load = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const [d, rows, whatsappOverview] = await Promise.all([
        api.get<SettingsView>("/api/v1/admin/platform-settings"),
        api.get<TemplateLite[]>("/api/v1/templates"),
        api.get<WhatsAppApiOverview>(
          "/api/v1/admin/platform-settings/whatsapp-overview",
        ),
      ]);
      setData(d);
      setOverview(whatsappOverview);
      setErr(null);
      setForm({
        webUrl: d.webUrl ?? "",
        apiUrl: d.apiUrl ?? "",
        metaAppId: d.metaAppId ?? "",
        metaConfigId: d.metaConfigId ?? "",
        metaWebhookVerifyToken: "",
        metaAppSecret: "",
        reviewRequestEnabled: d.reviewRequest.enabled,
        reviewWabaId: d.reviewRequest.wabaId ?? "",
        reviewWabaPhoneNumberId: d.reviewRequest.phoneNumberId ?? "",
        reviewWabaAccessToken: "",
        reviewTemplateIds: d.reviewRequest.templateIds,
        whatsappNotificationsEnabled: d.whatsappNotifications.enabled,
        loginAlertTemplateId: d.whatsappNotifications.loginAlertTemplateId ?? "",
        inboundReplyTemplateId: d.whatsappNotifications.inboundReplyTemplateId ?? "",
        reportReadyTemplateId: d.whatsappNotifications.reportReadyTemplateId ?? "",
        newCustomerTemplateId: d.whatsappNotifications.newCustomerTemplateId ?? "",
        appointmentBookedTemplateId: d.whatsappNotifications.appointmentBookedTemplateId ?? "",
        appointmentReminderTemplateId: d.whatsappNotifications.appointmentReminderTemplateId ?? "",
        shopifyOrderTemplateId: d.whatsappNotifications.shopifyOrderTemplateId ?? "",
        wooCommerceOrderTemplateId: d.whatsappNotifications.wooCommerceOrderTemplateId ?? "",
        shiprocketShipmentTemplateId: d.whatsappNotifications.shiprocketShipmentTemplateId ?? "",
      });
      setTemplates(rows.filter((item) => item.status === "APPROVED"));
    } catch (e) {
      setData(null);
      setErr(e instanceof ApiClientError ? e.message : "Failed to load settings.");
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setErr(null);
    setNotice(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        webUrl: form.webUrl.trim() || null,
        apiUrl: form.apiUrl.trim() || null,
        metaAppId: form.metaAppId.trim() || null,
        metaConfigId: form.metaConfigId.trim() || null,
        reviewRequestEnabled: form.reviewRequestEnabled,
        reviewWabaId: form.reviewWabaId.trim() || null,
        reviewWabaPhoneNumberId: form.reviewWabaPhoneNumberId.trim() || null,
        reviewTemplateIds: form.reviewTemplateIds,
        whatsappNotificationsEnabled: form.whatsappNotificationsEnabled,
        loginAlertTemplateId: form.loginAlertTemplateId || null,
        inboundReplyTemplateId: form.inboundReplyTemplateId || null,
        reportReadyTemplateId: form.reportReadyTemplateId || null,
        newCustomerTemplateId: form.newCustomerTemplateId || null,
        appointmentBookedTemplateId: form.appointmentBookedTemplateId || null,
        appointmentReminderTemplateId: form.appointmentReminderTemplateId || null,
        shopifyOrderTemplateId: form.shopifyOrderTemplateId || null,
        wooCommerceOrderTemplateId: form.wooCommerceOrderTemplateId || null,
        shiprocketShipmentTemplateId: form.shiprocketShipmentTemplateId || null,
      };
      if (form.metaAppSecret.trim()) body.metaAppSecret = form.metaAppSecret.trim();
      if (form.metaWebhookVerifyToken.trim()) {
        body.metaWebhookVerifyToken = form.metaWebhookVerifyToken.trim();
      }
      if (form.reviewWabaAccessToken.trim()) {
        body.reviewWabaAccessToken = form.reviewWabaAccessToken.trim();
      }
      const d = await api.put<SettingsView>("/api/v1/admin/platform-settings", body);
      setData(d);
      setForm((f) => ({
        ...f,
        metaAppSecret: "",
        metaWebhookVerifyToken: "",
        reviewWabaAccessToken: "",
      }));
      setAppConnection(null);
      setConnection(null);
      try {
        setOverview(await api.get<WhatsAppApiOverview>("/api/v1/admin/platform-settings/whatsapp-overview"));
        setNotice("WhatsApp API settings saved.");
      } catch {
        setOverview(null);
        setNotice("WhatsApp API settings saved. Refresh to reload the connection overview.");
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    if (!canEdit) return;
    setErr(null);
    setConnection(null);
    setTestBusy(true);
    try {
      setConnection(await api.post<ReviewConnectionResult>(
        "/api/v1/admin/platform-settings/review-request/test",
        {},
      ));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Meta connection test failed.");
    } finally {
      setTestBusy(false);
    }
  }

  async function testMetaApp() {
    if (!canEdit) return;
    setErr(null);
    setAppConnection(null);
    setAppTestBusy(true);
    try {
      setAppConnection(
        await api.post<MetaAppConnectionResult>(
          "/api/v1/admin/platform-settings/meta/test",
          {},
        ),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Meta app test failed.");
    } finally {
      setAppTestBusy(false);
    }
  }

  if (loading || !user) return null;

  const input =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="overflow-hidden rounded-3xl bg-slate-950 p-6 text-white shadow-xl shadow-slate-200 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#25D366]">
                <RadioTower className="h-4 w-4" /> WhatsApp operations
              </p>
              <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
                WhatsApp Business API
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
                Configure the Meta app once, monitor every customer connection,
                and operate provider routing without exposing tenant credentials.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
                  overview?.readiness.status === "READY"
                    ? "bg-emerald-400/15 text-emerald-300"
                    : "bg-amber-400/15 text-amber-200"
                }`}
              >
                {overview?.readiness.status === "READY" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <AlertCircle className="h-4 w-4" />
                )}
                {!overview
                  ? "Checking configuration"
                  : overview.readiness.status === "READY"
                    ? "Configuration complete"
                    : "Setup required"}
              </span>
              <button
                type="button"
                onClick={() => void load()}
                disabled={loadingSettings || busy || testBusy || appTestBusy}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" /> Refresh
              </button>
            </div>
          </div>
        </header>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <OverviewCard
            icon={Users}
            label="Customer accounts"
            value={overview?.workspaces.total ?? 0}
            detail={`${overview?.workspaces.connected ?? 0} connected · ${overview?.workspaces.pending ?? 0} pending`}
          />
          <OverviewCard
            icon={Smartphone}
            label="Connected numbers"
            value={overview?.workspaces.connected ?? 0}
            detail={`${overview?.workspaces.needsAttention ?? 0} need attention`}
          />
          <OverviewCard
            icon={Network}
            label="Provider routes"
            value={overview?.routing.active ?? 0}
            detail={`${overview?.routing.configured ?? 0} configured · ${overview?.routing.openIncidents ?? 0} incidents`}
          />
          <OverviewCard
            icon={Activity}
            label="Credential alerts"
            value={(overview?.workspaces.tokenExpiring ?? 0) + (overview?.workspaces.qualityAtRisk ?? 0)}
            detail={`${overview?.workspaces.tokenExpiring ?? 0} tokens · ${overview?.workspaces.qualityAtRisk ?? 0} quality`}
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.15fr_.85fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-semibold text-slate-950">Platform readiness</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Required before customers can use Embedded Signup.
                </p>
              </div>
              <ShieldCheck className="h-6 w-6 text-emerald-600" />
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <ReadinessItem label="Meta App ID" ready={overview?.readiness.appIdConfigured} />
              <ReadinessItem label="Meta App Secret" ready={overview?.readiness.appSecretConfigured} />
              <ReadinessItem label="Embedded Signup config" ready={overview?.readiness.embeddedSignupConfigured} />
              <ReadinessItem label="Webhook verify token" ready={overview?.readiness.webhookVerifyTokenConfigured} />
              <ReadinessItem label="Public webhook URL" ready={overview?.readiness.webhookHttpsReady} />
            </div>
            {overview?.readiness.missing.length ? (
              <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                Missing: {overview.readiness.missing.join(", ")}
              </p>
            ) : null}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="font-semibold text-slate-950">Manage connections</h2>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <QuickLink href="/tenants" label="Customer connections" />
              <QuickLink href="/display-name-status" label="Display name status" />
              <QuickLink href="/number-migrations" label="Number migrations" />
            </div>
            <details className="mt-4 border-t border-slate-200 pt-3">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">Advanced platform tools</summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {platformTools.filter(({ href }) => showPlatformLink(user.platformRole, href)).map(({ href, label }) => (
                  <QuickLink key={href} href={href} label={label} />
                ))}
              </div>
            </details>
          </section>
        </div>

      {(!user.platformRole || user.platformRole === "OWNER") && <MetaCreditLineSetup />}
      <ChannelAvailabilitySettings canEdit={canEditPlatformOperations(user.platformRole)} />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>
      )}

      {!canConfigure && <p className="text-sm text-slate-600">Your platform role can view these settings.</p>}
      <form onSubmit={save} className="max-w-5xl" aria-busy={loadingSettings}>
        <fieldset disabled={!canEdit} className="min-w-0 space-y-6">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Domain</h2>
          <p className="mt-1 text-xs text-slate-500">
            Used in email links, the web-chat embed, and webhook
            URLs. Currently serving:{" "}
            <span className="font-mono">{data?.effective.webUrl}</span>.
          </p>
          <label className="mt-3 block text-xs font-medium text-slate-600">
            Web URL (frontend)
            <input
              value={form.webUrl}
              onChange={(e) => setForm({ ...form, webUrl: e.target.value })}
              placeholder="https://app.yourdomain.com"
              className={input}
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-slate-600">
            API URL
            <input
              value={form.apiUrl}
              onChange={(e) => setForm({ ...form, apiUrl: e.target.value })}
              placeholder="https://api.yourdomain.com"
              className={input}
            />
          </label>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Meta app credentials</h2>
              <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
                Platform credentials for WhatsApp Embedded Signup and webhook
                verification. Customer phone numbers remain isolated inside their
                own accounts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void testMetaApp()}
              disabled={
                appTestBusy ||
                !overview?.readiness.appSecretConfigured ||
                !overview?.readiness.appIdConfigured
              }
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              {appTestBusy ? "Testing…" : "Test saved app"}
            </button>
          </div>
          {appConnection ? (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>
                <strong>{appConnection.appName || "Meta app connected"}</strong>
                <br />App ID {appConnection.appId} validated against Meta Graph API.
              </span>
            </div>
          ) : null}
          <label className="mt-3 block text-xs font-medium text-slate-600">
            App ID
            <input
              value={form.metaAppId}
              onChange={(e) => setForm({ ...form, metaAppId: e.target.value })}
              className={input}
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-slate-600">
            App Secret {data?.hasMetaAppSecret && <span className="text-emerald-600">(stored)</span>}
            <input
              type="password"
              value={form.metaAppSecret}
              onChange={(e) => setForm({ ...form, metaAppSecret: e.target.value })}
              placeholder={data?.hasMetaAppSecret ? "•••••• (leave blank to keep)" : "Paste app secret"}
              className={input}
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-slate-600">
            Embedded Signup config ID
            <input
              value={form.metaConfigId}
              onChange={(e) => setForm({ ...form, metaConfigId: e.target.value })}
              className={input}
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-slate-600">
            Webhook verify token {data?.hasMetaWebhookVerifyToken && <span className="text-emerald-600">(stored)</span>}
            <input
              value={form.metaWebhookVerifyToken}
              onChange={(e) => setForm({ ...form, metaWebhookVerifyToken: e.target.value })}
              placeholder={data?.hasMetaWebhookVerifyToken ? "•••••• (leave blank to keep)" : "Create a long random token"}
              className={input}
            />
          </label>
          <div className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
            <EndpointRow
              icon={RadioTower}
              label="Meta Graph API"
              value={overview?.endpoints.graphApiBase ?? "Loading…"}
            />
            <EndpointRow
              icon={Webhook}
              label="Webhook callback"
              value={overview?.endpoints.webhookCallbackUrl ?? "Loading…"}
            />
            <EndpointRow
              icon={Smartphone}
              label="Customer setup"
              value={overview?.endpoints.customerSetupUrl ?? "Loading…"}
            />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Required Meta permissions</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Add these permissions during Meta App Review. Business Management is
            conditional and should only be requested when customer portfolios are
            managed programmatically.
          </p>
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {overview?.permissions.map((permission) => (
              <div key={permission.key} className="flex gap-3 p-4">
                <div className={`mt-0.5 rounded-lg p-2 ${permission.required ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="break-all text-xs font-semibold text-slate-900">{permission.key}</code>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${permission.required ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {permission.required ? "Required" : "Conditional"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{permission.purpose}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <details className="rounded-lg border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">
            Optional platform messaging
          </summary>
          <div className="mt-4 space-y-4">
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-4">
                <div><h2 className="text-sm font-semibold text-slate-900">Paid customer notifications</h2><p className="mt-1 text-xs leading-5 text-slate-500">Uses the platform review sender configured below. Choose an approved utility template for each alert. Accepted sends debit the customer&apos;s WhatsApp wallet.</p></div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={form.whatsappNotificationsEnabled} onChange={(e) => setForm({ ...form, whatsappNotificationsEnabled: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-indigo-600" />Enabled</label>
              </div>
              <div className="mt-4 grid gap-4">
                <NotificationTemplateSelect label="Successful login" hint="Variables: {{1}} user name, {{2}} date/time, {{3}} IP address" value={form.loginAlertTemplateId} onChange={(value) => setForm({ ...form, loginAlertTemplateId: value })} templates={templates} minimumVariables={3} />
                <NotificationTemplateSelect label="Inbound customer reply" hint="Variables: {{1}} user, {{2}} contact, {{3}} preview, {{4}} inbox link" value={form.inboundReplyTemplateId} onChange={(value) => setForm({ ...form, inboundReplyTemplateId: value })} templates={templates} minimumVariables={4} />
                <NotificationTemplateSelect label="PDF report ready" hint="Variables: {{1}} user, {{2}} frequency, {{3}} format, {{4}} analytics link" value={form.reportReadyTemplateId} onChange={(value) => setForm({ ...form, reportReadyTemplateId: value })} templates={templates} minimumVariables={4} />
                <NotificationTemplateSelect label="New customer" hint="Variables: {{1}} recipient name, {{2}} event details, {{3}} workspace link" value={form.newCustomerTemplateId} onChange={(value) => setForm({ ...form, newCustomerTemplateId: value })} templates={templates} minimumVariables={3} bodyOnly />
                <NotificationTemplateSelect label="Appointment booked" hint="Variables: {{1}} recipient name, {{2}} event details, {{3}} workspace link" value={form.appointmentBookedTemplateId} onChange={(value) => setForm({ ...form, appointmentBookedTemplateId: value })} templates={templates} minimumVariables={3} bodyOnly />
                <NotificationTemplateSelect label="Appointment reminder" hint="Variables: {{1}} recipient name, {{2}} event details, {{3}} workspace link" value={form.appointmentReminderTemplateId} onChange={(value) => setForm({ ...form, appointmentReminderTemplateId: value })} templates={templates} minimumVariables={3} bodyOnly />
                <NotificationTemplateSelect label="Shopify order" hint="Variables: {{1}} recipient name, {{2}} event details, {{3}} workspace link" value={form.shopifyOrderTemplateId} onChange={(value) => setForm({ ...form, shopifyOrderTemplateId: value })} templates={templates} minimumVariables={3} bodyOnly />
                <NotificationTemplateSelect label="WooCommerce order" hint="Variables: {{1}} recipient name, {{2}} event details, {{3}} workspace link" value={form.wooCommerceOrderTemplateId} onChange={(value) => setForm({ ...form, wooCommerceOrderTemplateId: value })} templates={templates} minimumVariables={3} bodyOnly />
                <NotificationTemplateSelect label="Shiprocket shipment" hint="Variables: {{1}} recipient name, {{2}} event details, {{3}} workspace link" value={form.shiprocketShipmentTemplateId} onChange={(value) => setForm({ ...form, shiprocketShipmentTemplateId: value })} templates={templates} minimumVariables={3} bodyOnly />
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Ask for Reviews — platform sender</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Customers using platform-managed WhatsApp send from this Meta number. The token is
                    encrypted and write-only. Activate up to four Meta-approved templates.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  <input type="checkbox" checked={form.reviewRequestEnabled}
                    onChange={(e) => setForm({ ...form, reviewRequestEnabled: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600" />
                  Enabled
                </label>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-slate-600">WABA ID
                  <input value={form.reviewWabaId}
                    onChange={(e) => setForm({ ...form, reviewWabaId: e.target.value })}
                    className={input} />
                </label>
                <label className="block text-xs font-medium text-slate-600">Phone number ID
                  <input value={form.reviewWabaPhoneNumberId}
                    onChange={(e) => setForm({ ...form, reviewWabaPhoneNumberId: e.target.value })}
                    className={input} />
                </label>
              </div>
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Permanent access token {data?.reviewRequest.hasAccessToken && <span className="text-emerald-600">(stored)</span>}
                <input type="password" value={form.reviewWabaAccessToken}
                  onChange={(e) => setForm({ ...form, reviewWabaAccessToken: e.target.value })}
                  placeholder={data?.reviewRequest.hasAccessToken ? "•••••• (leave blank to keep)" : "Paste system-user token"}
                  className={input} />
              </label>
              <div className="mt-4">
                <p className="text-xs font-medium text-slate-600">Active approved templates ({form.reviewTemplateIds.length}/4)</p>
                <div className="mt-2 space-y-2">
                  {templates.length === 0 && <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800">No approved templates in this admin account. Sync or approve templates first.</p>}
                  {templates.map((template) => {
                    const checked = form.reviewTemplateIds.includes(template.id);
                    const compatible = templateVariableCount(template.bodyText) >= 2;
                    return <label key={template.id} className="flex gap-3 rounded-md border border-slate-200 p-3 text-xs">
                      <input type="checkbox" checked={checked} disabled={!compatible || (!checked && form.reviewTemplateIds.length >= 4)}
                        onChange={() => setForm({ ...form, reviewTemplateIds: checked
                          ? form.reviewTemplateIds.filter((id) => id !== template.id)
                          : [...form.reviewTemplateIds, template.id] })}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600" />
                      <span><strong className="text-slate-900">{template.name}</strong> · {template.language}{!compatible && <span className="ml-2 font-semibold text-amber-700">Needs {"{{1}}"} + {"{{2}}"}</span>}<br />
                        <span className="text-slate-500">{template.bodyText}</span></span>
                    </label>;
                  })}
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-emerald-900">
                  {connection ? <><strong>{connection.verifiedName || "Meta sender connected"}</strong><br />{connection.displayPhoneNumber || "Phone verified"} · quality {connection.qualityRating || "unknown"} · {connection.enabledTemplates} template(s) enabled</> : "Test the saved token and phone-number ID directly against Meta Graph API."}
                </div>
                <button type="button" onClick={() => void testConnection()} disabled={testBusy}
                  className="shrink-0 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  {testBusy ? "Testing…" : "Test Meta connection"}
                </button>
              </div>
            </section>
          </div>
        </details>

        <button
          type="submit"
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save settings"}
        </button>
        </fieldset>
      </form>
      </div>
    </DashboardShell>
  );
}

function OverviewCard({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.1em] text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{value.toLocaleString()}</p>
        </div>
        <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <p className="mt-3 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function ReadinessItem({ label, ready = false }: { label: string; ready?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-3 text-sm">
      {ready ? (
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
      ) : (
        <AlertCircle className="h-5 w-5 shrink-0 text-amber-500" />
      )}
      <span className="font-medium text-slate-700">{label}</span>
    </div>
  );
}

function QuickLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 transition hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800"
    >
      {label}
      <ArrowUpRight className="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
    </Link>
  );
}

function EndpointRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Webhook;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-700">{label}</p>
        <p className="mt-1 break-all font-mono text-[11px] leading-5 text-slate-500">{value}</p>
      </div>
    </div>
  );
}

function NotificationTemplateSelect({ label, hint, value, onChange, templates, minimumVariables, bodyOnly = false }: { label: string; hint: string; value: string; onChange: (value: string) => void; templates: TemplateLite[]; minimumVariables: number; bodyOnly?: boolean }) {
  const options = templates.filter((template) => {
    if (template.category !== "UTILITY" || templateVariableCount(template.bodyText) !== minimumVariables) return false;
    if (!bodyOnly) return true;
    if ((template.templateType && template.templateType !== "CUSTOM") || (template.headerType && template.headerType !== "NONE")) return false;
    if (template.offer || (template.buttons && (!Array.isArray(template.buttons) || template.buttons.length > 0))) return false;
    const positions = new Set(Array.from(template.bodyText.matchAll(/\{\{([^{}]+)\}\}/g), (match) => match[1]));
    return positions.size === 3 && ["1", "2", "3"].every((position) => positions.has(position));
  });
  return <label className="block text-xs font-medium text-slate-600">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"><option value="">Not configured</option>{options.map((template) => <option key={template.id} value={template.id}>{template.name} · {template.language}</option>)}</select><span className="mt-1 block font-normal text-slate-500">{hint}</span></label>;
}
