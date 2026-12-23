import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, ChevronUp, Copy, ExternalLink } from "lucide-react";
import { SettingsStatusPill } from "../../src/components/SettingsConsoleFrame";
import {
  API_BASE, api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot,
} from "../../src/lib/api";

const route = "/api/v1/admin/payments/settings/swiftupi";
const dashboardUrl = "https://app.swiftupi.com/dashboard";
const field = "nx-workspace-field mt-1 min-h-12 w-full";
const action = "nx-workspace-button min-h-10";

export interface SwiftUpiSettings {
  enabled: boolean;
  mode: "test" | "live";
  configured: boolean;
  apiKeyLast4: string | null;
  hasWebhookSecret: boolean;
  webhookPath: string;
  canManage: boolean;
}

interface Props {
  settings: SwiftUpiSettings | null;
  onSettings: (value: SwiftUpiSettings) => void;
  open: boolean;
  onToggle: () => void;
}

export function SwiftUpiGatewayCard({ settings, onSettings, open, onToggle }: Props) {
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const loadedSession = useRef<BrowserSessionSnapshot | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    void api.get<SwiftUpiSettings>(route, { signal: controller.signal }).then((value) => {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      loadedSession.current = session;
      onSettings(value);
    }).catch((error: unknown) => {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setLoadError(error instanceof ApiClientError ? error.message : "Could not load SwiftUPI settings.");
    });
    return () => controller.abort();
  }, [onSettings, retry]);

  const webhookUrl = settings ? `${API_BASE}${settings.webhookPath}` : "";
  const active = Boolean(settings?.configured && settings.enabled);
  const statusLabel = active ? `${settings?.mode === "live" ? "Live" : "Test"} enabled`
    : settings?.configured ? "Disabled" : settings ? "Setup required" : loadError ? "Status unavailable" : "Loading";

  async function copyWebhook() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopyNotice("Webhook URL copied.");
    } catch {
      setCopyNotice("Select the webhook URL to copy it.");
    }
  }

  return (
    <article className="min-w-0 rounded-lg border border-slate-200 bg-white">
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls="swiftupi-settings"
        className="flex min-h-12 w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600">
        <span className="min-w-0 flex-1 basis-48">
          <span className="block text-sm font-semibold text-slate-950">SwiftUPI</span>
          <span className="mt-1 block text-sm leading-6 text-slate-500">Collect software plan payments in INR using UPI.</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <SettingsStatusPill enabled={active} label={statusLabel} />
          {open ? <ChevronUp aria-hidden="true" className="h-5 w-5 text-slate-400" /> : <ChevronDown aria-hidden="true" className="h-5 w-5 text-slate-400" />}
        </span>
      </button>

      <div id="swiftupi-settings" hidden={!open} className={open ? "grid gap-4 border-t border-slate-100 p-4 lg:grid-cols-2" : undefined}>
        {open && (settings ? <>
          {settings.canManage ? <SwiftUpiForm settings={settings} onSettings={onSettings} loadedSession={loadedSession} /> : (
            <p className="rounded-lg border border-slate-200 p-4 text-sm text-slate-700">An Owner or Finance admin can manage SwiftUPI settings.</p>
          )}
          <section aria-label="SwiftUPI setup instructions" className="min-w-0 rounded-lg border border-slate-200 p-4">
            <h3 className="text-sm font-semibold text-slate-950">Webhook setup</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Add this URL in SwiftUPI Dashboard → Webhooks and save the matching signing secret here.
            </p>
            <code className="mt-3 block break-all rounded-md bg-slate-50 p-2 text-xs text-slate-800">{webhookUrl}</code>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void copyWebhook()} className={action}>
                <Copy aria-hidden="true" className="h-4 w-4" /> Copy webhook URL
              </button>
              <a href={dashboardUrl} target="_blank" rel="noopener noreferrer" className={action}>
                Open SwiftUPI dashboard <ExternalLink aria-hidden="true" className="h-4 w-4" />
              </a>
            </div>
            {copyNotice && <p role="status" className="mt-2 text-sm text-slate-700">{copyNotice}</p>}
          </section>
        </> : loadError ? (
          <div className="text-sm text-slate-700">
            <p role="alert">{loadError}</p>
            <button type="button" className={`${action} mt-3`} onClick={() => { setLoadError(null); setRetry((attempt) => attempt + 1); }}>Retry SwiftUPI settings</button>
          </div>
        ) : (
          <p role="status" className="text-sm text-slate-600">Loading SwiftUPI settings…</p>
        ))}
      </div>
    </article>
  );
}

function SwiftUpiForm({ settings, onSettings, loadedSession }: {
  settings: SwiftUpiSettings;
  onSettings: (value: SwiftUpiSettings) => void;
  loadedSession: { readonly current: BrowserSessionSnapshot | null };
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [mode, setMode] = useState(settings.mode);
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const newKeysRequired = Boolean(apiKey || webhookSecret) || (settings.configured && mode !== settings.mode) || (!settings.configured && enabled);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !settings.canManage) return;
    setError(null);
    setNotice(null);
    const session = loadedSession.current;
    if (!session || !browserSessionIsCurrent(session)) {
      setError("The browser account changed. Refresh before saving.");
      return;
    }
    const key = apiKey.trim();
    const secret = webhookSecret.trim();
    if (newKeysRequired && (!key.startsWith(`sk_${mode}_`) || !secret)) {
      setError("Enter a matching SwiftUPI API key and webhook signing secret.");
      return;
    }
    setBusy(true);
    try {
      const saved = await api.patch<SwiftUpiSettings>(route, { enabled, mode, ...(key && secret ? { apiKey: key, webhookSecret: secret } : {}) });
      if (!browserSessionIsCurrent(session)) return;
      onSettings(saved);
      setEnabled(saved.enabled);
      setMode(saved.mode);
      setApiKey("");
      setWebhookSecret("");
      setNotice("SwiftUPI settings saved.");
    } catch (cause) {
      if (browserSessionIsCurrent(session)) setError(cause instanceof ApiClientError ? cause.message : "SwiftUPI settings could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const activatingLive = enabled && mode === "live" && (!settings.enabled || settings.mode !== mode);

  return (
    <form onSubmit={save} className="min-w-0 space-y-4 rounded-lg border border-slate-200 p-4 text-[var(--nx-text)]">
      <h3 className="text-sm font-semibold text-slate-950">SwiftUPI credentials</h3>
      <p className="text-sm text-slate-600">
        {settings.apiKeyLast4 ? `API key ending in ${settings.apiKeyLast4}.` : "No API key saved."}{" "}
        {settings.hasWebhookSecret ? "Webhook signing secret saved." : "No webhook signing secret saved."}
      </p>
      <fieldset disabled={busy} className="space-y-4">
        <div>
          <label htmlFor="swiftupi-mode" className="block text-sm font-medium">Mode</label>
          <select id="swiftupi-mode" aria-describedby="swiftupi-mode-hint" value={mode} onChange={(event) => { setMode(event.target.value as SwiftUpiSettings["mode"]); setApiKey(""); setWebhookSecret(""); }} className={`${field} nx-workspace-select`}>
            <option value="test">Test</option>
            <option value="live">Live</option>
          </select>
          <p id="swiftupi-mode-hint" className="mt-1 text-xs text-slate-600">Production checkout requires Live mode.</p>
        </div>
        <label className="block text-sm font-medium">SwiftUPI API key
          <input type="password" autoComplete="new-password" required={newKeysRequired} value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={`sk_${mode}_…`} className={field} />
        </label>
        <label className="block text-sm font-medium">SwiftUPI webhook signing secret
          <input type="password" autoComplete="new-password" required={newKeysRequired} value={webhookSecret} onChange={(event) => setWebhookSecret(event.target.value)} className={field} />
        </label>
        <p className="text-sm text-slate-600">Paste the API key from SwiftUPI Dashboard → API keys. Enter both values when adding or replacing credentials.</p>
        <label className="flex min-h-12 items-center gap-3 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="size-5 shrink-0 accent-emerald-600" />
          Enable SwiftUPI for new payments
        </label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
      <button type="submit" disabled={busy} className={`${action} nx-workspace-button-primary`}>
        {busy ? "Saving…" : activatingLive ? "Save and enable live SwiftUPI" : "Save SwiftUPI settings"}
      </button>
    </form>
  );
}
