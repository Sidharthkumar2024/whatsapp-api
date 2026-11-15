"use client";

// SuperAdmin — "Sign in with Google" (SSO) configuration. Stores the platform
// Google OAuth client id/secret used for login. The secret is write-only: GET
// returns last4 only; leave it blank to keep the stored secret. Backed by
// GET/PUT /api/v1/admin/google-login-config.

import { FormEvent, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations } from "../../src/lib/platformNavigation";

interface SafeGoogleLoginConfig {
  clientId: string;
  allowedDomains: string;
  enabled: boolean;
  hasSecret: boolean;
  secretLast4: string | null;
  redirectUri: string;
}

export default function GoogleLoginConfigPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [allowedDomains, setAllowedDomains] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [hasSecret, setHasSecret] = useState(false);
  const [secretLast4, setSecretLast4] = useState<string | null>(null);
  const [redirectUri, setRedirectUri] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  function apply(c: SafeGoogleLoginConfig) {
    setClientId(c.clientId);
    setAllowedDomains(c.allowedDomains);
    setEnabled(c.enabled);
    setHasSecret(c.hasSecret);
    setSecretLast4(c.secretLast4);
    setRedirectUri(c.redirectUri);
  }

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        apply(await api.get<SafeGoogleLoginConfig>("/api/v1/admin/google-login-config"));
        setLoaded(true);
      } catch (e) {
        setErr(
          e instanceof ApiClientError
            ? e.message
            : "Unable to load Google login configuration (Super Admin only).",
        );
      }
    })();
  }, [user]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        clientId: clientId.trim(),
        allowedDomains: allowedDomains.trim(),
        enabled,
      };
      if (clientSecret.trim()) body.clientSecret = clientSecret.trim();
      const c = await api.put<SafeGoogleLoginConfig>("/api/v1/admin/google-login-config", body);
      setClientSecret("");
      apply(c);
      setNotice("Google login configuration saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save configuration.");
    } finally {
      setBusy(false);
    }
  }

  const canConfigure = canEditPlatformOperations(user?.platformRole);
  const canEdit = canConfigure && loaded && !busy;

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  const inputCls = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold text-slate-950">Sign in with Google</h1>
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Platform Configuration
          </span>
        </div>
        <p className="mt-1 max-w-xl text-sm text-slate-500">
          The Google OAuth client used for single sign-on. Create credentials in the Google
          Cloud Console, then paste the client ID and secret here. Users connect Google from
          Security settings before they can use it to sign in.
        </p>
      </div>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>}
      {notice && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {!canConfigure && <p className="mb-4 text-sm text-slate-600">Your platform role can view this configuration.</p>}
      <form onSubmit={save} className="rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <fieldset disabled={!canEdit} className="min-w-0">
        <div className="rounded-md border border-slate-200 p-4">
          <p className="text-sm font-semibold text-slate-800">Status</p>
          <div className="mt-2 flex items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="status" checked={enabled} onChange={() => setEnabled(true)} /> Enable
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="status" checked={!enabled} onChange={() => setEnabled(false)} /> Disable
            </label>
          </div>
        </div>

        <div className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-semibold text-slate-800">Authorized redirect URI</p>
          <p className="mt-1 text-xs text-slate-500">
            Add this exact URI to your OAuth client&apos;s &quot;Authorized redirect URIs&quot; in
            the Google Cloud Console.
          </p>
          <div className="mt-2 break-all rounded border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900">
            {redirectUri || "—"}
          </div>
        </div>

        <div className="mt-5 grid gap-5">
          <label className="block text-sm font-medium text-slate-700">
            Client ID
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="xxxxxx.apps.googleusercontent.com" className={inputCls} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Client secret
            <input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder={hasSecret ? `•••• ${secretLast4 ?? ""} (leave blank to keep)` : "Enter client secret"}
              className={inputCls}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Allowed email domains <span className="font-normal text-slate-400">(optional, comma-separated)</span>
            <input value={allowedDomains} onChange={(e) => setAllowedDomains(e.target.value)} placeholder="acme.com, partner.io" className={inputCls} />
            <span className="mt-1 block text-xs text-slate-500">
              Leave empty to allow verified Google accounts from any email domain. The user must confirm the connection from their NexaFlow account.
            </span>
          </label>
        </div>

        <div className="mt-6 flex items-center justify-end">
          <button type="submit" className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? "Saving..." : "Save configuration"}
          </button>
        </div>
        </fieldset>
      </form>
    </DashboardShell>
  );
}
