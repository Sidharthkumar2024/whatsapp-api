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
  metaWebhookVerifyToken: string | null;
  hasMetaAppSecret: boolean;
  effective: { webUrl: string; apiUrl: string };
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
  });
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const d = await api.get<SettingsView>("/api/v1/admin/platform-settings");
      setData(d);
      setForm({
        webUrl: d.webUrl ?? "",
        apiUrl: d.apiUrl ?? "",
        metaAppId: d.metaAppId ?? "",
        metaConfigId: d.metaConfigId ?? "",
        metaWebhookVerifyToken: d.metaWebhookVerifyToken ?? "",
        metaAppSecret: "",
      });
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
        metaWebhookVerifyToken: form.metaWebhookVerifyToken.trim() || null,
      };
      if (form.metaAppSecret.trim()) body.metaAppSecret = form.metaAppSecret.trim();
      const d = await api.put<SettingsView>("/api/v1/admin/platform-settings", body);
      setData(d);
      setForm((f) => ({ ...f, metaAppSecret: "" }));
      setNotice("Platform settings saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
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
            Used in email links, the web-chat/store-locator embeds, and webhook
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
            Webhook verify token
            <input
              value={form.metaWebhookVerifyToken}
              onChange={(e) => setForm({ ...form, metaWebhookVerifyToken: e.target.value })}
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
