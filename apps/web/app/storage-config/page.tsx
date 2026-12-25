"use client";

// SuperAdmin — Object Storage (S3/R2) Configuration. Stores the platform's
// public-asset bucket used to host public media/images. The secret access
// key is write-only: GET returns last4 only; leave the field blank to keep the
// existing secret. Backed by GET/PUT /api/v1/admin/storage-config.

import { FormEvent, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { Cloud, Database, HardDrive, Image as ImageIcon } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useScopedPlatformApi } from "../../src/hooks/useScopedPlatformApi";
import { useAuth } from "../../src/hooks/useAuth";
import { ApiClientError } from "../../src/lib/api";
import { formatFileSize } from "../../src/lib/fileSize";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";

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

const chatMediaPath = "/api/v1/admin/storage-config/chat-media";
const providerOptions = {
  LOCAL: { label: "Local storage", description: "Store uploads on the app server.", Icon: HardDrive },
  S3: { label: "Amazon S3", description: "Use the Amazon S3 bucket configured below.", Icon: Database },
  R2: { label: "Cloudflare R2", description: "Use the R2 bucket configured below.", Icon: Cloud },
  CLOUDINARY: { label: "Cloudinary", description: "Store images, audio, video and documents in Cloudinary.", Icon: ImageIcon },
};

type ChatProvider = keyof typeof providerOptions;
interface ChatMediaConfig {
  provider: ChatProvider;
  cloudName: string;
  cloudinaryApiKey: string;
  hasCloudinarySecret: boolean;
}

interface MediaUsage { files: number; bytes: number; workspaces: number; top: Array<{ tenantId: string; name: string; files: number; bytes: number }> }

function MediaUsageSummary() {
  const { api } = useScopedPlatformApi();
  const [usage, setUsage] = useState<MediaUsage | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void api.get<MediaUsage>("/api/v1/admin/storage-config/usage", { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setUsage(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [api, attempt]);
  return (
    <section aria-labelledby="media-usage-heading" className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <h2 id="media-usage-heading" className="text-base font-semibold text-slate-950">Space used by workspace</h2>
      <p className="mt-1 text-sm text-slate-600">Files on this server. Files kept in S3, R2 or Cloudinary are not counted here.</p>
      {failed && <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">Could not read the space used.
        <button type="button" onClick={() => setAttempt((value) => value + 1)} className="nx-workspace-button">Retry</button></div>}
      {!usage && !failed && <p role="status" className="mt-4 text-sm text-slate-600">Counting files…</p>}
      {usage && <>
        <p className="mt-4 text-sm font-semibold text-slate-900">{formatFileSize(usage.bytes)} in {usage.files.toLocaleString()} files across {usage.workspaces.toLocaleString()} workspaces</p>
        {usage.top.length > 0 && <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-slate-200" tabIndex={0} role="region" aria-label="Space used by workspace">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr><th scope="col" className="px-3 py-2 font-semibold">Workspace</th><th scope="col" className="px-3 py-2 text-right font-semibold">Files</th><th scope="col" className="px-3 py-2 text-right font-semibold">Space</th></tr></thead>
            <tbody>{usage.top.map((row) => <tr key={row.tenantId} className="border-t border-slate-200 text-slate-900"><td className="px-3 py-2 [overflow-wrap:anywhere]">{row.name}</td><td className="px-3 py-2 text-right tabular-nums">{row.files.toLocaleString()}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatFileSize(row.bytes)}</td></tr>)}</tbody>
          </table>
        </div>}
      </>}
    </section>
  );
}

function ChatMediaSettings({ canEdit }: { canEdit: boolean }) {
  const { api, isCurrent } = useScopedPlatformApi();
  const [config, setConfig] = useState<ChatMediaConfig | null>(null);
  const [provider, setProvider] = useState<ChatProvider>("LOCAL");
  const [cloudName, setCloudName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  function apply(saved: ChatMediaConfig) {
    setConfig(saved);
    setProvider(saved.provider);
    setCloudName(saved.cloudName);
    setApiKey(saved.cloudinaryApiKey);
    setApiSecret("");
  }

  useEffect(() => {
    const controller = new AbortController();
    void api.get<ChatMediaConfig>(chatMediaPath, { signal: controller.signal })
      .then((saved) => { if (!controller.signal.aborted) apply(saved); })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof ApiClientError ? cause.message : "Could not load the WhatsApp media provider.");
      });
    return () => controller.abort();
  }, [attempt, api]);

  const cloudinary = provider === "CLOUDINARY";
  const credentialsChanged = config && (config.cloudName !== cloudName.trim() || config.cloudinaryApiKey !== apiKey.trim());

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config || !canEdit || saving || !isCurrent()) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.put<ChatMediaConfig>(chatMediaPath, {
        provider,
        ...(cloudinary && { cloudName: cloudName.trim(), cloudinaryApiKey: apiKey.trim() }),
        ...(cloudinary && apiSecret.trim() && { cloudinaryApiSecret: apiSecret.trim() }),
      });
      if (!isCurrent()) return;
      apply(saved);
      if (!isCurrent()) return;
      setNotice(`${providerOptions[saved.provider].label} saved for new uploads.${saved.provider === "LOCAL" ? "" : " The connection is verified on the first upload."}`);
    } catch (cause) {
      if (!isCurrent()) return;
      setError(cause instanceof ApiClientError ? cause.message : "Could not save the WhatsApp media provider.");
    } finally {
      if (!isCurrent()) return;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="whatsapp-storage-heading" className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="whatsapp-storage-heading" className="text-base font-semibold text-slate-950">WhatsApp upload storage</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">Choose where new media uploaded from Inbox, chatbots and campaigns is stored. Incoming WhatsApp attachments use local storage.</p>
        </div>
        {config && <p className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">Selected provider · {providerOptions[config.provider].label}</p>}
      </div>
      {error && <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
        {error}
        {!config && <button type="button" onClick={() => { setError(""); setAttempt((value) => value + 1); }} className="nx-workspace-button">Retry</button>}
      </div>}
      {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {!config && !error && <p role="status" className="mt-4 text-sm text-slate-600">Loading provider settings…</p>}
      {config && <form onSubmit={save} className="mt-4 space-y-4">
        <fieldset disabled={saving || !canEdit} className="min-w-0">
          <legend className="sr-only">WhatsApp storage provider</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.entries(providerOptions) as [ChatProvider, (typeof providerOptions)[ChatProvider]][]).map(([value, option]) => (
              <label key={value} className={`flex min-h-20 items-start gap-3 rounded-xl border p-3 text-sm ${provider === value ? "border-emerald-600 bg-emerald-50" : "border-slate-200"}`}>
                <input type="radio" name="chatMediaProvider" value={value} checked={provider === value} onChange={() => { setProvider(value); setError(""); setNotice(""); }} className="mt-0.5 size-5 shrink-0 accent-emerald-700" />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-semibold text-slate-900"><option.Icon size={16} aria-hidden="true" className="shrink-0 text-emerald-700" />{option.label}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-slate-600">{option.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {(provider === "S3" || provider === "R2") && <p className="text-sm text-slate-600">
          Save and enable the matching <a href="#storage-bucket" className="font-medium text-emerald-700 underline underline-offset-2">bucket settings</a> before saving this provider.
        </p>}
        {cloudinary && <fieldset disabled={saving || !canEdit} className="grid min-w-0 gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-slate-900">Cloudinary credentials</legend>
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">Cloud name
            <input required maxLength={100} pattern="[a-zA-Z0-9_\-]+" autoComplete="off" value={cloudName} onChange={(event) => setCloudName(event.target.value)} className="nx-workspace-field min-h-10 w-full" />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">API key
            <input required maxLength={200} autoComplete="off" value={apiKey} onChange={(event) => setApiKey(event.target.value)} className="nx-workspace-field min-h-10 w-full" />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">API secret
            <input type="password" autoComplete="new-password" required={!config.hasCloudinarySecret || Boolean(credentialsChanged)} maxLength={500} value={apiSecret} onChange={(event) => setApiSecret(event.target.value)} placeholder={config.hasCloudinarySecret && !credentialsChanged ? "Leave blank to keep saved secret" : "Enter API secret"} className="nx-workspace-field min-h-10 w-full" />
          </label>
        </fieldset>}
        {canEdit && <div className="flex justify-end"><button type="submit" disabled={saving} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">{saving ? "Saving…" : "Save upload provider"}</button></div>}
      </form>}
    </section>
  );
}

export default function StorageConfigPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <PortalLoading />;
  return <StorageConfigWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} auth={auth} />;
}

function StorageConfigWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, signOut } = auth;
  const { api, isCurrent, invalidated } = useScopedPlatformApi();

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
  const [loaded, setLoaded] = useState(false);
  const canEdit = canEditPlatformOperations(user?.platformRole) && !invalidated;
  const [loadAttempt, setLoadAttempt] = useState(0);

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
    void (async () => {
      try {
        setErr(null);
        setLoaded(false);
        const saved = await api.get<SafeConfig>("/api/v1/admin/storage-config");
        if (!isCurrent()) return;
        apply(saved);
        setLoaded(true);
      } catch (e) {
      if (!isCurrent()) return;
        setErr(e instanceof ApiClientError ? e.message : "Unable to load configuration (Super Admin only).");
      }
    })();
  }, [api, isCurrent, loadAttempt]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!loaded || !canEdit || busy || !isCurrent()) return;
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
      if (!isCurrent()) return;
      setSecretAccessKey("");
      if (!isCurrent()) return;
      apply(c);
      if (!isCurrent()) return;
      setNotice(
        c.enabled && !c.usable
          ? "Saved — but the config is incomplete (bucket, HTTPS public URL, access key + secret all required to host images)."
          : "Configuration saved.",
      );
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to save configuration.");
    } finally {
      if (!isCurrent()) return;
      setBusy(false);
    }
  }

  if (invalidated || !user) return <p role="status" className="p-5 text-sm">The browser account changed. Reopen this page to continue.</p>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-slate-950">Media storage</h1>
          </div>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Configure storage for WhatsApp uploads and public platform assets.
          </p>
        </div>
      </div>

      {!canEdit && <p className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">Your role can view storage settings. An owner or operations admin can make changes.</p>}
      <MediaUsageSummary />
      <ChatMediaSettings canEdit={canEdit} />

      {err && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err} {!loaded && <button type="button" onClick={() => setLoadAttempt(value => value + 1)} className="ml-3 underline">Retry storage settings</button>}</div>}
      {notice && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <form id="storage-bucket" aria-labelledby="storage-bucket-heading" onSubmit={save} className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="storage-bucket-heading" className="text-base font-semibold text-slate-950">S3-compatible bucket</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">Configure Amazon S3, Cloudflare R2 or another S3-compatible bucket for public assets. Amazon S3 uses the default endpoint. Cloudflare R2 requires its account endpoint.</p>
          </div>
          {loaded && <p className={`rounded-full px-2.5 py-1 text-xs font-semibold ${usable ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{usable ? "Enabled" : enabled ? "Incomplete" : "Disabled"}</p>}
        </div>
        <fieldset disabled={!loaded || !canEdit || busy}>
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
              autoComplete="new-password"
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

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            Use an HTTPS URL reachable without a sign-in. Leave the secret blank to keep the encrypted key already saved.
          </p>
          {canEdit && <button type="submit" disabled={!loaded || busy} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">
            {busy ? "Saving..." : "Save configuration"}
          </button>}
        </div>
        </fieldset>
      </form>
    </DashboardShell>
  );
}
