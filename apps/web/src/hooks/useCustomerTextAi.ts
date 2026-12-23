"use client";

import { useEffect, useState } from "react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

type Capability = { available: boolean; reason: string };

export function useCustomerTextAi(endpoint: string, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [capability, setCapability] = useState<Capability | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    setCapability(null); setError(""); setStale(false); setChecking(false);
    if (!enabled) return;
    const session = captureBrowserSession();
    const controller = new AbortController();
    const invalidate = () => {
      if (!browserSessionIsCurrent(session)) { controller.abort(); setCapability(null); setStale(true); setChecking(false); }
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, invalidate);
    window.addEventListener("storage", invalidate);
    setChecking(true);
    void api.get<Capability>(endpoint, { signal: controller.signal, cache: "no-store" })
      .then(result => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setCapability(result); })
      .catch(error => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setError(error instanceof ApiClientError ? error.message : "AI connection could not be checked. Your draft is unchanged."); })
      .finally(() => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setChecking(false); });
    return () => { controller.abort(); window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, invalidate); window.removeEventListener("storage", invalidate); };
  }, [endpoint, enabled, attempt]);
  return { available: enabled && !stale && !error && capability?.available === true,
    checking, reason: stale ? "Account changed. Verify your current account before generating." : error || capability?.reason || (enabled ? "Checking your AI provider connection…" : "AI generation is unavailable for this account or role."),
    retry: () => { setCapability(null); setError(""); setAttempt(value => value + 1); } };
}
