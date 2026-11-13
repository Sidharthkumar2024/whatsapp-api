"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";

const SIGN_IN_NOTICE_DURATION_MS = 4000;

export function SignInNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const fromRedirect = url.searchParams.get("welcome") === "1";
    let fromThisTab = false;
    try {
      fromThisTab = window.sessionStorage.getItem("nx_login_welcome") === "1";
      window.sessionStorage.removeItem("nx_login_welcome");
    } catch {
      // Session storage can be blocked by browser settings.
    }
    if (fromRedirect) {
      url.searchParams.delete("welcome");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    if (fromRedirect || fromThisTab) setVisible(true);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setVisible(false), SIGN_IN_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!visible) return null;
  return (
    <div className="fixed inset-x-4 top-16 z-50 flex items-center gap-3 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] p-4 text-sm shadow-lg sm:left-auto sm:right-6 sm:w-80">
      <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />
      <div role="status" className="flex-1">
        <p className="font-semibold text-[var(--nx-text)]">Welcome back</p>
        <p className="mt-0.5 text-xs text-[var(--nx-muted)]">You’re signed in to Nexa Flow.</p>
      </div>
      <button type="button" aria-label="Dismiss sign-in confirmation" onClick={() => setVisible(false)} className="nx-workspace-button size-9 rounded-lg p-0">
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}
