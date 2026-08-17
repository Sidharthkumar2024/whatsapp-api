"use client";

// SuperAdmin — Object Storage (S3/R2) Configuration. Stores the platform's
// public-asset bucket used to host public media/images. The secret access
// key is write-only: GET returns last4 only; leave the field blank to keep the
// existing secret. Backed by GET/PUT /api/v1/admin/storage-config.

import { FormEvent, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface SafeConfig {
  bucket: string;
  region: string;
  endpoint: string | null;
  publicBaseUrl: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  enabled: boolean;
  hasSecret: boolean;
  secretLast4: string | null;
  usable: boolean;
}

export default function StorageConfigPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [bucket, setBucket] = useState("");
  const [region, setRegion] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [forcePathStyle, setForcePathStyle] = useState(false);
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [hasSecret, setHasSecret] = useState(false);
  const [secretLast4, setSecretLast4] = useState<string | null>(null);
  const [usable, setUsable] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function apply(c: SafeConfig) {
    setBucket(c.bucket);
    setRegion(c.region);
    setEndpoint(c.endpoint ?? "");
    setPublicBaseUrl(c.publicBaseUrl);
    setForcePathStyle(c.forcePathStyle);
    setAccessKeyId(c.accessKeyId);
    setEnabled(c.enabled);
    setHasSecret(c.hasSecret);
    setSecretLast4(c.secretLast4);
    setUsable(c.usable);
  }

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        apply(await api.get<SafeConfig>("/api/v1/admin/storage-config"));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load configuration (Super Admin only).");
      }
    })();
  }, [user]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        bucket: bucket.trim(),
        region: region.trim(),
        endpoint: endpoint.trim() || null,
        publicBaseUrl: publicBaseUrl.trim(),
        forcePathStyle,
        accessKeyId: accessKeyId.trim(),
        enabled,
      };
      if (secretAccessKey.trim()) body.secretAccessKey = secretAccessKey.trim();
      const c = await api.put<SafeConfig>("/api/v1/admin/storage-config", body);
      setSecretAccessKey("");
      apply(c);
      setNotice(
        c.enabled && !c.usable
          ? "Saved — but the config is incomplete (bucket, HTTPS public URL, access key + secret all required to host images)."
          : "Configuration saved.",
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save configuration.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-slate-950">Object Storage</h1>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-500">S3 / R2 Configuration</span>
            {enabled && (
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ${usable ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                {usable ? "Active" : "Incomplete"}
              </span>
            )}
          </div>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            The public bucket used for WhatsApp media, campaign assets, exports, and branded portal files. Works with
            AWS S3 or any S3-compatible provider (Cloudflare R2, Backblaze B2). When disabled, the app falls back to
            environment vars.
          </p>
        </div>
        <p className="max-w-xs text-sm text-slate-400">The secret key is encrypted at rest and never shown again — leave it blank to keep the stored one.</p>
      </div>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>}
      {notice && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <form onSubmit={save} className="rounded-md border border-slate-200 bg-white p-5 shadow-sm">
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

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Bucket name
            <input value={bucket} onChange={(e) => setBucket(e.target.value)} placeholder="nexaflow-media" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Region
            <input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="ap-south-1 (or 'auto' for R2)" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            S3-compatible endpoint <span className="text-slate-400">(R2/B2 only)</span>
            <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://<account>.r2.cloudflarestorage.com" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Public base URL <span className="text-slate-400">(HTTPS CDN/origin)</span>
            <input value={publicBaseUrl} onChange={(e) => setPublicBaseUrl(e.target.value)} placeholder="https://media.yourdomain.com" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Access key ID
            <input value={accessKeyId} onChange={(e) => setAccessKeyId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Secret access key
            <input
              type="password"
              value={secretAccessKey}
              onChange={(e) => setSecretAccessKey(e.target.value)}
              placeholder={hasSecret ? `•••• ${secretLast4 ?? ""} (leave blank to keep)` : "Enter secret access key"}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
        </div>

        <label className="mt-4 inline-flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={forcePathStyle} onChange={(e) => setForcePathStyle(e.target.checked)} className="rounded border-slate-300" />
          Force path-style requests <span className="text-slate-400">(some S3-compatible providers require this)</span>
        </label>

        <div className="mt-6 flex items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            The public URL must be HTTPS and reachable without auth — Google fetches post images from it directly.
          </p>
          <button type="submit" disabled={busy} className="flex-none rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? "Saving..." : "Save configuration"}
          </button>
        </div>
      </form>
    </DashboardShell>
  );
}
