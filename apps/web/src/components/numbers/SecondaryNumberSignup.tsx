"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { launchMetaEmbeddedSignup, loadMetaSignupSdk, type EmbeddedSignupConfig } from "../../lib/metaEmbeddedSignup";

type SignupResult = { id: string; webhookSubscribed: boolean };

export function SecondaryNumberSignup({ numberId, onConnected }: {
  numberId?: string;
  onConnected: (result: SignupResult) => void;
}) {
  const [setup, setSetup] = useState<{ configId: string; sdk: Awaited<ReturnType<typeof loadMetaSignupSdk>> } | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const attempt = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    setSetup(undefined);
    void (async () => {
      try {
        const config = await api.get<EmbeddedSignupConfig | null>("/api/v1/whatsapp/embedded-signup/config", { signal });
        if (signal.aborted) return;
        if (!config) { setSetup(null); return; }
        const sdk = await loadMetaSignupSdk(config.appId);
        if (!signal.aborted) setSetup({ configId: config.configId, sdk });
      } catch {
        if (!signal.aborted) setError("Meta sign-in could not load.");
      }
    })();
    return () => { controller.abort(); attempt.current?.abort(); };
  }, [reload]);

  async function connect() {
    if (!setup || attempt.current) return;
    const controller = new AbortController();
    attempt.current = controller;
    setError("");
    setBusy(true);
    try {
      const input = await launchMetaEmbeddedSignup(setup.sdk, setup.configId, controller.signal);
      const path = numberId ? `/api/v1/whatsapp/numbers/${encodeURIComponent(numberId)}/embedded-signup` : "/api/v1/whatsapp/numbers/embedded-signup";
      const result = await api.post<SignupResult>(path, input, { signal: controller.signal });
      if (!controller.signal.aborted) onConnected(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Meta could not connect this number.");
    } finally {
      attempt.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (setup === null) return null;
  return (
    <div className="space-y-1">
      <button type="button" className="nx-workspace-button min-h-9" disabled={busy || (!setup && !error)}
        onClick={() => setup ? void connect() : setReload((value) => value + 1)}>
        {busy ? "Connecting with Meta…" : error && !setup ? "Retry loading Meta sign-in" : numberId ? "Refresh Meta connection" : "Connect extra number with Meta"}
      </button>
      {error && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{error}</p>}
    </div>
  );
}
