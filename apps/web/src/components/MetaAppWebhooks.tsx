"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Webhook } from "lucide-react";
import { api, ApiClientError } from "../lib/api";

interface AppWebhook {
  object: "page" | "instagram"; label: string; callbackUrl: string;
  state: "CONNECTED" | "NOT_CONNECTED" | "OTHER_ADDRESS"; missingFields: string[]; error: string | null;
}

const URL = "/api/v1/admin/platform-settings/meta/webhooks";

/** One button adds the Page and Instagram webhooks; the token never reaches the browser. */
export function MetaAppWebhooks() {
  const [items, setItems] = useState<AppWebhook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  async function run(call: () => Promise<AppWebhook[]>) {
    setBusy(true);
    setError(null);
    try {
      setItems(await call());
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not reach Meta. Try again.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void run(() => api.get<AppWebhook[]>(URL)); }, []);

  const waiting = items?.some((item) => item.state === "NOT_CONNECTED");
  return (
    <section aria-labelledby="meta-webhooks" className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <h2 id="meta-webhooks" className="text-sm font-semibold text-slate-900">Page and Instagram webhooks</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
            Meta sends new Messenger and Instagram messages and comments here. The server adds the address and token for you.
          </p>
        </div>
        {error ? (
          <button type="button" disabled={busy} onClick={() => void run(() => api.get<AppWebhook[]>(URL))} className="nx-workspace-button min-h-11 shrink-0 rounded-lg px-4 text-sm">Check again</button>
        ) : waiting ? (
          <button type="button" disabled={busy} onClick={() => void run(() => api.post<AppWebhook[]>(URL, {}))} className="nx-workspace-button nx-workspace-button-primary min-h-11 shrink-0 rounded-lg px-4 text-sm">
            <Webhook className="h-4 w-4" aria-hidden="true" />{busy ? "Connecting…" : "Connect now"}
          </button>
        ) : null}
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!items && !error && <p role="status" className="mt-4 text-sm text-slate-500">Checking with Meta…</p>}
      {items && (
        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {items.map((item) => (
            <li key={item.object} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">{item.label}</span>
                {item.state === "CONNECTED"
                  ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Connected</span>
                  : <span className="text-xs font-semibold text-slate-600">{item.state === "OTHER_ADDRESS" ? "Uses another address" : "Not connected"}</span>}
              </div>
              <code className="mt-1 block break-all text-xs text-slate-500">{item.callbackUrl}</code>
              {(item.error || item.state === "OTHER_ADDRESS") && (
                <div className="mt-2 text-xs leading-5 text-amber-900">
                  {item.error && <p>Meta said: {item.error}</p>}
                  <p>
                    {item.state === "OTHER_ADDRESS" ? "It was left as it is. To change it, use " : "Add this address with your verify token in "}
                    <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">your Meta app<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>
                    {" "}under Use cases, Webhooks.
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
