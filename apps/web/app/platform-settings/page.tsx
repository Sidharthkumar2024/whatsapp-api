"use client";

// SuperAdmin — Platform Settings (T-050). Configure the platform domain +
// Meta app-level credentials from the panel so a fresh install isn't tied to
// hardcoded env. Backed by GET/PUT /api/v1/admin/platform-settings.
// The Meta app secret is write-only (never returned).

import { FormEvent, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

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
}

interface ReviewConnectionResult {
  connected: true;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  codeVerificationStatus: string | null;
  enabledTemplates: number;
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
  });
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [connection, setConnection] = useState<ReviewConnectionResult | null>(null);

  async function load() {
    try {
      const d = await api.get<SettingsView>("/api/v1/admin/platform-settings");
      setData(d);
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
      });
      const rows = await api.get<TemplateLite[]>("/api/v1/templates");
      setTemplates(rows.filter((item) => item.status === "APPROVED"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load settings.");
    }
  }

  useEffect(() => {
    if (user) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function save(e: FormEvent) {
    e.preventDefault();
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
      setNotice("Platform settings saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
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

  if (loading || !user) return null;

  const input =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-indigo-600">Platform</p>
        <h1 className="text-2xl font-semibold text-slate-950">Platform settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Configure this install&apos;s domain and Meta credentials here — no
          need to hardcode them. Values set here override environment variables;
          leave a field blank to fall back to the server env.
        </p>
      </div>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>
      )}

      <form onSubmit={save} className="max-w-2xl space-y-6">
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
          <div className="flex items-start justify-between gap-4">
            <div><h2 className="text-sm font-semibold text-slate-900">Paid customer notifications</h2><p className="mt-1 text-xs leading-5 text-slate-500">Uses the platform sender above. Choose three separately approved UTILITY templates; accepted sends debit the customer&apos;s WhatsApp wallet.</p></div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={form.whatsappNotificationsEnabled} onChange={(e) => setForm({ ...form, whatsappNotificationsEnabled: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-indigo-600" />Enabled</label>
          </div>
          <div className="mt-4 grid gap-4">
            <NotificationTemplateSelect label="Successful login" hint="Variables: {{1}} user name, {{2}} date/time, {{3}} IP address" value={form.loginAlertTemplateId} onChange={(value) => setForm({ ...form, loginAlertTemplateId: value })} templates={templates} minimumVariables={3} />
            <NotificationTemplateSelect label="Inbound customer reply" hint="Variables: {{1}} user, {{2}} contact, {{3}} preview, {{4}} inbox link" value={form.inboundReplyTemplateId} onChange={(value) => setForm({ ...form, inboundReplyTemplateId: value })} templates={templates} minimumVariables={4} />
            <NotificationTemplateSelect label="PDF report ready" hint="Variables: {{1}} user, {{2}} frequency, {{3}} format, {{4}} analytics link" value={form.reportReadyTemplateId} onChange={(value) => setForm({ ...form, reportReadyTemplateId: value })} templates={templates} minimumVariables={4} />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Ask for Reviews — platform sender</h2>
              <p className="mt-1 text-xs text-slate-500">
                Customers using NexaFlow-managed WhatsApp send from this Meta number. The token is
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
              {templates.length === 0 && <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800">No approved templates in this admin workspace. Sync or approve templates first.</p>}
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

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Meta app credentials</h2>
          <p className="mt-1 text-xs text-slate-500">
            App-level credentials for WhatsApp Embedded Signup + IG/FB webhook
            verification. (Per-tenant WhatsApp numbers are connected in each
            tenant&apos;s WhatsApp settings.)
          </p>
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
        </section>

        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save settings"}
        </button>
      </form>
    </DashboardShell>
  );
}

function NotificationTemplateSelect({ label, hint, value, onChange, templates, minimumVariables }: { label: string; hint: string; value: string; onChange: (value: string) => void; templates: TemplateLite[]; minimumVariables: number }) {
  const options = templates.filter((template) => template.category === "UTILITY" && templateVariableCount(template.bodyText) === minimumVariables);
  return <label className="block text-xs font-medium text-slate-600">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"><option value="">Not configured</option>{options.map((template) => <option key={template.id} value={template.id}>{template.name} · {template.language}</option>)}</select><span className="mt-1 block font-normal text-slate-500">{hint}</span></label>;
}
