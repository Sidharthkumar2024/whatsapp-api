"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { API_BASE } from "../lib/api";
import {
  CUSTOMER_TOOL_POLICY_SLUG, DEFAULT_CUSTOMER_TOOL_POLICY, policyFromPublishedCustomerToolRecord,
  type CustomerToolPolicy,
} from "../lib/customerToolPresentation";

type Snapshot = { policy: CustomerToolPolicy; status: "loading" | "ready" | "unavailable" };
const initial: Snapshot = { policy: DEFAULT_CUSTOMER_TOOL_POLICY, status: "loading" };
let snapshot = initial;
const listeners = new Set<() => void>();
let revision = 0;
let pending: { controller: AbortController; promise: Promise<Snapshot> } | null = null;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const current = () => snapshot;
const server = () => initial;
let focusUsers = 0;
const focused = () => { if (document.visibilityState !== "hidden") void refreshCustomerToolPresentation(); };
function watchFocus() {
  if (++focusUsers === 1) { window.addEventListener("focus", focused); document.addEventListener("visibilitychange", focused); }
  return () => {
    if (--focusUsers === 0) { window.removeEventListener("focus", focused); document.removeEventListener("visibilitychange", focused); }
  };
}
function publish(value: Snapshot) { snapshot = value; for (const listener of listeners) listener(); }

/** Nonsecret, memory-only policy. Never send the browser's authentication or cookies. */
export function refreshCustomerToolPresentation(force = false): Promise<Snapshot> {
  if (pending && !force) return pending.promise;
  pending?.controller.abort();
  const version = ++revision;
  const controller = new AbortController();
  const promise = Promise.resolve().then(async () => {
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`${API_BASE}/api/v1/public/cms/PAGE/${CUSTOMER_TOOL_POLICY_SLUG}?locale=en`, {
        cache: "no-store", credentials: "omit", signal: controller.signal,
      });
      if (!response.ok) throw new Error("Availability settings could not be read.");
      const text = await response.text();
      if (text.length > 16384) throw new Error("Availability settings are invalid.");
      if (controller.signal.aborted) throw new Error("Availability request was cancelled.");
      const body: unknown = JSON.parse(text);
      const policy = body && typeof body === "object" && "success" in body && body.success === true && "data" in body
        ? policyFromPublishedCustomerToolRecord(body.data) : null;
      if (!policy) throw new Error("Availability settings are invalid.");
      if (!controller.signal.aborted && version === revision) publish({ policy, status: "ready" });
    } catch {
      if (version === revision) publish({ policy: DEFAULT_CUSTOMER_TOOL_POLICY, status: "unavailable" });
    } finally {
      clearTimeout(timeout);
      if (version === revision) pending = null;
    }
    return snapshot;
  });
  pending = { controller, promise };
  return promise;
}

export function useCustomerToolPresentation(enabled = true) {
  const pathname = usePathname();
  const value = useSyncExternalStore(subscribe, current, server);
  useEffect(() => {
    if (!enabled) return;
    void refreshCustomerToolPresentation();
    return watchFocus();
  }, [enabled, pathname]);
  return value;
}
