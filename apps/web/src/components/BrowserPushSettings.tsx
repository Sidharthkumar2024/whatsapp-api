"use client";

import { BellRing } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { disableBrowserPush, enableBrowserPush, inspectBrowserPush, type BrowserPushStatus, type BrowserPushUser } from "../lib/browserPush";

const descriptions = {
  unsupported: "Browser notifications aren’t supported here. You can still check your Inbox.",
  unconfigured: "Browser notifications aren’t available on this site yet.",
  blocked: "Notifications are blocked by your browser. Allow them in this site’s settings, then check again.",
  active: "On in this browser for your account.",
  cleanup: "Alerts are off in this browser. Retry to remove the device from your account.",
  off: "Off in this browser. Turn on alerts for new WhatsApp messages.",
  unavailable: "Couldn’t check the browser notification status. Try again.",
};

const buttonClass = "inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-[#dce6e1] bg-white px-3 text-sm font-semibold text-[#076248] hover:bg-[#edf6f1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b8560] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-slate-800";

function BrowserPushDevice({ userId, tenantId }: { userId: string; tenantId: string }) {
  const headingId = useId();
  const [status, setStatus] = useState<BrowserPushStatus | null>(null);
  const [working, setWorking] = useState<"enable" | "disable" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const statusRequest = useRef<AbortController | null>(null);

  const checkStatus = useCallback(async () => {
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    try {
      const next = await inspectBrowserPush({ id: userId, tenantId }, controller.signal);
      if (!controller.signal.aborted) setStatus(next);
    } catch {
      if (!controller.signal.aborted) setStatus({ kind: "unavailable", canDisable: false });
    }
  }, [tenantId, userId]);

  useEffect(() => {
    void checkStatus();
    function refreshOnFocus() {
      if (!pending.current) void checkStatus();
    }
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      statusRequest.current?.abort();
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [checkStatus]);

  async function change(operation: "enable" | "disable") {
    if (pending.current || (operation === "enable" && status?.kind !== "off")) return;
    pending.current = true;
    statusRequest.current?.abort();
    setWorking(operation);
    setError(null);
    const user = { id: userId, tenantId };
    try {
      if (operation === "enable" && status?.kind === "off") {
        const permission = await enableBrowserPush(status.config, user);
        if (permission === "default") setError("Allow notifications in the browser prompt to finish turning on alerts.");
      } else {
        await disableBrowserPush(user);
      }
    } catch {
      setError(operation === "enable" ? "Couldn’t turn on browser notifications. Try again." : "Couldn’t remove the device from your account. Try again.");
    } finally {
      await checkStatus();
      pending.current = false;
      setWorking(null);
    }
  }

  function retryStatus() {
    setStatus(null);
    setError(null);
    void checkStatus();
  }

  return (
    <section aria-labelledby={headingId} className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex min-w-0 items-start gap-3">
        <BellRing aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#076248] dark:text-emerald-300" />
        <div>
          <h2 id={headingId} className="text-sm font-semibold text-slate-950 dark:text-slate-100">Browser notifications</h2>
          <p role="status" className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {status ? descriptions[status.kind] : "Checking this browser…"}
          </p>
          {error && <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">{error}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {status?.kind === "off" && (
          <button type="button" className={buttonClass} onClick={() => void change("enable")} disabled={working !== null}>
            {working === "enable" ? "Turning on…" : "Turn on browser notifications"}
          </button>
        )}
        {status?.canDisable && (
          <button type="button" className={buttonClass} onClick={() => void change("disable")} disabled={working !== null}>
            {working === "disable" ? "Turning off…" : status.kind === "cleanup" ? "Retry device removal" : "Turn off browser notifications"}
          </button>
        )}
        {(status?.kind === "blocked" || status?.kind === "unavailable") && (
          <button type="button" className={buttonClass} onClick={retryStatus} disabled={working !== null}>Check again</button>
        )}
      </div>
    </section>
  );
}

export function BrowserPushSettings({ user }: { user: BrowserPushUser }) {
  if (!user.tenantId) return null;
  return <BrowserPushDevice key={`${user.tenantId}:${user.id}`} userId={user.id} tenantId={user.tenantId} />;
}
