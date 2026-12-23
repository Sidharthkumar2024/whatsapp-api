"use client";

import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { loadMetaSignupSdk, type EmbeddedSignupConfig } from "../lib/metaEmbeddedSignup";

/** Prepare before the click: awaiting SDK/network work inside the click loses popup activation. */
export function useMetaSignupSetup(enabled = true, scopeKey = "") {
  const [setup, setSetup] = useState<{
    configId: string;
    sdk: Awaited<ReturnType<typeof loadMetaSignupSdk>>;
  } | null>();
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setSetup(undefined);
    setError(null);
    if (enabled) void (async () => {
      try {
        const config = await api.get<EmbeddedSignupConfig | null>("/api/v1/whatsapp/embedded-signup/config", { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!config?.appId || !config.configId) { setSetup(null); return; }
        const sdk = await loadMetaSignupSdk(config.appId);
        if (!controller.signal.aborted) setSetup({ configId: config.configId, sdk });
      } catch {
        if (!controller.signal.aborted) {
          setSetup(null);
          setError("Meta sign-in could not load. Check your connection or browser settings, then retry.");
        }
      }
    })();
    return () => controller.abort();
  }, [enabled, scopeKey, revision]);

  return { setup, error, retry: () => setRevision(value => value + 1) };
}
